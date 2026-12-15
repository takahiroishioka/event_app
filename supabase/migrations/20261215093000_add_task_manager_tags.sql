-- 既存SupabaseのSQL Editorで全文を実行。既存タスクのタグは空欄で保持します。
begin;
alter table public.task_manager_tasks add column if not exists tags text[] not null default '{}';
create or replace function public.task_manager_tags_are_valid(value text[])
returns boolean language sql immutable set search_path = '' as $$
  select value is not null
    and coalesce(array_ndims(value), 1) = 1
    and cardinality(value) <= 12
    and not exists (
      select 1 from unnest(value) as item(tag)
      where tag is null or length(btrim(tag)) not between 1 and 30
        or tag <> btrim(tag) or tag ~ '[[:cntrl:]]'
    )
    and cardinality(value) = (select count(distinct tag) from unnest(value) as item(tag));
$$;
revoke all on function public.task_manager_tags_are_valid(text[]) from public;
grant execute on function public.task_manager_tags_are_valid(text[]) to authenticated;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'task_manager_tags_valid' and conrelid = 'public.task_manager_tasks'::regclass) then
    alter table public.task_manager_tasks add constraint task_manager_tags_valid check (public.task_manager_tags_are_valid(tags));
  end if;
end $$;
grant insert (tags), update (tags) on public.task_manager_tasks to authenticated;
create index if not exists task_manager_tags_idx on public.task_manager_tasks using gin(tags);
commit;
