-- TaskSpace利用登録・タスク・商談管理SQLの後に実行してください。
begin;
create table if not exists public.taskspace_google_connections (
 user_id uuid primary key references auth.users(id) on delete cascade,
 google_sub text not null, email text not null, credentials text not null,
 calendar_id text not null default '', display_calendar_ids text[] not null default '{}',
 sync_mode text not null default 'selected' check(sync_mode in ('selected','tags')),
 tags text[] not null default '{}', tag_calendars jsonb not null default '{}', last_synced_at timestamptz,
 last_error text not null default '', lease_id uuid, lease_until timestamptz,
 created_at timestamptz not null default now()
);
create table if not exists public.taskspace_google_links (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references public.taskspace_google_connections(user_id) on delete cascade,
 task_id uuid references public.task_manager_tasks(id) on delete cascade,
 negotiation_id uuid references public.taskspace_negotiations(id) on delete cascade,
 event_id text not null, calendar_id text not null,
 enabled boolean not null default true, excluded boolean not null default false,
 recurrence jsonb not null default '[]', booking jsonb,
 local_snapshot jsonb, remote_snapshot jsonb,
 error text not null default '', conflict boolean not null default false,
 last_attempt_at timestamptz not null default '1970-01-01',
 updated_at timestamptz not null default clock_timestamp(),
 check(num_nonnulls(task_id,negotiation_id)=1),
 check(jsonb_typeof(recurrence)='array'),
 unique(user_id,task_id), unique(user_id,negotiation_id), unique(user_id,calendar_id,event_id)
);
create index if not exists taskspace_google_sync_queue on public.taskspace_google_links(user_id,enabled,last_attempt_at);
alter table public.taskspace_google_connections enable row level security;
alter table public.taskspace_google_links enable row level security;
revoke all on public.taskspace_google_connections,public.taskspace_google_links from public,anon,authenticated;
grant all on public.taskspace_google_connections,public.taskspace_google_links to service_role;
-- Browser clients cannot read tokens or mutate mappings; API routes verify TaskSpace membership.
create or replace function public.taskspace_google_access(p_user_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('member',exists(select 1 from public.taskspace_members where user_id=p_user_id),
 'admin',exists(select 1 from public.user_roles ur join public.roles r on r.id=ur.role_id where ur.user_id=p_user_id and r.name='admin'));
$$;
create or replace function public.taskspace_google_lease(p_user_id uuid,p_lease uuid,p_release boolean default false)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if p_release then
  update public.taskspace_google_connections set lease_id=null,lease_until=null where user_id=p_user_id and lease_id=p_lease;
 else
  update public.taskspace_google_connections set lease_id=p_lease,lease_until=clock_timestamp()+interval '90 seconds'
   where user_id=p_user_id and (lease_until is null or lease_until<clock_timestamp());
 end if;
 return found;
end;
$$;
revoke all on function public.taskspace_google_access(uuid),public.taskspace_google_lease(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.taskspace_google_access(uuid),public.taskspace_google_lease(uuid,uuid,boolean) to service_role;
commit;
