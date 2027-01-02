create table public.household_import_drafts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  revision uuid not null default gen_random_uuid(),
  payload jsonb not null check(jsonb_typeof(payload)='object')
);
alter table public.household_import_drafts enable row level security;
revoke all on public.household_import_drafts from public, anon, authenticated;
grant select,insert,update,delete on public.household_import_drafts to authenticated;
create policy own_import_draft on public.household_import_drafts
  for all to authenticated using (auth.uid()=user_id) with check (auth.uid()=user_id);
