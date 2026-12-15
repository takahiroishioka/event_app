-- 既存タスクは非公開のまま。管理者が所有者・相手・タグを明示して共有します。
begin;
create table if not exists public.taskspace_shares (
  owner_id uuid not null references auth.users(id) on delete cascade,
  member_id uuid not null references auth.users(id) on delete cascade,
  tags text[] not null default '{}' check (cardinality(tags) <= 100),
  edit_tags text[] not null default '{}' check (cardinality(edit_tags) <= 100 and edit_tags <@ tags),
  hidden_tags text[] not null default '{}' check (cardinality(hidden_tags) <= 100),
  primary key(owner_id,member_id),
  check(owner_id <> member_id)
);
alter table public.taskspace_shares enable row level security;
revoke all on public.taskspace_shares from anon, authenticated;
grant select on public.taskspace_shares to authenticated;
drop policy if exists taskspace_shares_read on public.taskspace_shares;
create policy taskspace_shares_read on public.taskspace_shares for select to authenticated using(member_id=auth.uid() or owner_id=auth.uid() or public.is_global_admin());

create or replace function public.get_my_taskspace_context()
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
  'spaces',coalesce((select jsonb_agg(space) from (
    select jsonb_build_object('owner_id',auth.uid(),'name','自分のタスク','own',true,'can_edit',true,'tags','[]'::jsonb,'edit_tags','[]'::jsonb) as space where auth.uid() is not null
    union all
    select jsonb_build_object('owner_id',s.owner_id,'name',coalesce(u.name,'共有タスク'),'own',false,'can_edit',cardinality(s.edit_tags)>0,'tags',to_jsonb(s.tags),'edit_tags',to_jsonb(s.edit_tags))
    from public.taskspace_shares s left join public.users u on u.id=s.owner_id where s.member_id=auth.uid() and cardinality(s.tags)>0
  ) spaces),'[]'::jsonb)
 );
$$;
create or replace function public.get_taskspace_admin_overview()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not public.is_global_admin() then raise exception '管理者権限が必要です' using errcode='42501'; end if;
 return jsonb_build_object(
  'users',(select coalesce(jsonb_agg(jsonb_build_object('user_id',u.id,'name',coalesce(u.name,'名前未登録'),'email',u.email,'is_admin',exists(select 1 from public.user_roles ur join public.roles r on r.id=ur.role_id where ur.user_id=u.id and r.name='admin')) order by u.name,u.email),'[]'::jsonb) from public.users u),
  'shares',(select coalesce(jsonb_agg(to_jsonb(s)),'[]'::jsonb) from public.taskspace_shares s),
  'tags',(select coalesce(jsonb_agg(t),'[]'::jsonb) from (select distinct owner_id,unnest(tags) as tag from public.task_manager_tasks) t)
 );
end;
$$;
create or replace function public.set_taskspace_user_access(p_user_id uuid,p_owner_id uuid,p_tags text[],p_edit_tags text[],p_hidden_tags text[])
returns void language plpgsql security definer set search_path='' as $$
declare allowed text[]; editable text[]; hidden text[];
begin
 if not public.is_global_admin() then raise exception '管理者権限が必要です' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_user_id::text,918));
 if not exists(select 1 from public.users where id=p_user_id) or not exists(select 1 from public.users where id=p_owner_id) then raise exception '登録済みユーザーを指定してください'; end if;
 if p_owner_id=p_user_id then raise exception '自分への共有は不要です'; end if;
 select coalesce(array_agg(distinct btrim(tag)) filter(where btrim(tag)<>''),'{}'::text[]) into allowed from unnest(coalesce(p_tags,'{}'::text[])) tag;
 select coalesce(array_agg(distinct btrim(tag)) filter(where btrim(tag)<>''),'{}'::text[]) into editable from unnest(coalesce(p_edit_tags,'{}'::text[])) tag;
 select coalesce(array_agg(distinct btrim(tag)) filter(where btrim(tag)<>''),'{}'::text[]) into hidden from unnest(coalesce(p_hidden_tags,'{}'::text[])) tag;
 if cardinality(allowed)>100 or cardinality(editable)>100 or cardinality(hidden)>100 or exists(select 1 from unnest(allowed || editable || hidden) tag where length(tag)>30 or tag ~ '[[:cntrl:]]') then raise exception 'タグは各30文字・100個以内です'; end if;
 if not editable <@ allowed or hidden && allowed then raise exception 'タグの閲覧・編集・閲覧不可の指定が矛盾しています'; end if;
 if cardinality(allowed || hidden)=0 then delete from public.taskspace_shares where owner_id=p_owner_id and member_id=p_user_id;
 else
  insert into public.taskspace_shares(owner_id,member_id,tags,edit_tags,hidden_tags) values(p_owner_id,p_user_id,allowed,editable,hidden)
   on conflict(owner_id,member_id) do update set tags=excluded.tags,edit_tags=excluded.edit_tags,hidden_tags=excluded.hidden_tags;
 end if;
end;
$$;
revoke all on function public.get_my_taskspace_context(),public.get_taskspace_admin_overview(),public.set_taskspace_user_access(uuid,uuid,text[],text[],text[]) from public;
grant execute on function public.get_my_taskspace_context(),public.get_taskspace_admin_overview(),public.set_taskspace_user_access(uuid,uuid,text[],text[],text[]) to authenticated;

drop policy if exists taskspace_select_shared on public.task_manager_tasks;
create policy taskspace_select_shared on public.task_manager_tasks for select to authenticated using(exists(select 1 from public.taskspace_shares s where s.owner_id=task_manager_tasks.owner_id and s.member_id=auth.uid() and (s.tags && task_manager_tasks.tags) and not (s.hidden_tags && task_manager_tasks.tags)));
drop policy if exists taskspace_update_shared on public.task_manager_tasks;
create policy taskspace_update_shared on public.task_manager_tasks for update to authenticated using(exists(select 1 from public.taskspace_shares s where s.owner_id=task_manager_tasks.owner_id and s.member_id=auth.uid() and (s.edit_tags && task_manager_tasks.tags) and not (s.hidden_tags && task_manager_tasks.tags))) with check(exists(select 1 from public.taskspace_shares s where s.owner_id=task_manager_tasks.owner_id and s.member_id=auth.uid() and (s.edit_tags && task_manager_tasks.tags) and not (s.hidden_tags && task_manager_tasks.tags)));
-- 共有編集者は内容・進捗・日程を編集可能。公開範囲・階層・順番を変更できません。
create or replace function public.taskspace_guard_shared_update()
returns trigger language plpgsql set search_path='' as $$
begin
 if auth.uid() is distinct from old.owner_id and (new.owner_id is distinct from old.owner_id or new.parent_id is distinct from old.parent_id or new.tags is distinct from old.tags or new.sort_order is distinct from old.sort_order or new.monthly_origin_id is distinct from old.monthly_origin_id or new.monthly_copy_month is distinct from old.monthly_copy_month) then
  raise exception '共有タスクのタグ・階層・並び順は所有者だけが変更できます' using errcode='42501';
 end if;
 return new;
end;
$$;
revoke all on function public.taskspace_guard_shared_update() from public;
drop trigger if exists taskspace_guard_shared_update on public.task_manager_tasks;
create trigger taskspace_guard_shared_update before update on public.task_manager_tasks for each row execute function public.taskspace_guard_shared_update();
commit;
