import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
test('task deletion is owner-only, includes confirmed descendants, detects changes and rolls back atomically',{skip:!process.env.PGLITE_MODULE},async()=>{
 const { PGlite }=await import(pathToFileURL(path.resolve(process.env.PGLITE_MODULE)).href),db=new PGlite();
 const owner='550e8400-e29b-41d4-a716-446655440001',other='550e8400-e29b-41d4-a716-446655440002';
 try{
 await db.exec(`create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}');insert into auth.users(id) values('${owner}'),('${other}');
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated;
 create table public.users(id uuid primary key,name text,email text);insert into public.users(id) values('${owner}'),('${other}');
 create table public.roles(id int primary key,name text);insert into public.roles values(1,'admin');create table public.user_roles(user_id uuid,role_id int);insert into public.user_roles values('${owner}',1);
 create function public.is_global_admin() returns boolean language sql stable security definer set search_path='' as $$select auth.uid()='${owner}'::uuid$$;grant execute on function public.is_global_admin() to authenticated;`);
 for(const file of ['20261215090000_create_personal_task_manager.sql','20261215093000_add_task_manager_tags.sql','20261215100000_add_task_manager_monthly_copy.sql','20261215110000_add_task_manager_vertical_and_order.sql','20261215120000_taskspace_sharing.sql','20261215130000_taskspace_accounts_and_untimed_tasks.sql','20261216100000_taskspace_members_without_key.sql','20261222110000_taskspace_delete_tasks.sql'])await db.exec(await readFile('supabase/migrations/'+file,'utf8'));
 await db.exec(await readFile('supabase/migrations/20261222110000_taskspace_delete_tasks.sql','utf8'));
 await db.exec(`insert into public.taskspace_members(user_id) values('${other}');insert into public.taskspace_shares(owner_id,member_id,tags,edit_tags) values('${owner}','${other}',array['TS'],array['TS']);set request.jwt.claim.sub='${owner}';set role authenticated`);
 const add=async(title,parent=null)=>(await db.query('insert into public.task_manager_tasks(title,tags,parent_id) values($1,array[\'TS\'],$2) returning id',[title,parent])).rows[0].id;
 const root=await add('親'),child=await add('子',root),unrelated=await add('別タスク');
 const snapshot=async ids=>(await db.query('select jsonb_build_object(\'id\',id,\'updated_at\',updated_at) v from public.task_manager_tasks where id=any($1::uuid[])',[ids])).rows.map(row=>row.v);
 const remove=async(id,expected)=>(await db.query('select public.delete_taskspace_task($1,$2::jsonb) v',[id,JSON.stringify(expected)])).rows[0].v;
 await assert.rejects(async()=>remove(root,await snapshot([root])),/更新/);
 let expected=await snapshot([root,child]);const grand=await add('孫',child);await assert.rejects(()=>remove(root,expected),/更新/);
 expected=await snapshot([root,child,grand]);await db.query('update public.task_manager_tasks set title=$1 where id=$2',['子を変更',child]);await assert.rejects(()=>remove(root,expected),/更新/);
 expected=await snapshot([root,child,grand]);await db.exec(`set request.jwt.claim.sub='${other}'`);await assert.rejects(()=>remove(root,expected),/見つかりません/);await db.exec(`set request.jwt.claim.sub='${owner}'`);
 // Force a failure after the grandchild is deleted, and verify full rollback.
 await db.exec(`reset role;create function public.fail_delete_child() returns trigger language plpgsql as $$begin if old.id='${child}'::uuid then raise exception 'forced failure';end if;return old;end$$;create trigger fail_delete_child before delete on public.task_manager_tasks for each row execute function public.fail_delete_child();set role authenticated;`);
 await assert.rejects(()=>remove(root,expected),/forced failure/);assert.equal((await db.query('select count(*)::int n from public.task_manager_tasks')).rows[0].n,4);
 await db.exec('reset role;drop trigger fail_delete_child on public.task_manager_tasks;set role authenticated');
 const result=await remove(root,expected);assert.deepEqual(new Set(result.deleted_ids),new Set([root,child,grand]));assert.equal((await db.query('select id from public.task_manager_tasks')).rows[0].id,unrelated);
 const last=await snapshot([unrelated]);await assert.rejects(()=>remove(unrelated,[...last,...last]),/更新/);await remove(unrelated,last);assert.equal((await db.query('select count(*)::int n from public.task_manager_tasks')).rows[0].n,0);
 await db.exec('reset role;set role anon');await assert.rejects(()=>remove(root,expected),/permission/);
 }finally{await db.close();}
});
