import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
test('kanban SQL preserves task RLS, tag sharing, ordering, concurrency and transactional rollback',{skip:!process.env.PGLITE_MODULE},async()=>{
 const { PGlite }=await import(pathToFileURL(path.resolve(process.env.PGLITE_MODULE)).href),db=new PGlite();
 const owner='550e8400-e29b-41d4-a716-446655440001',other='550e8400-e29b-41d4-a716-446655440002',third='550e8400-e29b-41d4-a716-446655440003';
 try{
 await db.exec(`create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}');insert into auth.users(id) values('${owner}'),('${other}'),('${third}');
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated;
 create table public.users(id uuid primary key,name text,email text);insert into public.users(id) values('${owner}'),('${other}'),('${third}');
 create table public.roles(id int primary key,name text);insert into public.roles values(1,'admin');create table public.user_roles(user_id uuid,role_id int);insert into public.user_roles values('${owner}',1);
 create function public.is_global_admin() returns boolean language sql stable security definer set search_path='' as $$select auth.uid()='${owner}'::uuid$$;grant execute on function public.is_global_admin() to authenticated;`);
 for(const file of ['20261215090000_create_personal_task_manager.sql','20261215093000_add_task_manager_tags.sql','20261215100000_add_task_manager_monthly_copy.sql','20261215110000_add_task_manager_vertical_and_order.sql','20261215120000_taskspace_sharing.sql','20261215130000_taskspace_accounts_and_untimed_tasks.sql','20261216100000_taskspace_members_without_key.sql','20261222100000_taskspace_kanban.sql'])await db.exec(await readFile('supabase/migrations/'+file,'utf8'));
 await db.exec(await readFile('supabase/migrations/20261222100000_taskspace_kanban.sql','utf8'));
 await db.exec(`insert into public.taskspace_members(user_id) values('${other}');set request.jwt.claim.sub='${owner}';set role authenticated;`);
 const insertTask=async(title,tags,parent=null)=>(await db.query('insert into public.task_manager_tasks(title,tags,parent_id) values($1,$2,$3) returning to_jsonb(task_manager_tasks) v',[title,tags,parent])).rows[0].v;
 let a=await insertTask('月次',['TS','月次','確認']),b=await insertTask('週次',['TS','週次']),multi=await insertTask('複数',['TS','月次','週次']),hidden=await insertTask('秘密',['秘密','月次']);await insertTask('子タスク',['TS','月次'],a.id);
 const insertBoard=async(workspace=owner,group='tags',columns=['月次','週次','日次'])=>(await db.query('insert into public.taskspace_kanban_boards(workspace_id,name,group_by,columns,filter_tags) values($1,$2,$3,$4,$5) returning to_jsonb(taskspace_kanban_boards) v',[workspace,'仕事ボード',group,columns,['TS']])).rows[0].v;
 let board=await insertBoard();assert.equal(board.user_id,owner);
 const move=async(record,task,from,to,order)=> (await db.query('select public.move_taskspace_kanban_card($1,$2,$3,$4,$5,$6,$7) v',[record.id,task.id,from,to,order,task.updated_at,record.updated_at])).rows[0].v;
 let result=await move(board,a,'月次','週次',[b.id,a.id]);assert.deepEqual(result.task.tags,['TS','確認','週次']);assert.deepEqual(result.board.card_order['value:週次'],[b.id,a.id]);a=result.task;board=result.board;
 const oldTaskTime=a.updated_at;result=await move(board,a,'週次','週次',[a.id,b.id]);assert.equal(result.task.updated_at,oldTaskTime);assert.deepEqual(result.board.card_order['value:週次'],[a.id,b.id]);board=result.board;
 await assert.rejects(()=>move({...board,updated_at:'2000-01-01T00:00:00Z'},a,'週次','月次',[a.id]),/ボードが更新/);
 await assert.rejects(()=>move(board,{...a,updated_at:'2000-01-01T00:00:00Z'},'週次','月次',[a.id]),/タスクが更新/);
 await assert.rejects(()=>move(board,a,'週次','月次',[a.id,a.id]),/並び順/);
 assert.deepEqual((await db.query('select tags from public.task_manager_tasks where id=$1',[a.id])).rows[0].tags,['TS','確認','週次']);
 result=await move(board,multi,'月次','週次',[multi.id,a.id,b.id]);multi=result.task;board=result.board;assert.deepEqual(multi.tags,['TS','週次']);
 result=await move(board,multi,'週次',null,[multi.id]);multi=result.task;board=result.board;assert.deepEqual(multi.tags,['TS']);
 let statusBoard=await insertBoard(owner,'status',['todo','doing','done']);result=await move(statusBoard,a,'todo','doing',[a.id]);a=result.task;statusBoard=result.board;assert.equal(a.status,'doing');assert.deepEqual(a.tags,['TS','確認','週次']);
 await assert.rejects(()=>move(statusBoard,a,'doing',null,[a.id]),/未設定/);
 // Another user's private board and a workspace with no sharing are inaccessible.
 await db.exec(`set request.jwt.claim.sub='${other}'`);assert.equal((await db.query('select count(*)::int n from public.taskspace_kanban_boards')).rows[0].n,0);await assert.rejects(()=>move(board,a,'週次','月次',[a.id]),/参照/);await assert.rejects(()=>insertBoard(owner),/row-level security/);
 await db.exec(`reset role;insert into public.taskspace_shares(owner_id,member_id,tags,edit_tags,hidden_tags) values('${owner}','${other}',array['TS'],'{}',array['秘密']);set role authenticated;`);
 let sharedBoard=await insertBoard(owner,'status',['todo','doing','done']);await assert.rejects(()=>move(sharedBoard,a,'doing','done',[a.id]),/参照|編集|permission|policy/);
 await db.exec(`reset role;update public.taskspace_shares set edit_tags=array['TS'] where owner_id='${owner}' and member_id='${other}';set role authenticated;`);
 result=await move(sharedBoard,a,'doing','done',[a.id]);a=result.task;sharedBoard=result.board;assert.equal(a.status,'done');
 const sharedTags=await insertBoard(owner);await assert.rejects(()=>move(sharedTags,a,'週次','月次',[a.id]),/所有者/);
 // Injecting a hidden task into the card-order list rolls back the status update too.
 await assert.rejects(()=>move(sharedBoard,a,'done','doing',[a.id,hidden.id]),/対象外/);assert.equal((await db.query('select status from public.task_manager_tasks where id=$1',[a.id])).rows[0].status,'done');
 // Viewing a private board never creates task access, and removing a share hides its settings.
 await db.exec(`reset role;delete from public.taskspace_shares where member_id='${other}';set role authenticated;`);assert.equal((await db.query('select count(*)::int n from public.taskspace_kanban_boards')).rows[0].n,0);
 await db.exec(`set request.jwt.claim.sub='${third}'`);await assert.rejects(()=>insertBoard(third),/row-level security/);
 await db.exec(`reset role;set role anon`);await assert.rejects(()=>db.query('select * from public.taskspace_kanban_boards'),/permission/);
 }finally{await db.close();}
});
