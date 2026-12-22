-- TaskSpaceの利用登録・共有権限・タスクSQLの後に実行してください。
begin;
create or replace function public.taskspace_kanban_workspace(p_workspace uuid)
returns boolean language sql stable security invoker set search_path='' as $$
 select public.is_taskspace_member() and public.is_taskspace_member(p_workspace) and
 (p_workspace=auth.uid() or exists(select 1 from public.taskspace_shares where owner_id=p_workspace and member_id=auth.uid() and cardinality(tags)>0));
$$;
revoke all on function public.taskspace_kanban_workspace(uuid) from public;
grant execute on function public.taskspace_kanban_workspace(uuid) to authenticated;
create table if not exists public.taskspace_kanban_boards (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 workspace_id uuid not null references auth.users(id) on delete cascade,
 name text not null check(length(btrim(name)) between 1 and 80),
 group_by text not null default 'tags' check(group_by in ('tags','status','priority','project')),
 columns text[] not null check(cardinality(columns) between 1 and 30),
 filter_tags text[] not null default '{}' check(cardinality(filter_tags)<=12),
 show_unclassified boolean not null default true,
 include_children boolean not null default false,
 hide_empty boolean not null default false,
 card_order jsonb not null default '{}' check(jsonb_typeof(card_order)='object'),
 created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp()
);
create index if not exists taskspace_kanban_workspace_idx on public.taskspace_kanban_boards(user_id,workspace_id,created_at);
alter table public.taskspace_kanban_boards enable row level security;
revoke all on public.taskspace_kanban_boards from public,anon,authenticated;
grant select,delete on public.taskspace_kanban_boards to authenticated;
grant insert(id,workspace_id,name,group_by,columns,filter_tags,show_unclassified,include_children,hide_empty),
 update(name,group_by,columns,filter_tags,show_unclassified,include_children,hide_empty,card_order) on public.taskspace_kanban_boards to authenticated;
drop policy if exists taskspace_kanban_personal on public.taskspace_kanban_boards;
create policy taskspace_kanban_personal on public.taskspace_kanban_boards for all to authenticated
 using(user_id=auth.uid() and public.taskspace_kanban_workspace(workspace_id))
 with check(user_id=auth.uid() and public.taskspace_kanban_workspace(workspace_id));
