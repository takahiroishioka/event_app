alter table public.household_fixed_costs
  add column if not exists is_hidden boolean not null default false;
notify pgrst, 'reload schema';
