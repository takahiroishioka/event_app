-- 原料・仕入先マスタSQLの後に実行。商談の進捗だけを管理します。
begin;
create table if not exists public.taskspace_negotiations (
 id uuid primary key default gen_random_uuid(),
 title text not null check(length(btrim(title)) between 1 and 200),
 supplier_code text not null references public.taskspace_supplier_master(supplier_code) on delete restrict,
 status text not null default 'todo' check(status in ('todo','negotiating','waiting_supplier','waiting_internal','completed','cancelled')),
 assignee text not null default '' check(length(assignee)<=100),
 due_date date check(due_date between date '2000-01-01' and date '2100-12-31'),
 next_action text not null default '' check(length(next_action)<=500),
 notes text not null default '' check(length(notes)<=10000),
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp(),
 unique(id,supplier_code)
);
create table if not exists public.taskspace_negotiation_items (
 negotiation_id uuid not null,
 material_code text not null,
 supplier_code text not null,
 status text not null default 'todo' check(status in ('todo','doing','done','cancelled')),
 primary key(negotiation_id,material_code),
 foreign key(negotiation_id,supplier_code) references public.taskspace_negotiations(id,supplier_code) on delete cascade on update cascade,
 foreign key(material_code,supplier_code) references public.taskspace_material_master(material_code,supplier_code) on delete restrict
);
create table if not exists public.taskspace_negotiation_history (
 id uuid primary key default gen_random_uuid(),
 negotiation_id uuid not null references public.taskspace_negotiations(id) on delete cascade,
 actor_id uuid references auth.users(id) on delete set null,
 kind text not null check(kind in ('created','updated')),
 changes jsonb not null,
 note text not null default '' check(length(note)<=10000),
 created_at timestamptz not null default clock_timestamp()
);
create index if not exists taskspace_negotiation_due_idx on public.taskspace_negotiations(status,due_date);
create index if not exists taskspace_negotiation_supplier_idx on public.taskspace_negotiations(supplier_code,updated_at desc);
create index if not exists taskspace_negotiation_history_idx on public.taskspace_negotiation_history(negotiation_id,created_at desc,id);
alter table public.taskspace_negotiations enable row level security;
alter table public.taskspace_negotiation_items enable row level security;
alter table public.taskspace_negotiation_history enable row level security;
revoke all on public.taskspace_negotiations,public.taskspace_negotiation_items,public.taskspace_negotiation_history from public,anon,authenticated;
grant select on public.taskspace_negotiations,public.taskspace_negotiation_items,public.taskspace_negotiation_history to authenticated;
drop policy if exists taskspace_negotiation_admin_read on public.taskspace_negotiations;
create policy taskspace_negotiation_admin_read on public.taskspace_negotiations for select to authenticated using(public.is_global_admin());
drop policy if exists taskspace_negotiation_items_admin_read on public.taskspace_negotiation_items;
create policy taskspace_negotiation_items_admin_read on public.taskspace_negotiation_items for select to authenticated using(public.is_global_admin());
drop policy if exists taskspace_negotiation_history_admin_read on public.taskspace_negotiation_history;
create policy taskspace_negotiation_history_admin_read on public.taskspace_negotiation_history for select to authenticated using(public.is_global_admin());

create or replace function public.save_taskspace_negotiation(p_id uuid,p_values jsonb,p_items jsonb,p_expected_updated_at timestamptz default null,p_note text default '')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 previous public.taskspace_negotiations%rowtype; saved public.taskspace_negotiations%rowtype;
 old_items jsonb; new_items jsonb; values_record record; existed boolean;
