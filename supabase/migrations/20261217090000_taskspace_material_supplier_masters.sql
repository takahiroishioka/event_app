-- 原料×仕入先マスタと仕入先マスタ。管理者だけが参照・差分取り込みできます。
begin;
create table if not exists public.taskspace_supplier_master (
 supplier_code text primary key check(length(supplier_code) between 1 and 100 and supplier_code !~ '[[:cntrl:]]'),
 supplier_name text not null default '' check(length(supplier_name)<=300),
 updated_at timestamptz not null default clock_timestamp()
);
create table if not exists public.taskspace_material_master (
 material_code text not null check(length(material_code) between 1 and 100 and material_code !~ '[[:cntrl:]]'),
 material_name text not null default '' check(length(material_name)<=300),
 supplier_code text not null references public.taskspace_supplier_master(supplier_code) on delete restrict,
 order_pack numeric(15,6) check(order_pack>=0),
 order_unit text not null default '' check(length(order_unit)<=50),
 updated_at timestamptz not null default clock_timestamp(),
 primary key(material_code,supplier_code)
);
create index if not exists taskspace_material_supplier_idx on public.taskspace_material_master(supplier_code,material_code);
alter table public.taskspace_supplier_master enable row level security;
alter table public.taskspace_material_master enable row level security;
revoke all on public.taskspace_supplier_master,public.taskspace_material_master from public,anon,authenticated;
grant select on public.taskspace_supplier_master,public.taskspace_material_master to authenticated;
drop policy if exists taskspace_supplier_admin_read on public.taskspace_supplier_master;
create policy taskspace_supplier_admin_read on public.taskspace_supplier_master for select to authenticated using(public.is_global_admin());
drop policy if exists taskspace_material_admin_read on public.taskspace_material_master;
create policy taskspace_material_admin_read on public.taskspace_material_master for select to authenticated using(public.is_global_admin());

