-- タグ追加SQLの後に、既存SupabaseのSQL Editorで全文を実行してください。
-- 元タスクを変更せず、親子タスクを一つのトランザクションでコピーします。
begin;
alter table public.task_manager_tasks add column if not exists monthly_origin_id uuid;
alter table public.task_manager_tasks add column if not exists monthly_copy_month date;
create unique index if not exists task_manager_monthly_copy_unique
  on public.task_manager_tasks(owner_id, monthly_origin_id, monthly_copy_month)
  where monthly_origin_id is not null and monthly_copy_month is not null;
grant insert(monthly_origin_id, monthly_copy_month) on public.task_manager_tasks to authenticated;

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
  select coalesce(jsonb_agg(to_jsonb(t) order by ordered.depth, t.created_at, t.id), '[]'::jsonb)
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
      insert into public.task_manager_tasks(id, parent_id, title, project, status, priority, start_date, end_date, tags, notes, monthly_origin_id, monthly_copy_month)
      values(gen_random_uuid(), v_parent, v_source->>'title', v_source->>'project', 'todo', v_source->>'priority',
        v_start, v_end, array(select jsonb_array_elements_text(v_source->'tags')), v_source->>'notes', v_origin, p_target_month)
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
