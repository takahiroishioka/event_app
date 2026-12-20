begin;
alter table public.household_entries add column if not exists scope text not null default '家計' check (scope in ('家計','経費'));
alter table if exists public.household_presets add column if not exists scope text not null default '家計' check (scope in ('家計','経費'));
alter table if exists public.household_fixed_costs add column if not exists scope text not null default '家計' check (scope in ('家計','経費'));
commit;
