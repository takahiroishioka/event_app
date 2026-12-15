-- 既存SupabaseのSQL Editorで実行。既存event_tasks等は変更しません。
begin;
create table if not exists public.task_manager_tasks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  parent_id uuid,
  title text not null check (length(btrim(title)) between 1 and 200),
  project text not null default '' check (length(project) <= 100),
  status text not null default 'todo' check (status in ('todo','doing','blocked','done')),
  priority text not null default 'medium' check (priority in ('low','medium','high')),
  start_date date,
  end_date date,
  notes text not null default '' check (length(notes) <= 10000),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  constraint task_manager_identity_owner unique (id, owner_id),
  constraint task_manager_parent_owner foreign key (parent_id, owner_id) references public.task_manager_tasks(id, owner_id) on delete restrict,
  constraint task_manager_not_own_parent check (parent_id is null or parent_id <> id),
  constraint task_manager_date_pair check ((start_date is null) = (end_date is null)),
  constraint task_manager_date_order check (start_date is null or (start_date <= end_date and start_date >= date '2000-01-01' and end_date <= date '2100-12-31'))
);
create index if not exists task_manager_owner_updated_idx on public.task_manager_tasks(owner_id, updated_at desc, id);
create index if not exists task_manager_owner_dates_idx on public.task_manager_tasks(owner_id, start_date, end_date);
create index if not exists task_manager_parent_idx on public.task_manager_tasks(parent_id, owner_id);
create or replace function public.task_manager_validate_parent()
returns trigger language plpgsql set search_path = '' as $$
declare cursor_id uuid; next_parent uuid; seen uuid[] := array[new.id];
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.owner_id::text, 712));
  cursor_id := new.parent_id;
  while cursor_id is not null loop
    if cursor_id = any(seen) then raise exception '親子タスクを循環させることはできません'; end if;
    seen := array_append(seen, cursor_id);
    select parent_id into next_parent from public.task_manager_tasks where id = cursor_id and owner_id = new.owner_id;
    if not found then raise exception '親タスクが存在しないかアクセスできません'; end if;
    cursor_id := next_parent;
  end loop;
  return new;
end;
$$;
revoke all on function public.task_manager_validate_parent() from public;
drop trigger if exists task_manager_guard_parent on public.task_manager_tasks;
create trigger task_manager_guard_parent before insert or update of parent_id on public.task_manager_tasks
for each row execute function public.task_manager_validate_parent();
create or replace function public.task_manager_touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.owner_id := old.owner_id;
  new.created_at := old.created_at;
  new.updated_at := greatest(clock_timestamp(), old.updated_at + interval '1 microsecond');
  return new;
end;
$$;
revoke all on function public.task_manager_touch_updated_at() from public;
drop trigger if exists task_manager_updated_at on public.task_manager_tasks;
create trigger task_manager_updated_at before update on public.task_manager_tasks
for each row execute function public.task_manager_touch_updated_at();

alter table public.task_manager_tasks enable row level security;
revoke all on public.task_manager_tasks from anon, authenticated;
grant select, delete on public.task_manager_tasks to authenticated;
grant insert (id, parent_id, title, project, status, priority, start_date, end_date, notes) on public.task_manager_tasks to authenticated;
grant update (parent_id, title, project, status, priority, start_date, end_date, notes) on public.task_manager_tasks to authenticated;
drop policy if exists "task_manager_select_own" on public.task_manager_tasks;
create policy "task_manager_select_own" on public.task_manager_tasks for select to authenticated using ((select auth.uid()) = owner_id);
drop policy if exists "task_manager_insert_own" on public.task_manager_tasks;
create policy "task_manager_insert_own" on public.task_manager_tasks for insert to authenticated with check ((select auth.uid()) = owner_id);
drop policy if exists "task_manager_update_own" on public.task_manager_tasks;
create policy "task_manager_update_own" on public.task_manager_tasks for update to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
drop policy if exists "task_manager_delete_own" on public.task_manager_tasks;
create policy "task_manager_delete_own" on public.task_manager_tasks for delete to authenticated using ((select auth.uid()) = owner_id);
commit;
