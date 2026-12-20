begin;
alter table public.household_fixed_costs
  add column if not exists tags text[] not null default '{}',
  add column if not exists sort_order integer;

create or replace function public.reorder_household_fixed_costs(ids uuid[])
returns void language plpgsql security invoker set search_path = ''
as $$
begin
  update public.household_fixed_costs as c
  set sort_order = u.pos::integer
  from unnest(ids) with ordinality as u(id, pos)
  where c.user_id = auth.uid() and c.id = u.id;
  if not found or (select count(*) from public.household_fixed_costs
    where user_id = auth.uid() and id = any(ids)) <> cardinality(ids) then
    raise exception 'Invalid fixed cost order';
  end if;
end;
$$;
revoke all on function public.reorder_household_fixed_costs(uuid[]) from public, anon;
grant execute on function public.reorder_household_fixed_costs(uuid[]) to authenticated;
commit;
