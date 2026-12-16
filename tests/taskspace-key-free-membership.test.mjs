import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const modulePath = process.env.PGLITE_MODULE;
test('fresh TaskSpace membership uses a table without any registration key', { skip: !modulePath }, async () => {
  const { PGlite } = await import(pathToFileURL(path.resolve(modulePath)).href);
  const db = new PGlite();
  const admin = '550e8400-e29b-41d4-a716-446655440001';
  const member = '550e8400-e29b-41d4-a716-446655440002';
  const other = '550e8400-e29b-41d4-a716-446655440003';
  try {
    await db.exec(`create role anon; create role authenticated; create schema auth;
      create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}');
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      grant usage on schema auth to authenticated;
      create table public.users(id uuid primary key,name text,email text);
      create table public.roles(id int primary key,name text);
      create table public.user_roles(user_id uuid,role_id int);
      insert into public.roles values(1,'admin');
      insert into auth.users(id,email,raw_user_meta_data) values('${admin}','admin@test','{"name":"管理者"}'),('${member}','member@test','{"name":"本人"}'),('${other}','other@test','{}');
      insert into public.users values('${admin}','管理者','admin@test');
      insert into public.user_roles values('${admin}',1);
      create function public.is_global_admin() returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from public.user_roles ur join public.roles r on r.id=ur.role_id where ur.user_id=auth.uid() and r.name='admin')$$;`);
    for (const file of ['20261215090000_create_personal_task_manager.sql', '20261215093000_add_task_manager_tags.sql', '20261215100000_add_task_manager_monthly_copy.sql', '20261215110000_add_task_manager_vertical_and_order.sql', '20261215120000_taskspace_sharing.sql', '20261215130000_taskspace_accounts_and_untimed_tasks.sql', '20261216100000_taskspace_members_without_key.sql']) {
      await db.exec(await readFile('supabase/migrations/' + file, 'utf8'));
    }
    assert.equal((await db.query("select to_regclass('public.taskspace_registration_secret') v")).rows[0].v, null);
    assert.equal((await db.query("select to_regprocedure('public.register_taskspace_member(text)') v")).rows[0].v, null);
    assert.equal((await db.query('select count(*)::int n from public.taskspace_members')).rows[0].n, 0);
    await db.exec(`set request.jwt.claim.sub='${admin}';set role authenticated`);
    await db.query("insert into public.task_manager_tasks(title,tags) values('共有するタスク',array['TS'])");
    assert.equal((await db.query('select public.get_taskspace_admin_overview() v')).rows[0].v.users.length, 1);
    await db.exec(`set request.jwt.claim.sub='${member}'`);
    assert.equal((await db.query('select public.is_taskspace_member() v')).rows[0].v, false);
    assert.equal((await db.query('select * from public.task_manager_tasks')).rows.length, 0);
    await assert.rejects(() => db.query('select public.get_my_taskspace_context()'));
    await assert.rejects(() => db.query("insert into public.task_manager_tasks(title) values('未登録の作成')"));
    await db.query('select public.register_taskspace_member()');
    await db.query('select public.register_taskspace_member()');
    assert.equal((await db.query('select public.is_taskspace_member() v')).rows[0].v, true);
    assert.equal((await db.query('select public.is_taskspace_member($1) v', [other])).rows[0].v, false);
    assert.deepEqual((await db.query('select user_id,email,display_name from public.taskspace_members')).rows, [{ user_id: member, email: 'member@test', display_name: '本人' }]);
    await assert.rejects(() => db.query('insert into public.taskspace_members(user_id) values($1)', [other]));
    await assert.rejects(() => db.query('select public.register_taskspace_member($1::uuid)', [other]));
    await db.exec(`set request.jwt.claim.sub='${admin}'`);
    assert.equal((await db.query('select public.get_taskspace_admin_overview() v')).rows[0].v.users.length, 2);
    await db.query("select public.set_taskspace_user_access($1,$2,array['TS'],'{}','{}')", [member, admin]);
    await db.exec(`set request.jwt.claim.sub='${member}'`);
    assert.equal((await db.query('select * from public.task_manager_tasks')).rows.length, 1);
    assert.equal((await db.query("update public.task_manager_tasks set status='done' returning id")).rows.length, 0);
    await db.exec("reset role;set request.jwt.claim.sub='';set role anon");
    await assert.rejects(() => db.query('select public.register_taskspace_member()'));
    await db.exec('reset role');
    await db.exec(await readFile('supabase/migrations/20261216100000_taskspace_members_without_key.sql', 'utf8'));
    assert.equal((await db.query('select count(*)::int n from public.taskspace_members')).rows[0].n, 1);
  } finally { await db.close(); }
});
