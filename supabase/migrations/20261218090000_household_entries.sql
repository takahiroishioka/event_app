create table public.household_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  entry_date date not null,
  name text not null check (length(trim(name)) between 1 and 150),
  kind text not null check (kind in ('収入','支出')),
  amount integer not null check (amount between 1 and 999999999),
  category text not null check (length(trim(category)) between 1 and 60),
  purpose text not null check (length(trim(purpose)) <= 60 and (kind = '収入' or length(trim(purpose)) > 0)),
  note text not null default '' check (length(note) <= 1000),
  created_at timestamptz not null default now()
);
create index household_entries_month on public.household_entries(user_id, entry_date, created_at);
alter table public.household_entries enable row level security;
revoke all on public.household_entries from public, anon, authenticated;
grant select, insert, update, delete on public.household_entries to authenticated;
create policy household_owner on public.household_entries for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
