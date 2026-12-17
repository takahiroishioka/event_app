import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

test('negotiations preserve supplier links, progress history, atomicity and admin access', { skip: !process.env.PGLITE_MODULE }, async () => {
  const { PGlite } = await import(pathToFileURL(path.resolve(process.env.PGLITE_MODULE)).href);
  const db = new PGlite(), admin = '550e8400-e29b-41d4-a716-446655440001', other = '550e8400-e29b-41d4-a716-446655440002';
  const id = '550e8400-e29b-41d4-a716-446655440010';
  try {
    await db.exec(`create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);insert into auth.users values('${admin}'),('${other}');
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated;
      create function public.is_global_admin() returns boolean language sql stable security definer set search_path='' as $$select auth.uid()='${admin}'::uuid$$;`);
    await db.exec(await readFile('supabase/migrations/20261217090000_taskspace_material_supplier_masters.sql', 'utf8'));
    const sql = await readFile('supabase/migrations/20261217100000_taskspace_negotiation_progress.sql', 'utf8'); await db.exec(sql);
    await db.exec(`insert into public.taskspace_supplier_master(supplier_code,supplier_name) values('001','仕入先A'),('002','仕入先B');
      insert into public.taskspace_material_master(material_code,material_name,supplier_code) values('01','原料A','001'),('02','原料B','001'),('03','原料C','002');
      set request.jwt.claim.sub='${admin}';set role authenticated`);
    const input = { title: '1月の商談', supplier_code: '001', status: 'todo', assignee: '担当A', due_date: '2027-01-15', next_action: '連絡する', notes: '確認事項' };
    const items = [{ material_code: '01', status: 'todo' }, { material_code: '02', status: 'todo' }];
    const save = async (values, targets, expected = null, note = '', caseId = id) => (await db.query('select public.save_taskspace_negotiation($1,$2::jsonb,$3::jsonb,$4,$5) v', [caseId, JSON.stringify(values), JSON.stringify(targets), expected, note])).rows[0].v;
    const histories = async () => (await db.query('select changes,note from public.taskspace_negotiation_history order by created_at,id')).rows;
    const first = await save(input, items); assert.equal(first.record.created_by, admin); assert.equal(first.items.length, 2); assert.equal((await histories()).length, 1);
    const same = await save(input, [...items].reverse(), first.record.updated_at); assert.equal(same.record.updated_at, first.record.updated_at); assert.equal((await histories()).length, 1);
    const values = { ...input, status: 'waiting_supplier', next_action: '先方の返答を確認' }, targets = [{ material_code: '01', status: 'done' }, items[1]];
    const updated = await save(values, targets, first.record.updated_at, '先方へ連絡済み'); assert.equal(updated.record.status, 'waiting_supplier'); assert.equal((await histories())[1].changes.before.status, 'todo'); assert.equal((await histories())[1].note, '先方へ連絡済み');
    await assert.rejects(() => save(input, items, first.record.updated_at), /別の画面/);
    await assert.rejects(() => save(input, [{ material_code: '03', status: 'todo' }], updated.record.updated_at), /属さない/);
    await assert.rejects(() => save(input, [items[0], items[0]], updated.record.updated_at), /重複/);
    const moved = await save({ ...values, supplier_code: '002' }, [{ material_code: '03', status: 'doing' }], updated.record.updated_at);
    assert.equal(moved.items[0].supplier_code, '002'); assert.equal(moved.items[0].material_code, '03'); assert.equal((await histories()).length, 3);
    await assert.rejects(() => save({ ...values, title: '', supplier_code: '002' }, [], moved.record.updated_at));
    assert.equal((await db.query('select material_code from public.taskspace_negotiation_items')).rows[0].material_code, '03'); assert.equal((await histories()).length, 3);
    await db.exec('reset role');await db.exec(`create function public.reject_negotiation_history_test() returns trigger language plpgsql as $$begin if new.note='失敗テスト' then raise exception 'history failure';end if;return new;end;$$;
      create trigger reject_history_test before insert on public.taskspace_negotiation_history for each row execute function public.reject_negotiation_history_test();set role authenticated`);
    await assert.rejects(() => save({ ...values, supplier_code: '002', status: 'completed' }, [{ material_code: '03', status: 'done' }], moved.record.updated_at, '失敗テスト'), /history failure/);
    assert.equal((await db.query('select status from public.taskspace_negotiations')).rows[0].status, 'waiting_supplier'); assert.equal((await db.query('select status from public.taskspace_negotiation_items')).rows[0].status, 'doing'); assert.equal((await histories()).length, 3);
    const supplierWide = await save({ ...input, title: '仕入先全体の商談' }, [], null, '', '550e8400-e29b-41d4-a716-446655440011'); assert.equal(supplierWide.items.length, 0);
    await db.exec(`set request.jwt.claim.sub='${other}'`);
    for (const table of ['taskspace_negotiations', 'taskspace_negotiation_items', 'taskspace_negotiation_history']) assert.equal((await db.query(`select * from public.${table}`)).rows.length, 0);
    await assert.rejects(() => save(input, []));
    await assert.rejects(() => db.query("update public.taskspace_negotiations set status='completed'"));
    await assert.rejects(() => db.query("insert into public.taskspace_negotiation_history(negotiation_id,kind,changes) values($1,'created','{}')", [id]));
    await db.exec("reset role;set role anon");await assert.rejects(() => save(input, []));await db.exec('reset role');await db.exec(sql);
    assert.equal((await db.query('select count(*)::int n from public.taskspace_negotiations')).rows[0].n, 2);
  } finally { await db.close(); }
});
