-- 先行するTaskSpace用SQLを適用後に実行。旧イベント利用者を自動登録しません。
begin;
create table if not exists public.taskspace_members (
 user_id uuid primary key references auth.users(id) on delete cascade,
 display_name text not null default '',
 email text not null default '',
 registered_at timestamptz not null default now()
);
create table if not exists public.taskspace_registration_secret (
 id boolean primary key default true check(id),
 registration_key text not null default (replace(gen_random_uuid()::text,'-','') || replace(gen_random_uuid()::text,'-',''))
);
insert into public.taskspace_registration_secret(id) values(true) on conflict(id) do nothing;
alter table public.taskspace_members enable row level security;
alter table public.taskspace_registration_secret enable row level security;
revoke all on public.taskspace_members, public.taskspace_registration_secret from public,anon,authenticated;
grant select on public.taskspace_members to authenticated;
create or replace function public.is_taskspace_member(p_user_id uuid default auth.uid())
returns boolean language sql stable security definer set search_path='' as $$
 select p_user_id is not null and (exists(select 1 from public.taskspace_members where user_id=p_user_id) or exists(select 1 from public.user_roles ur join public.roles r on r.id=ur.role_id where ur.user_id=p_user_id and r.name='admin'));
$$;
revoke all on function public.is_taskspace_member(uuid) from public;
grant execute on function public.is_taskspace_member(uuid) to authenticated;
drop policy if exists taskspace_members_read on public.taskspace_members;
create policy taskspace_members_read on public.taskspace_members for select to authenticated using(user_id=auth.uid() or public.is_global_admin());
create or replace function public.register_taskspace_member(p_registration_key text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or p_registration_key is null or not exists(select 1 from public.taskspace_registration_secret where registration_key=p_registration_key) then raise exception '専用ログインからの登録が必要です' using errcode='42501'; end if;
 insert into public.taskspace_members(user_id,display_name,email)
 select id,coalesce(raw_user_meta_data->>'name',raw_user_meta_data->>'full_name','名前未登録'),coalesce(email,'') from auth.users where id=auth.uid()
 on conflict(user_id) do update set display_name=excluded.display_name,email=excluded.email;
end;
$$;
revoke all on function public.register_taskspace_member(text) from public;
grant execute on function public.register_taskspace_member(text) to authenticated;
drop policy if exists taskspace_membership_required on public.task_manager_tasks;
create policy taskspace_membership_required on public.task_manager_tasks as restrictive for all to authenticated
 using(public.is_taskspace_member() and public.is_taskspace_member(owner_id))
 with check(public.is_taskspace_member() and public.is_taskspace_member(owner_id));
create or replace function public.get_my_taskspace_context()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not public.is_taskspace_member() then raise exception 'TaskSpace専用ログインから利用を開始してください' using errcode='42501'; end if;
 return jsonb_build_object(
  'spaces',coalesce((select jsonb_agg(space) from (
    select jsonb_build_object('owner_id',auth.uid(),'name','自分のタスク','own',true,'can_edit',true,'tags','[]'::jsonb,'edit_tags','[]'::jsonb) as space where auth.uid() is not null
    union all
    select jsonb_build_object('owner_id',s.owner_id,'name',coalesce(nullif(m.display_name,''),u.name,'共有タスク'),'own',false,'can_edit',cardinality(s.edit_tags)>0,'tags',to_jsonb(s.tags),'edit_tags',to_jsonb(s.edit_tags))
    from public.taskspace_shares s left join public.users u on u.id=s.owner_id left join public.taskspace_members m on m.user_id=s.owner_id where s.member_id=auth.uid() and cardinality(s.tags)>0 and public.is_taskspace_member(s.owner_id)
  ) spaces),'[]'::jsonb)
 );
end;
$$;
create or replace function public.get_taskspace_admin_overview()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not public.is_global_admin() then raise exception '管理者権限が必要です' using errcode='42501'; end if;
 return jsonb_build_object(
  'users',(select coalesce(jsonb_agg(jsonb_build_object('user_id',u.id,'name',coalesce(u.name,'名前未登録'),'email',u.email,'is_admin',exists(select 1 from public.user_roles ur join public.roles r on r.id=ur.role_id where ur.user_id=u.id and r.name='admin')) order by u.name,u.email),'[]'::jsonb) from (select user_id as id,display_name as name,email from public.taskspace_members
 union all select p.id,p.name,p.email from public.users p where not exists(select 1 from public.taskspace_members m where m.user_id=p.id) and public.is_taskspace_member(p.id)) u),
  'shares',(select coalesce(jsonb_agg(to_jsonb(s)),'[]'::jsonb) from public.taskspace_shares s where public.is_taskspace_member(s.owner_id) and public.is_taskspace_member(s.member_id)),
  'tags',(select coalesce(jsonb_agg(t),'[]'::jsonb) from (select distinct owner_id,unnest(tags) as tag from public.task_manager_tasks where public.is_taskspace_member(owner_id)) t)
 );
end;
$$;
create or replace function public.set_taskspace_user_access(p_user_id uuid,p_owner_id uuid,p_tags text[],p_edit_tags text[],p_hidden_tags text[])
returns void language plpgsql security definer set search_path='' as $$
declare allowed text[]; editable text[]; hidden text[];
begin
 if not public.is_global_admin() then raise exception '管理者権限が必要です' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_user_id::text,918));
 if not exists(select 1 from auth.users where id=p_user_id) or not exists(select 1 from auth.users where id=p_owner_id) then raise exception '登録済みユーザーを指定してください'; end if;
 if not public.is_taskspace_member(p_user_id) or not public.is_taskspace_member(p_owner_id) then raise exception 'TaskSpaceの利用者だけを指定してください'; end if;
 if p_owner_id=p_user_id then raise exception '自分への共有は不要です'; end if;
 select coalesce(array_agg(distinct btrim(tag)) filter(where btrim(tag)<>''),'{}'::text[]) into allowed from unnest(coalesce(p_tags,'{}'::text[])) tag;
 select coalesce(array_agg(distinct btrim(tag)) filter(where btrim(tag)<>''),'{}'::text[]) into editable from unnest(coalesce(p_edit_tags,'{}'::text[])) tag;
 select coalesce(array_agg(distinct btrim(tag)) filter(where btrim(tag)<>''),'{}'::text[]) into hidden from unnest(coalesce(p_hidden_tags,'{}'::text[])) tag;
 if cardinality(allowed)>100 or cardinality(editable)>100 or cardinality(hidden)>100 or exists(select 1 from unnest(allowed || editable || hidden) tag where length(tag)>30 or tag ~ '[[:cntrl:]]') then raise exception 'タグは各30文字・100個以内です'; end if;
 if not editable <@ allowed or hidden && allowed then raise exception 'タグの閲覧・編集・閲覧不可の指定が矛盾しています'; end if;
 if cardinality(allowed || hidden)=0 then delete from public.taskspace_shares where owner_id=p_owner_id and member_id=p_user_id;
 else
  insert into public.taskspace_shares(owner_id,member_id,tags,edit_tags,hidden_tags) values(p_owner_id,p_user_id,allowed,editable,hidden)
   on conflict(owner_id,member_id) do update set tags=excluded.tags,edit_tags=excluded.edit_tags,hidden_tags=excluded.hidden_tags;
 end if;
end;
$$;

commit;
-- この結果だけをVercelのサーバー用環境変数 TASKSPACE_REGISTRATION_KEY に登録します。
-- NEXT_PUBLIC_ は付けないでください。キーを設定後、Vercelを再デプロイしてください。
select registration_key as "TASKSPACE_REGISTRATION_KEY" from public.taskspace_registration_secret where id=true;
