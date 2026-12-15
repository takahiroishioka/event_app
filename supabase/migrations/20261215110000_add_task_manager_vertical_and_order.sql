-- 既存タスクの日付を保持し、時間帯を12:00〜13:00で初期化します。
-- 初期SQL・タグSQL・月次コピーSQLの後に、既存Supabaseで全文を実行してください。
begin;
alter table public.task_manager_tasks add column if not exists start_time time not null default time '12:00';
alter table public.task_manager_tasks add column if not exists end_time time not null default time '13:00';
do $$ begin
  if not exists(select 1 from pg_constraint where conname='task_manager_times_valid' and conrelid='public.task_manager_tasks'::regclass) then
    alter table public.task_manager_tasks add constraint task_manager_times_valid check (
      start_time < end_time and end_time < time '24:00' and extract(second from start_time)=0 and extract(second from end_time)=0
    );
  end if;
end $$;
grant insert(start_time,end_time), update(start_time,end_time) on public.task_manager_tasks to authenticated;
-- 日付は範囲、時刻はその範囲内の各日の時間帯です。既存行は列のdefaultで12:00〜13:00となります。
-- 再実行しても、その後に編集した時刻は上書きしません。

-- 同じ親のタスク内で、既存の作成順を初期の手動順として保持します。
alter table public.task_manager_tasks add column if not exists sort_order bigint not null default 0;
with ranked as (
  select id, row_number() over(partition by owner_id,parent_id order by created_at,id)*1024 as position
  from public.task_manager_tasks
)
update public.task_manager_tasks t set sort_order=ranked.position from ranked where t.id=ranked.id and t.sort_order=0;
create index if not exists task_manager_sibling_order_idx on public.task_manager_tasks(owner_id,parent_id,sort_order);
create or replace function public.task_manager_append_order()
returns trigger language plpgsql set search_path='' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.owner_id::text,712));
  select coalesce(max(t.sort_order),0)+1024 into new.sort_order from public.task_manager_tasks t
    where t.owner_id=new.owner_id and t.parent_id is not distinct from new.parent_id;
  return new;
end;
$$;
revoke all on function public.task_manager_append_order() from public;
drop trigger if exists task_manager_append_position on public.task_manager_tasks;
create trigger task_manager_append_position before insert on public.task_manager_tasks for each row execute function public.task_manager_append_order();
create or replace function public.move_task_manager_task(p_task_id uuid,p_target_id uuid,p_before boolean default true)
returns setof public.task_manager_tasks language plpgsql security invoker set search_path='' as $$
declare v_owner uuid:=auth.uid();v_parent uuid;v_target_parent uuid;v_ids uuid[];v_position integer;
begin
  if v_owner is null then raise exception 'ログインしてください'; end if;
  if p_before is null then raise exception '移動方向を指定してください'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_owner::text,712));
  select parent_id into v_parent from public.task_manager_tasks where id=p_task_id and owner_id=v_owner;
  if not found then raise exception '移動するタスクが見つかりません'; end if;
  select parent_id into v_target_parent from public.task_manager_tasks where id=p_target_id and owner_id=v_owner;
  if not found then raise exception '移動先のタスクが見つかりません'; end if;
  if v_parent is distinct from v_target_parent then raise exception '同じ親のタスク同士で並べ替えてください'; end if;
  if p_task_id<>p_target_id then
    select array_agg(id order by sort_order,created_at,id) into v_ids from public.task_manager_tasks
      where owner_id=v_owner and parent_id is not distinct from v_parent and id<>p_task_id;
    v_position:=array_position(v_ids,p_target_id)+case when p_before then 0 else 1 end;
    v_ids:=coalesce(v_ids[1:v_position-1],'{}'::uuid[])||array[p_task_id]||coalesce(v_ids[v_position:cardinality(v_ids)],'{}'::uuid[]);
    update public.task_manager_tasks t set sort_order=position.n*1024
      from unnest(v_ids) with ordinality as position(id,n)
      where t.id=position.id and t.owner_id=v_owner and t.sort_order<>position.n*1024;
  end if;
  return query select * from public.task_manager_tasks
    where owner_id=v_owner and parent_id is not distinct from v_parent order by sort_order,created_at,id;