create or replace function public.import_taskspace_masters(p_suppliers jsonb,p_materials jsonb,p_apply boolean default false,p_expected_revision text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 revision text; supplier_counts jsonb; material_counts jsonb; supplier_changes jsonb; material_changes jsonb;
begin
 if not public.is_global_admin() then raise exception '管理者権限が必要です' using errcode='42501'; end if;
 if p_apply is null or jsonb_typeof(p_suppliers) is distinct from 'array' or jsonb_typeof(p_materials) is distinct from 'array' then raise exception '取り込みデータの形式が不正です'; end if;
 if jsonb_array_length(p_suppliers) not between 1 and 20000 or jsonb_array_length(p_materials) not between 1 and 20000 then raise exception '取り込みは1〜20000件で指定してください'; end if;
 if exists(select 1 from jsonb_array_elements(p_suppliers) v where jsonb_typeof(v) is distinct from 'object' or jsonb_typeof(v->'supplier_code') is distinct from 'string' or jsonb_typeof(v->'supplier_name') is distinct from 'string')
 or exists(select 1 from jsonb_array_elements(p_materials) v where jsonb_typeof(v) is distinct from 'object' or jsonb_typeof(v->'material_code') is distinct from 'string' or jsonb_typeof(v->'material_name') is distinct from 'string' or jsonb_typeof(v->'supplier_code') is distinct from 'string' or jsonb_typeof(v->'order_unit') is distinct from 'string' or coalesce(jsonb_typeof(v->'order_pack'),'null') not in ('string','null')) then raise exception 'コード・名称・単位は文字列で指定してください'; end if;
 if exists(select 1 from jsonb_array_elements(p_materials) v where v->>'order_pack' is not null and (v->>'order_pack') !~ '^(0|[1-9][0-9]{0,8})(\.[0-9]{1,6})?$') then raise exception '手配入数は整数9桁・小数6桁以内の0以上の数値で指定してください'; end if;
 perform pg_advisory_xact_lock(hashtextextended('taskspace-master-import',0));
 drop table if exists pg_temp.taskspace_import_suppliers;
 drop table if exists pg_temp.taskspace_import_materials;
 create temporary table taskspace_import_suppliers(supplier_code text primary key,supplier_name text not null) on commit drop;
 create temporary table taskspace_import_materials(material_code text,material_name text not null,supplier_code text,order_pack numeric(15,6),order_unit text not null,primary key(material_code,supplier_code)) on commit drop;
 insert into pg_temp.taskspace_import_suppliers select supplier_code,supplier_name from jsonb_to_recordset(p_suppliers) as r(supplier_code text,supplier_name text);
 insert into pg_temp.taskspace_import_materials select material_code,material_name,supplier_code,order_pack::numeric,order_unit from jsonb_to_recordset(p_materials) as r(material_code text,material_name text,supplier_code text,order_pack text,order_unit text);
 if exists(select 1 from pg_temp.taskspace_import_suppliers where length(supplier_code) not between 1 and 100 or supplier_code<>btrim(supplier_code) or supplier_code ~ '[[:cntrl:]]' or length(supplier_name)>300)
 or exists(select 1 from pg_temp.taskspace_import_materials where length(material_code) not between 1 and 100 or material_code<>btrim(material_code) or material_code ~ '[[:cntrl:]]' or length(supplier_code) not between 1 and 100 or supplier_code<>btrim(supplier_code) or supplier_code ~ '[[:cntrl:]]' or length(material_name)>300 or length(order_unit)>50) then raise exception 'コード・名称・単位の文字数や形式を確認してください'; end if;
 if exists(select 1 from pg_temp.taskspace_import_materials m where not exists(select 1 from pg_temp.taskspace_import_suppliers s where s.supplier_code=m.supplier_code) and not exists(select 1 from public.taskspace_supplier_master s where s.supplier_code=m.supplier_code)) then raise exception '原料に対応する仕入先がありません'; end if;
 select md5(jsonb_build_object(
  'suppliers',(select coalesce(jsonb_agg(to_jsonb(s) order by supplier_code),'[]'::jsonb) from public.taskspace_supplier_master s),
  'materials',(select coalesce(jsonb_agg(to_jsonb(m) order by material_code,supplier_code),'[]'::jsonb) from public.taskspace_material_master m)
 )::text) into revision;
 if p_apply and (p_expected_revision is null or p_expected_revision<>revision) then raise exception '差分確認後にマスタが更新されました。もう一度差分を確認してください' using errcode='40001'; end if;

 select jsonb_build_object('added',count(*) filter(where s.supplier_code is null),'changed',count(*) filter(where s.supplier_code is not null and s.supplier_name is distinct from i.supplier_name),'unchanged',count(*) filter(where s.supplier_code is not null and s.supplier_name is not distinct from i.supplier_name))
 into supplier_counts from pg_temp.taskspace_import_suppliers i left join public.taskspace_supplier_master s using(supplier_code);
 select jsonb_build_object('added',count(*) filter(where m.material_code is null),'changed',count(*) filter(where m.material_code is not null and (m.material_name,m.order_pack,m.order_unit) is distinct from (i.material_name,i.order_pack,i.order_unit)),'unchanged',count(*) filter(where m.material_code is not null and (m.material_name,m.order_pack,m.order_unit) is not distinct from (i.material_name,i.order_pack,i.order_unit)))
 into material_counts from pg_temp.taskspace_import_materials i left join public.taskspace_material_master m using(material_code,supplier_code);
 select coalesce(jsonb_agg(change order by code),'[]'::jsonb) into supplier_changes from (
  select i.supplier_code as code,jsonb_build_object('code',i.supplier_code,'kind',case when s.supplier_code is null then 'added' else 'changed' end,'before',case when s.supplier_code is null then null else to_jsonb(s)-'updated_at' end,'after',to_jsonb(i)) as change
  from pg_temp.taskspace_import_suppliers i left join public.taskspace_supplier_master s using(supplier_code)
  where s.supplier_code is null or s.supplier_name is distinct from i.supplier_name order by i.supplier_code limit 200
 ) changes;
 select coalesce(jsonb_agg(change order by code,supplier_code),'[]'::jsonb) into material_changes from (
  select i.material_code as code,i.supplier_code,jsonb_build_object('code',i.material_code,'supplier_code',i.supplier_code,'kind',case when m.material_code is null then 'added' else 'changed' end,'before',case when m.material_code is null then null else (to_jsonb(m)-'updated_at') || jsonb_build_object('order_pack',m.order_pack::text) end,'after',to_jsonb(i) || jsonb_build_object('order_pack',i.order_pack::text)) as change
  from pg_temp.taskspace_import_materials i left join public.taskspace_material_master m using(material_code,supplier_code)
  where m.material_code is null or (m.material_name,m.order_pack,m.order_unit) is distinct from (i.material_name,i.order_pack,i.order_unit) order by i.material_code,i.supplier_code limit 200
 ) changes;
 if p_apply then
  insert into public.taskspace_supplier_master as current(supplier_code,supplier_name)
   select supplier_code,supplier_name from pg_temp.taskspace_import_suppliers
   on conflict(supplier_code) do update set supplier_name=excluded.supplier_name,updated_at=clock_timestamp()
   where current.supplier_name is distinct from excluded.supplier_name;
  insert into public.taskspace_material_master as current(material_code,material_name,supplier_code,order_pack,order_unit)
   select material_code,material_name,supplier_code,order_pack,order_unit from pg_temp.taskspace_import_materials
   on conflict(material_code,supplier_code) do update set material_name=excluded.material_name,order_pack=excluded.order_pack,order_unit=excluded.order_unit,updated_at=clock_timestamp()
   where (current.material_name,current.order_pack,current.order_unit) is distinct from (excluded.material_name,excluded.order_pack,excluded.order_unit);
 end if;
 return jsonb_build_object('revision',revision,'applied',p_apply,'suppliers',supplier_counts,'materials',material_counts,'supplier_changes',supplier_changes,'material_changes',material_changes);
end;
$$;
revoke all on function public.import_taskspace_masters(jsonb,jsonb,boolean,text) from public;
grant execute on function public.import_taskspace_masters(jsonb,jsonb,boolean,text) to authenticated;
commit;