create or replace function public.taskspace_kanban_guard()
returns trigger language plpgsql set search_path='' as $$
declare entry record;
begin
 if tg_op='UPDATE' and (new.id,new.user_id,new.workspace_id,new.created_at) is distinct from (old.id,old.user_id,old.workspace_id,old.created_at) then raise exception 'ボードの所有者は変更できません'; end if;
 if array_position(new.columns,null) is not null or (select count(distinct value) from unnest(new.columns) value)<>cardinality(new.columns)
 or exists(select 1 from unnest(new.columns) value where length(value) not between 1 and case when new.group_by='project' then 100 else 30 end or value<>btrim(value) or value~'[[:cntrl:]]')
 or new.group_by='status' and not new.columns<@array['todo','doing','blocked','done']::text[]
 or new.group_by='priority' and not new.columns<@array['low','medium','high']::text[]
 or array_position(new.filter_tags,null) is not null or exists(select 1 from unnest(new.filter_tags) tag where length(tag) not between 1 and 30 or tag<>btrim(tag) or tag~'[[:cntrl:]]') then raise exception '列・タグの設定を確認してください'; end if;
 if (select count(*) from jsonb_object_keys(new.card_order))>31 then raise exception '列の並び順を確認してください'; end if;
 for entry in select * from jsonb_each(new.card_order) loop
  if jsonb_typeof(entry.value)<>'array' then raise exception 'カードの順番を確認してください'; end if;
  if jsonb_array_length(entry.value)>2000 or exists(select 1 from jsonb_array_elements_text(entry.value) id where id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then raise exception 'カードの順番を確認してください'; end if;
 end loop;
 new.updated_at:=clock_timestamp();return new;
end;
$$;
revoke all on function public.taskspace_kanban_guard() from public;
drop trigger if exists taskspace_kanban_guard on public.taskspace_kanban_boards;
create trigger taskspace_kanban_guard before insert or update on public.taskspace_kanban_boards for each row execute function public.taskspace_kanban_guard();

-- Invoker権限で既存タスクのRLS・共有編集制限をそのまま適用します。
create or replace function public.move_taskspace_kanban_card(p_board_id uuid,p_task_id uuid,p_from text,p_to text,p_order uuid[],p_task_updated_at timestamptz,p_board_updated_at timestamptz)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare board public.taskspace_kanban_boards%rowtype; task public.task_manager_tasks%rowtype;
 next_tags text[]; key text; source_key text; position_ids jsonb; changed integer;
begin
 if auth.uid() is null then raise exception 'ログインしてください' using errcode='42501'; end if;
 select * into board from public.taskspace_kanban_boards where id=p_board_id for update;
 if not found then raise exception 'ボードを参照できません' using errcode='42501'; end if;
 if p_board_updated_at is null or board.updated_at<>p_board_updated_at then raise exception '別の画面でボードが更新されました。再読み込みしてください' using errcode='40001'; end if;
 if p_from is not null and not p_from=any(board.columns) or p_to is not null and not p_to=any(board.columns) or p_to is null and not board.show_unclassified then raise exception '移動先の列を確認してください'; end if;
 select * into task from public.task_manager_tasks where id=p_task_id and owner_id=board.workspace_id for update;
 if not found then raise exception 'タスクを参照できません' using errcode='42501'; end if;
 if p_task_updated_at is null or task.updated_at<>p_task_updated_at then raise exception '別の画面でタスクが更新されました。再読み込みしてください' using errcode='40001'; end if;
 if cardinality(board.filter_tags)>0 and not task.tags&&board.filter_tags or not board.include_children and task.parent_id is not null then raise exception 'このボードの対象外です'; end if;
 if board.group_by='tags' then
  if p_from is null and task.tags&&board.columns or p_from is not null and not p_from=any(task.tags) then raise exception '移動元の列が変わっています'; end if;
 else
  key:=case board.group_by when 'status' then task.status when 'priority' then task.priority else task.project end;
  if p_from is null and key=any(board.columns) or p_from is not null and key<>p_from then raise exception '移動元の列が変わっています'; end if;
 end if;
 if p_from is distinct from p_to then
  if board.group_by='tags' then
   if task.owner_id<>auth.uid() then raise exception '共有タスクのタグ変更は所有者が行ってください' using errcode='42501'; end if;
   select coalesce(array_agg(tag order by n),'{}'::text[]) into next_tags from unnest(task.tags) with ordinality t(tag,n)
    where case when p_to is null then not tag=any(board.columns) else p_from is null or tag<>p_from end;
   if p_to is not null and not p_to=any(next_tags) then next_tags:=array_append(next_tags,p_to); end if;
   if cardinality(next_tags)>12 then raise exception 'タグは12個までです'; end if;
   update public.task_manager_tasks set tags=next_tags where id=task.id returning * into task;
  elsif board.group_by='status' then
   if p_to is null then raise exception 'ステータス未設定には移動できません'; end if;
   update public.task_manager_tasks set status=p_to where id=task.id returning * into task;
  elsif board.group_by='priority' then
   if p_to is null then raise exception '優先度未設定には移動できません'; end if;
   update public.task_manager_tasks set priority=p_to where id=task.id returning * into task;
  else update public.task_manager_tasks set project=coalesce(p_to,'') where id=task.id returning * into task;
  end if;
  get diagnostics changed=row_count;
  if changed<>1 then raise exception '編集権限がありません' using errcode='42501'; end if;
 end if;
 if p_order is null or cardinality(p_order)>2000 or array_position(p_order,null) is not null or not task.id=any(p_order) or (select count(distinct id) from unnest(p_order) id)<>cardinality(p_order) then raise exception 'カードの並び順を確認してください'; end if;
 if exists(select 1 from unnest(p_order) requested(id) where not exists(select 1 from public.task_manager_tasks t where t.id=requested.id and t.owner_id=board.workspace_id)) then raise exception '対象外のカードが含まれています' using errcode='42501'; end if;
 key:=case when p_to is null then 'none' else 'value:'||p_to end;
 source_key:=case when p_from is null then 'none' else 'value:'||p_from end;
 if source_key<>key and board.card_order?source_key then
  select coalesce(jsonb_agg(value),'[]'::jsonb) into position_ids from jsonb_array_elements(board.card_order->source_key) value where value<>to_jsonb(task.id::text);
  board.card_order:=jsonb_set(board.card_order,array[source_key],position_ids);
 end if;
 update public.taskspace_kanban_boards set card_order=jsonb_set(board.card_order,array[key],to_jsonb(p_order)) where id=board.id returning * into board;
 return jsonb_build_object('task',to_jsonb(task),'board',to_jsonb(board));
end;
$$;
revoke all on function public.move_taskspace_kanban_card(uuid,uuid,text,text,uuid[],timestamptz,timestamptz) from public;
grant execute on function public.move_taskspace_kanban_card(uuid,uuid,text,text,uuid[],timestamptz,timestamptz) to authenticated;
commit;
