begin;
create table public.household_opening_balances(
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  month_start date not null check(extract(day from month_start)=1),
  rakuten bigint, sony bigint, mizuho bigint, paypay bigint, cash bigint,
  primary key(user_id,month_start)
);
alter table public.household_opening_balances enable row level security;
revoke all on public.household_opening_balances from public,anon,authenticated;
grant select,insert,update on public.household_opening_balances to authenticated;
create policy own_opening_balances on public.household_opening_balances for all to authenticated
 using(user_id=auth.uid()) with check(user_id=auth.uid());
alter table public.household_entries add column cash_account text
 check (cash_account in ('rakuten','sony','mizuho','paypay','cash','excluded'));
notify pgrst,'reload schema';
commit;
