-- TaskSpaceの利用登録・共有・タスクSQLの後に実行してください。
begin;
create or replace function public.delete_taskspace_task(p_task_id uuid,p_expected jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare actual jsonb; supplied jsonb; ids uuid[]; item record;
begin
 if auth.uid() is null or not public.is_taskspace_member() then raise exception 'TaskSpaceへログインしてください' using errcode='42501'; end if;
 if p_task_id is null or jsonb_typeof(p_expected) is distinct from 'array' then raise exception '削除対象を確認してください'; end if;
 if jsonb_array_length(p_expected) not between 1 and 5000 then raise exception '削除対象は5000件までです'; end if;
 if exists(select 1 from jsonb_array_elements(p_expected) e where jsonb_typeof(e->'id') is distinct from 'string' or jsonb_typeof(e->'updated_at') is distinct from 'string') then raise exception '削除対象を確認してください'; end if;
 -- Parent changes/inserts take the same owner lock in the existing task trigger.
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,712));
 perform 1 from public.task_manager_tasks where owner_id=auth.uid() order by id for update;
 if not exists(select 1 from public.task_manager_tasks where id=p_task_id and owner_id=auth.uid()) then raise exception '削除できるタスクが見つかりません' using errcode='42501'; end if;
 with recursive subtree as (
  select id,updated_at from public.task_manager_tasks where id=p_task_id and owner_id=auth.uid()
  union all
  select child.id,child.updated_at from public.task_manager_tasks child join subtree parent on child.parent_id=parent.id where child.owner_id=auth.uid()
 ) select jsonb_agg(jsonb_build_object('id',id,'updated_at',updated_at) order by id),array_agg(id) into actual,ids from subtree;
 select jsonb_agg(jsonb_build_object('id',e.id,'updated_at',e.updated_at) order by e.id) into supplied from jsonb_to_recordset(p_expected) e(id uuid,updated_at timestamptz);
 if actual is distinct from supplied then raise exception '別の画面でタスクや子タスクが更新されています。一覧を更新して削除対象を確認してください' using errcode='40001'; end if;
 -- The parent FK uses RESTRICT, so remove the deepest descendants first, in one transaction.
 for item in with recursive subtree as (
  select id,0 as depth from public.task_manager_tasks where id=p_task_id and owner_id=auth.uid()
  union all
  select child.id,parent.depth+1 from public.task_manager_tasks child join subtree parent on child.parent_id=parent.id where child.owner_id=auth.uid()
 ) select id from subtree order by depth desc,id loop
  delete from public.task_manager_tasks where id=item.id and owner_id=auth.uid();
  if not found then raise exception '削除権限を確認できませんでした' using errcode='42501'; end if;
 end loop;
 return jsonb_build_object('deleted_ids',to_jsonb(ids));
end;
$$;
revoke all on function public.delete_taskspace_task(uuid,jsonb) from public;
grant execute on function public.delete_taskspace_task(uuid,jsonb) to authenticated;
commit;
