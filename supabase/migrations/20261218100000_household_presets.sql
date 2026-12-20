create table if not exists public.household_presets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  label text not null check (length(trim(label)) between 1 and 30),
  name text not null check (length(trim(name)) between 1 and 150),
  kind text not null check (kind in ('支出','収入')),
  category text not null check (length(trim(category)) between 1 and 60),
  purpose text not null default '' check (length(purpose) <= 60 and (kind = '収入' or trim(purpose) <> '')),
  unique(user_id, label)
);
alter table public.household_presets enable row level security;
revoke all on public.household_presets from public, anon, authenticated;
grant select, insert, update, delete on public.household_presets to authenticated;
drop policy if exists preset_owner on public.household_presets;
create policy preset_owner on public.household_presets for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
