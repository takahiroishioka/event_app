alter table public.household_fixed_costs
  add column if not exists memo text not null default '';