end;
$$;
revoke all on function public.move_task_manager_task(uuid,uuid,boolean) from public;
grant execute on function public.move_task_manager_task(uuid,uuid,boolean) to authenticated;
-- 並び順の変更だけを許可し、所有者・親子関係はRPCでは変更しません。
grant update(sort_order) on public.task_manager_tasks to authenticated;

create or replace function public.copy_task_manager_month(p_source_month date, p_target_month date)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
  v_delta integer;
  v_sources jsonb;
  v_source jsonb;
  v_map jsonb := '{}'::jsonb;
  v_origin uuid;
  v_new_id uuid;
  v_parent uuid;
  v_start date;
  v_end date;
  v_created integer := 0;
  v_skipped integer := 0;
begin
  if v_owner is null then raise exception 'ログインしてください'; end if;
  if p_source_month is null or p_target_month is null
    or p_source_month <> date_trunc('month', p_source_month)::date
    or p_target_month <> date_trunc('month', p_target_month)::date
    or p_source_month < date '2000-01-01' or p_source_month > date '2100-12-01'
    or p_target_month < date '2000-01-01' or p_target_month > date '2100-12-01'
    then raise exception 'コピー元・コピー先の月を正しく指定してください'; end if;
  if p_source_month = p_target_month then raise exception 'コピー元とコピー先に異なる月を指定してください'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_owner::text, 712));
  v_delta := (extract(year from p_target_month)::integer - extract(year from p_source_month)::integer) * 12
    + extract(month from p_target_month)::integer - extract(month from p_source_month)::integer;

  with recursive selected(id) as (
    select t.id from public.task_manager_tasks t
    where t.owner_id = v_owner and t.tags @> array['月次']::text[]
      and t.start_date >= p_source_month and t.start_date < (p_source_month + interval '1 month')::date
    union
    select child.id from public.task_manager_tasks child join selected parent on child.parent_id = parent.id
    where child.owner_id = v_owner
  ), ordered as (
    select t.id, 0 as depth from public.task_manager_tasks t join selected pick on t.id = pick.id
    where t.parent_id is null or not exists(select 1 from selected parent where parent.id = t.parent_id)
    union all
    select child.id, parent.depth + 1 from public.task_manager_tasks child
      join selected pick on child.id = pick.id join ordered parent on child.parent_id = parent.id
    where child.owner_id = v_owner
  )
  select coalesce(jsonb_agg(to_jsonb(t) order by ordered.depth, t.sort_order, t.created_at, t.id), '[]'::jsonb)
    into v_sources from ordered join public.task_manager_tasks t on t.id = ordered.id;

  for v_source in select value from jsonb_array_elements(v_sources) loop
    v_origin := coalesce((v_source->>'monthly_origin_id')::uuid, (v_source->>'id')::uuid);
    v_new_id := null;
    select id into v_new_id from public.task_manager_tasks
      where owner_id = v_owner and monthly_origin_id = v_origin and monthly_copy_month = p_target_month;
    if v_new_id is not null then
      v_skipped := v_skipped + 1;
    else
      v_parent := (v_map->>(v_source->>'parent_id'))::uuid;
      v_start := ((v_source->>'start_date')::date + make_interval(months => v_delta))::date;
      v_end := ((v_source->>'end_date')::date + make_interval(months => v_delta))::date;
      if v_start < date '2000-01-01' or v_end > date '2100-12-31' then
        raise exception 'コピー先の日付が2000〜2100年の範囲を超えます';
      end if;
      insert into public.task_manager_tasks(id, parent_id, title, project, status, priority, start_date, end_date, start_time, end_time, tags, notes, monthly_origin_id, monthly_copy_month)
      values(gen_random_uuid(), v_parent, v_source->>'title', v_source->>'project', 'todo', v_source->>'priority',
        v_start, v_end, (v_source->>'start_time')::time, (v_source->>'end_time')::time, array(select jsonb_array_elements_text(v_source->'tags')), v_source->>'notes', v_origin, p_target_month)
      returning id into v_new_id;
      v_created := v_created + 1;
    end if;
    v_map := v_map || jsonb_build_object(v_source->>'id', v_new_id);
  end loop;
  return jsonb_build_object('created', v_created, 'skipped', v_skipped);
end;
$$;
revoke all on function public.copy_task_manager_month(date, date) from public;
grant execute on function public.copy_task_manager_month(date, date) to authenticated;
commit;
