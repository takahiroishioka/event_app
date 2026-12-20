begin;
create table public.household_fixed_costs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 150),
  category text not null check (length(trim(category)) between 1 and 60),
  purpose text not null check (length(trim(purpose)) between 1 and 60),
  payment_day smallint not null check (payment_day between 1 and 31),
  created_at timestamptz not null default now(),
  unique (user_id, id),
  unique (user_id, name, category)
);
alter table public.household_fixed_costs enable row level security;
revoke all on public.household_fixed_costs from public, anon, authenticated;
grant select, insert, update, delete on public.household_fixed_costs to authenticated;
create policy fixed_owner on public.household_fixed_costs for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

alter table public.household_entries
  add column fixed_id uuid,
  add column fixed_month date,
  add constraint fixed_owner_fk foreign key (user_id, fixed_id)
    references public.household_fixed_costs(user_id, id),
  add constraint fixed_month_check check (
    (fixed_id is null and fixed_month is null) or
    (fixed_id is not null and fixed_month is not null and kind = '支出'
      and fixed_month = date_trunc('month', entry_date::timestamp)::date)
  ),
  add constraint fixed_once unique (fixed_id, fixed_month);
commit;
