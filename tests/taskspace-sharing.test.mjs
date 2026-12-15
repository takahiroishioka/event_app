import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
// PGLITE_MODULEにPGliteのESMエントリーパスを指定して実行します。
const modulePath = process.env.PGLITE_MODULE;
test('TaskSpace sharing policies and admin authorization', { skip: !modulePath }, async () => {
const { PGlite } = await import(pathToFileURL(path.resolve(modulePath)).href);
const db = new PGlite();
const owner='550e8400-e29b-41d4-a716-446655440000';
const other='550e8400-e29b-41d4-a716-446655440099';

const third='550e8400-e29b-41d4-a716-446655440088';
try {
 await db.exec(`create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated;
 insert into auth.users values('${owner}'),('${other}'),('${third}');
 create table public.users(id uuid primary key,name text,email text);insert into public.users values('${owner}','管理者','admin@test'),('${other}','メンバー','member@test'),('${third}','第三者','third@test');
 create table public.roles(id int primary key,name text);insert into public.roles values(1,'admin');create table public.user_roles(user_id uuid,role_id int);insert into public.user_roles values('${owner}',1);
 create function public.is_global_admin() returns boolean language sql stable security definer set search_path='' as $$ select exists(select 1 from public.user_roles ur join public.roles r on r.id=ur.role_id where ur.user_id=auth.uid() and r.name='admin') $$;
 grant execute on function public.is_global_admin() to authenticated;`);
 for(const file of ['20261215090000_create_personal_task_manager.sql','20261215093000_add_task_manager_tags.sql','20261215100000_add_task_manager_monthly_copy.sql','20261215110000_add_task_manager_vertical_and_order.sql','20261215120000_taskspace_sharing.sql'])await db.exec(await readFile('supabase/migrations/'+file,'utf8'));
 await db.exec(`set request.jwt.claim.sub='${owner}';set role authenticated;`);
 const hidden=(await db.query("insert into public.task_manager_tasks(title,tags) values('秘密の親',array['秘密']) returning id")).rows[0].id;
 const shared=(await db.query("insert into public.task_manager_tasks(title,tags,parent_id) values('共有の子',array['経理'],$1) returning id",[hidden])).rows[0].id;
 await db.query("insert into public.task_manager_tasks(title,tags) values('タグなし','{}')");
 assert.equal((await db.query('select count(*)::int n from public.task_manager_tasks')).rows[0].n,3);
 await db.query(`select public.set_taskspace_user_access($1,$2,$3,'{}','{}')`,[other,owner,['経理']]);
 assert.equal((await db.query('select public.get_taskspace_admin_overview() v')).rows[0].v.users.length,3);
 await db.exec(`set request.jwt.claim.sub='${other}'`);
 let visible=(await db.query('select * from public.task_manager_tasks')).rows;
 assert.equal(visible.length,1);assert.equal(visible[0].id,shared);
 assert.equal((await db.query('select public.get_my_taskspace_context() v')).rows[0].v.spaces.length,2);
 assert.equal((await db.query("update public.task_manager_tasks set status='done' where id=$1 returning id",[shared])).rows.length,0);
 assert.equal((await db.query('delete from public.task_manager_tasks where id=$1 returning id',[shared])).rows.length,0);
 await assert.rejects(()=>db.query(`select public.set_taskspace_user_access($1,$2,$3,$3,'{}')`,[other,owner,['秘密']]));
 await assert.rejects(()=>db.query('select public.get_taskspace_admin_overview()'));
 await assert.rejects(()=>db.query("update public.taskspace_shares set tags=array['秘密']"));
 await db.exec(`set request.jwt.claim.sub='${owner}'`);
 await db.query(`select public.set_taskspace_user_access($1,$2,$3,$3,'{}')`,[other,owner,['経理']]);
 await db.exec(`set request.jwt.claim.sub='${other}'`);
 assert.equal((await db.query("update public.task_manager_tasks set status='done',notes='編集した' where id=$1 returning id",[shared])).rows.length,1);
 await assert.rejects(()=>db.query("update public.task_manager_tasks set tags=array['経理','秘密'] where id=$1",[shared]));
 await assert.rejects(()=>db.query('update public.task_manager_tasks set parent_id=null where id=$1',[shared]));
 await assert.rejects(()=>db.query('update public.task_manager_tasks set sort_order=999 where id=$1',[shared]));
 await db.exec(`set request.jwt.claim.sub='${third}'`);
 assert.equal((await db.query('select * from public.task_manager_tasks')).rows.length,0);
 await db.exec(`set request.jwt.claim.sub='${owner}'`);
 await db.query(`select public.set_taskspace_user_access($1,$2,$3,'{}','{}')`,[other,owner,[]]);
 await db.exec(`set request.jwt.claim.sub='${other}'`);
 assert.equal((await db.query('select * from public.task_manager_tasks')).rows.length,0);

 await db.exec(`set request.jwt.claim.sub='${owner}'`);
 const mixed=(await db.query("insert into public.task_manager_tasks(title,tags) values('複数タグ',array['TS','経理']) returning id")).rows[0].id;
 const ts=(await db.query("insert into public.task_manager_tasks(title,tags) values('TS専用',array['TS']) returning id")).rows[0].id;
 await db.query("select public.set_taskspace_user_access($1,$2,array['TS'],array['TS'],array['経理'])",[other,owner]);
 await db.exec(`set request.jwt.claim.sub='${other}'`);
 const allowed=(await db.query('select id from public.task_manager_tasks')).rows.map(r=>r.id);
 assert.deepEqual(allowed,[ts]);assert.ok(!allowed.includes(mixed));
 await db.exec(`set request.jwt.claim.sub='${owner}'`);
 await db.query("select public.set_taskspace_user_access($1,$2,array['TS','経理'],array['TS'],'{}')",[other,owner]);
 await db.exec(`set request.jwt.claim.sub='${other}'`);
 assert.equal((await db.query("update public.task_manager_tasks set status='todo' where id=$1 returning id",[shared])).rows.length,0);
 assert.equal((await db.query("update public.task_manager_tasks set status='done' where id=$1 returning id",[ts])).rows.length,1);
 await db.exec(`set request.jwt.claim.sub='${owner}'`);
 await assert.rejects(()=>db.query("select public.set_taskspace_user_access($1,$2,array['TS'],array['秘密'],'{}')",[other,owner]));
 await assert.rejects(()=>db.query("select public.set_taskspace_user_access($1,$2,array['TS'],'{}',array['TS'])",[other,owner]));
 await db.exec('reset role');await db.exec(await readFile('supabase/migrations/20261215120000_taskspace_sharing.sql','utf8'));
 console.log('PASS: actual RLS, explicit tag sharing, hidden parent and untagged isolation, read-only/editor limits, no privilege escalation, unrelated user isolation, revoke, settings and safe rerun');

 await db.exec(await readFile('supabase/migrations/20261215130000_taskspace_accounts_and_untimed_tasks.sql','utf8'));await db.exec('set role authenticated');
 await db.query('select public.set_taskspace_tag_accounts($1,$2,$3,$4,$5)',[owner,'TS',[other,third],[other],[other]]);
 const shares=(await db.query('select * from public.taskspace_shares order by member_id')).rows;
 assert.ok(shares.find(s=>s.member_id===other).tags.includes('経理'));
 assert.ok(shares.find(s=>s.member_id===other).edit_tags.includes('TS'));
 assert.ok(shares.find(s=>s.member_id===third).hidden_tags.includes('TS'));
 const prior=JSON.stringify(shares);
 await assert.rejects(()=>db.query('select public.set_taskspace_tag_accounts($1,$2,$3,$4,$5)',[owner,'TS',[third,'ffffffff-ffff-4fff-afff-ffffffffffff'],[],[]]));
 assert.equal(JSON.stringify((await db.query('select * from public.taskspace_shares order by member_id')).rows),prior);
 await assert.rejects(()=>db.query('select public.set_taskspace_tag_accounts($1,$2,$3,$4,$5)',[owner,'TS',[other],[],[other]]));
 await db.exec(`set request.jwt.claim.sub='${third}'`);
 await assert.rejects(()=>db.query('select public.set_taskspace_tag_accounts($1,$2,$3,$4,$5)',[owner,'TS',[other],[other],[]]));
 await db.exec('reset role');await db.exec(await readFile('supabase/migrations/20261215130000_taskspace_accounts_and_untimed_tasks.sql','utf8'));
 console.log('PASS: tag account batch, preserved other tags, unchecked denied, edit grant, atomic rollback, invalid input and admin-only access');

 await db.exec(`set request.jwt.claim.sub='${owner}';set role authenticated`);
 await db.query("insert into public.task_manager_tasks(title,tags,start_date,end_date,all_day,start_time,end_time) values('時間なし月次',array['月次'],'2027-01-15','2027-01-15',true,'09:30','10:45')");
 await db.query("select public.copy_task_manager_month('2027-01-01','2027-02-01')");
 const untimed=(await db.query("select all_day,start_time,end_time from public.task_manager_tasks where title='時間なし月次' and monthly_copy_month='2027-02-01'")).rows[0];
 assert.equal(untimed.all_day,true);assert.equal(untimed.start_time,'09:30:00');assert.equal(untimed.end_time,'10:45:00');
 console.log('PASS: untimed flag and stored times survive monthly copy');
}finally{await db.close();}

});
