begin;
create table public.household_reviews (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 source_key text not null check(length(source_key) between 1 and 512),
 original_name text not null,
 entry jsonb not null check(jsonb_typeof(entry)='object'),
 unique(user_id,source_key)
);
alter table public.household_reviews enable row level security;
revoke all on public.household_reviews from public,anon,authenticated;
grant select,insert,delete,update(entry) on public.household_reviews to authenticated;
create policy own_reviews on public.household_reviews for all to authenticated
 using(user_id=auth.uid()) with check(user_id=auth.uid());

create function public.approve_household_review(review_id uuid, edited jsonb)
returns void language plpgsql security invoker set search_path='' as $$
declare item jsonb;
begin
 delete from public.household_reviews where id=review_id and user_id=auth.uid() returning entry into strict item;
 insert into public.household_entries(user_id,entry_date,kind,amount,name,category,note,scope,purpose,fixed_id,fixed_month)
 values(auth.uid(),(item->>'entry_date')::date,item->>'kind',(item->>'amount')::integer,
 trim(edited->>'name'),trim(edited->>'category'),edited->>'note',item->>'scope',item->>'purpose',
 (item->>'fixed_id')::uuid,(item->>'fixed_month')::date);
end $$;
revoke all on function public.approve_household_review(uuid,jsonb) from public,anon;
grant execute on function public.approve_household_review(uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