begin
 if not public.is_global_admin() or auth.uid() is null then raise exception '管理者権限が必要です' using errcode='42501'; end if;
 if p_id is null or jsonb_typeof(p_values) is distinct from 'object' or jsonb_typeof(p_items) is distinct from 'array' or length(coalesce(p_note,''))>10000 then raise exception '商談の入力内容を確認してください'; end if;
 if jsonb_array_length(p_items)>2000 then raise exception '対象品目は2000件までです'; end if;
 if exists(select 1 from unnest(array['title','supplier_code','status','assignee','next_action','notes']) field where jsonb_typeof(p_values->field) is distinct from 'string') or coalesce(jsonb_typeof(p_values->'due_date'),'null') not in ('null','string') then raise exception '商談の項目の形式が不正です'; end if;
 if exists(select 1 from jsonb_array_elements(p_items) item where jsonb_typeof(item) is distinct from 'object' or jsonb_typeof(item->'material_code') is distinct from 'string' or coalesce(item->>'status','') not in ('todo','doing','done','cancelled')) then raise exception '対象品目の進捗を確認してください'; end if;
 if (select count(*) from jsonb_array_elements(p_items))<>(select count(distinct item->>'material_code') from jsonb_array_elements(p_items) item) then raise exception '同じ対象品目が重複しています'; end if;
 select btrim(title) as title,supplier_code,status,btrim(assignee) as assignee,due_date,btrim(next_action) as next_action,btrim(notes) as notes into values_record
 from jsonb_to_record(p_values) as v(title text,supplier_code text,status text,assignee text,due_date date,next_action text,notes text);
 if not exists(select 1 from public.taskspace_supplier_master where supplier_code=values_record.supplier_code) then raise exception '仕入先をマスタから選択してください'; end if;
 if exists(select 1 from jsonb_array_elements(p_items) item where not exists(select 1 from public.taskspace_material_master m where m.material_code=item->>'material_code' and m.supplier_code=values_record.supplier_code)) then raise exception '選択した仕入先に属さない品目があります'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_id::text,931));
 select * into previous from public.taskspace_negotiations where id=p_id for update;
 existed:=found;
 if existed and (p_expected_updated_at is null or p_expected_updated_at<>previous.updated_at) then raise exception '別の画面で更新されています。入力内容を控えて再読み込みしてください' using errcode='40001'; end if;
 if not existed and p_expected_updated_at is not null then raise exception '商談が見つかりません。再読み込みしてください' using errcode='40001'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('material_code',material_code,'status',status) order by material_code),'[]'::jsonb) into old_items from public.taskspace_negotiation_items where negotiation_id=p_id;
 select coalesce(jsonb_agg(jsonb_build_object('material_code',item->>'material_code','status',item->>'status') order by item->>'material_code'),'[]'::jsonb) into new_items from jsonb_array_elements(p_items) item;
 if existed and (previous.title,previous.supplier_code,previous.status,previous.assignee,previous.due_date,previous.next_action,previous.notes) is not distinct from (values_record.title,values_record.supplier_code,values_record.status,values_record.assignee,values_record.due_date,values_record.next_action,values_record.notes) and old_items=new_items and btrim(coalesce(p_note,''))='' then
  return jsonb_build_object('record',to_jsonb(previous),'items',(select coalesce(jsonb_agg(to_jsonb(i) order by material_code),'[]'::jsonb) from public.taskspace_negotiation_items i where negotiation_id=p_id));
 end if;
 if existed then
  -- 仕入先変更時も、古い対象品目の外部キーを中途半端に付け替えません。
  delete from public.taskspace_negotiation_items where negotiation_id=p_id;
  update public.taskspace_negotiations set title=values_record.title,supplier_code=values_record.supplier_code,status=values_record.status,assignee=values_record.assignee,due_date=values_record.due_date,next_action=values_record.next_action,notes=values_record.notes,updated_at=clock_timestamp() where id=p_id returning * into saved;
 else
  insert into public.taskspace_negotiations(id,title,supplier_code,status,assignee,due_date,next_action,notes,created_by)
  values(p_id,values_record.title,values_record.supplier_code,values_record.status,values_record.assignee,values_record.due_date,values_record.next_action,values_record.notes,auth.uid()) returning * into saved;
 end if;
 insert into public.taskspace_negotiation_items(negotiation_id,material_code,supplier_code,status) select p_id,item->>'material_code',values_record.supplier_code,item->>'status' from jsonb_array_elements(new_items) item;
 insert into public.taskspace_negotiation_history(negotiation_id,actor_id,kind,changes,note)
 values(p_id,auth.uid(),case when existed then 'updated' else 'created' end,jsonb_build_object('before',case when existed then to_jsonb(previous) else null end,'after',to_jsonb(saved),'items_before',old_items,'items_after',new_items),coalesce(p_note,''));
 return jsonb_build_object('record',to_jsonb(saved),'items',(select coalesce(jsonb_agg(to_jsonb(i) order by material_code),'[]'::jsonb) from public.taskspace_negotiation_items i where negotiation_id=p_id));
end;
$$;
revoke all on function public.save_taskspace_negotiation(uuid,jsonb,jsonb,timestamptz,text) from public;
grant execute on function public.save_taskspace_negotiation(uuid,jsonb,jsonb,timestamptz,text) to authenticated;
commit;
