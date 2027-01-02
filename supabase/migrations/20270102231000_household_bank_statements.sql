begin;
alter table public.household_opening_balances add column if not exists paypay_bank bigint;
create table public.household_bank_statements(
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 month_start date not null check(extract(day from month_start)=1),
 bank text not null check(bank in ('rakuten','sony','paypay_bank','mizuho')),
 entries jsonb not null check(jsonb_typeof(entries)='array'),
 primary key(user_id,month_start,bank)
);
alter table public.household_bank_statements enable row level security;
revoke all on public.household_bank_statements from public,anon,authenticated;
grant select,insert,update on public.household_bank_statements to authenticated;
create policy own_statements on public.household_bank_statements for all to authenticated
 using(user_id=auth.uid()) with check(user_id=auth.uid());
notify pgrst,'reload schema';
commit;
