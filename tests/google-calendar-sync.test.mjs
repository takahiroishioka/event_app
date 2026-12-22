import { registerHooks } from 'node:module';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
registerHooks({ resolve(specifier, context, next) {
  if (specifier === 'server-only') return { url: 'data:text/javascript,export default {}', shortCircuit: true };
  if (specifier === '@/lib/supabase/server') return { url: 'data:text/javascript,export async function createClient(){return globalThis.__calendarUserDB}', shortCircuit: true };
  if (specifier.startsWith('@/')) return next(pathToFileURL(path.resolve(specifier.slice(2) + '.ts')).href, context);
  if (specifier === './task-manager' && context.parentURL?.endsWith('/lib/google-calendar.ts')) return next('./task-manager.ts', context);
  return next(specifier, context);
} });

test('real SQL and synchronization preserve isolation, retries, conflicts and private/work destinations', { skip: !process.env.PGLITE_MODULE }, async () => {
  const { PGlite } = await import(pathToFileURL(path.resolve(process.env.PGLITE_MODULE)).href), db = new PGlite();
  const owner = '550e8400-e29b-41d4-a716-446655440001', other = '550e8400-e29b-41d4-a716-446655440002', taskId = '550e8400-e29b-41d4-a716-446655440010', task2 = '550e8400-e29b-41d4-a716-446655440011', caseId = '550e8400-e29b-41d4-a716-446655440020';
  const oldFetch = global.fetch;
  process.env.APP_URL = 'https://task.example'; process.env.GOOGLE_CALENDAR_CLIENT_ID = 'test-id'; process.env.GOOGLE_CALENDAR_CLIENT_SECRET = 'test-secret'; process.env.GOOGLE_CALENDAR_TOKEN_KEY = Buffer.alloc(32, 7).toString('base64'); process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://db.example.test'; process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-key';
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key); insert into auth.users values('${owner}'),('${other}');
      create table public.taskspace_members(user_id uuid primary key);insert into public.taskspace_members values('${owner}');
      create table public.roles(id int primary key,name text);insert into public.roles values(1,'admin');create table public.user_roles(user_id uuid,role_id int);insert into public.user_roles values('${owner}',1);
      create table public.task_manager_tasks(id uuid primary key,owner_id uuid,title text,notes text default '',tags text[],start_date date,end_date date,start_time text default '12:00',end_time text default '13:00',all_day boolean default false,updated_at timestamptz default clock_timestamp());
      create function task_timestamp() returns trigger language plpgsql as $$begin new.updated_at=clock_timestamp();return new;end$$;create trigger task_timestamp before update on public.task_manager_tasks for each row execute function task_timestamp();
      insert into public.task_manager_tasks(id,owner_id,title,tags,start_date,end_date) values('${taskId}','${owner}','仕事',array['TS'],'2026-12-22','2026-12-22'),('${task2}','${owner}','個人',array['プライベート'],'2026-12-22','2026-12-22');
      create table public.taskspace_negotiations(id uuid primary key,title text,next_action text,due_date date);insert into public.taskspace_negotiations values('${caseId}','商談','回答確認','2026-12-25');`);
    const sql = await readFile('supabase/migrations/20261222090000_taskspace_google_calendar.sql', 'utf8'); await db.exec(sql); await db.exec(sql);
    for (const role of ['anon', 'authenticated']) {
      await db.exec(`set role ${role}`);
      await assert.rejects(() => db.query('select * from public.taskspace_google_connections'), /permission denied/);
      await assert.rejects(() => db.query(`select public.taskspace_google_access('${owner}')`), /permission denied/);
      await assert.rejects(() => db.query(`select public.taskspace_google_lease('${owner}','${taskId}')`), /permission denied/);
      await db.exec('reset role');
    }
    const googleEvents = new Map(), googleCalls = []; let version = 0, loseInsertResponse = false;
    const response = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
    global.fetch = async (raw, options = {}) => {
      const url = new URL(typeof raw === 'string' ? raw : raw.url || raw), method = options.method || 'GET', headers = new Headers(options.headers), body = options.body ? headers.get('Content-Type')?.includes('x-www-form-urlencoded') ? Object.fromEntries(new URLSearchParams(options.body)) : JSON.parse(options.body) : {};
      if (url.host === 'oauth2.googleapis.com' && url.pathname === '/token') { assert.equal(body.grant_type,'refresh_token'); assert.equal(body.refresh_token,'test-refresh'); return response({access_token:'refreshed-access',expires_in:3600}); }
      if (url.host === 'db.example.test') {
        try {
          const name = url.pathname.split('/').pop();
          if (url.pathname.includes('/rpc/')) {
            const keys = Object.keys(body); const values = keys.map(key => body[key]);
            const result = await db.query(`select public.${name}(${keys.map((key,i) => `${key} => $${i+1}`).join(',')}) v`, values);
            return response(result.rows[0].v);
          }
          assert.match(name, /^taskspace_google_(connections|links)$|^task_manager_tasks$|^taskspace_negotiations$/);
          const values = [], conditions = [];
          for (const [key, value] of url.searchParams) if (!['select','order','offset','limit','on_conflict'].includes(key)) { assert.match(key,/^[a-z_]+$/); assert.ok(value.startsWith('eq.')); values.push(value.slice(3)); conditions.push(`${key}=$${values.length}`); }
          let statement;
          const where = conditions.length ? ` where ${conditions.join(' and ')}` : '';
          if (method === 'GET') {
            const select = url.searchParams.get('select') || '*'; assert.match(select,/^[a-z_,*]+$/);
            const order = url.searchParams.get('order'); const ordering = order ? ` order by ${order.split(',').map(part => { const [field, direction] = part.split('.');assert.match(field,/^[a-z_]+$/);return `${field} ${direction === 'desc' ? 'desc' : 'asc'}`; }).join(',')}` : '';
            statement = `select ${select} from public.${name}${where}${ordering} limit ${Number(url.searchParams.get('limit') || 10000)} offset ${Number(url.searchParams.get('offset') || 0)}`;
          } else if (method === 'PATCH') {
            const fields = Object.keys(body); for (const field of fields) assert.match(field,/^[a-z_]+$/);
            const changes = fields.map(field => { values.push(['booking','recurrence','local_snapshot','remote_snapshot','tag_calendars'].includes(field) && body[field] !== null ? JSON.stringify(body[field]) : body[field]);return `${field}=$${values.length}`; });
            statement = `update public.${name} set ${changes.join(',')}${where} returning *`;
          } else if (method === 'POST') {
            const fields = Object.keys(body); values.length = 0; for(const field of fields){assert.match(field,/^[a-z_]+$/);values.push(['booking','recurrence','local_snapshot','remote_snapshot','tag_calendars'].includes(field) && body[field] !== null ? JSON.stringify(body[field]) : body[field]);}
            statement = `insert into public.${name}(${fields.join(',')}) values(${fields.map((_,i)=>'$'+(i+1)).join(',')}) returning *`;
          } else if (method === 'DELETE') statement = `delete from public.${name}${where} returning *`;
          else throw new Error(method);
          // PostgREST serializes SQL dates/timestamps directly instead of JS Date midnight conversions.
          const result = await db.query(`select to_jsonb(q) as row from (${statement.startsWith('select') ? statement : `select * from (${statement}) x`}) q`, values).catch(async error => {
            if (statement.startsWith('select')) throw error;
            return db.query(`with changed as (${statement}) select to_jsonb(changed) as row from changed`, values);
          });
          const rows = result.rows.map(row => row.row);
          return response(headers.get('Accept')?.includes('vnd.pgrst.object') ? rows[0] || null : rows);
        } catch(e) { return response({ message: e.message, code: e.code },400); }
      }
      if (url.host === 'www.googleapis.com') {
        if (url.pathname.endsWith('/users/me/calendarList')) return response({items:[{id:'work',summary:'仕事',accessRole:'owner'},{id:'private',summary:'個人',accessRole:'owner'},{id:'readonly',summary:'共有',accessRole:'reader'}]});
        const parts = url.pathname.split('/'), calendar = decodeURIComponent(parts[4]), id = decodeURIComponent(parts[6] || body.id || ''), key = `${calendar}/${id}`;
        googleCalls.push([method,calendar,id]);
        if (method === 'GET') return googleEvents.has(key) ? response(googleEvents.get(key)) : response({},404);
        if (method === 'POST') {
          if(googleEvents.has(key)) return response({},409);
          const event = {...body,etag:`v${++version}`,status:'confirmed'}; googleEvents.set(key,event);
          if(loseInsertResponse){loseInsertResponse=false;throw new Error('connection lost after insert');}
          return response(event);
        }
        if (!googleEvents.has(key)) return response({},404);
        if (headers.get('If-Match') !== googleEvents.get(key).etag) return response({},412);
        if (method === 'DELETE') { googleEvents.set(key,{...googleEvents.get(key),status:'cancelled',etag:`v${++version}`}); return new Response(null,{status:204}); }
        if (method === 'PATCH') { const event={...googleEvents.get(key),...body,etag:`v${++version}`};googleEvents.set(key,event);return response(event); }
      }
      throw new Error(`Unexpected network call: ${url.host}`);
    };
    const server = await import(pathToFileURL(path.resolve('lib/google-calendar-server.ts')).href);
    const credentials = server.seal({ access_token: 'test-access', refresh_token: 'test-refresh', expires_at: Date.now()+3600000 });
    assert.equal(server.unseal(credentials).refresh_token,'test-refresh');
    await db.query(`insert into public.taskspace_google_connections(user_id,google_sub,email,credentials,calendar_id,sync_mode,tags,tag_calendars) values($1,'google-owner','owner@example.test',$2,'work','tags',array['TS','プライベート'],$3::jsonb)`,[owner,credentials,JSON.stringify({'TS':'work','プライベート':'private'})]);
    const conn = await server.connection(owner), google = await server.googleClient(conn);
    await db.query('update public.taskspace_google_connections set credentials=$1 where user_id=$2',[server.seal({access_token:'expired',refresh_token:'test-refresh',expires_at:0}),owner]);
    await server.googleClient(await server.connection(owner));assert.equal(server.unseal((await server.connection(owner)).credentials).access_token,'refreshed-access');
    let link = await server.createLink(owner,'task',taskId,'work');
    const readLink = async id => (await server.linksFor(owner)).find(link => link.id===id);
    await server.syncLink(link,google);link=await readLink(link.id);assert.ok(link.local_snapshot);assert.equal(googleEvents.get(`work/${link.event_id}`).summary,'仕事');
    const countInserts=()=>googleCalls.filter(call=>call[0]==='POST').length;const inserts=countInserts();await server.syncLink(link,google);assert.equal(countInserts(),inserts);
    await db.exec(`update public.task_manager_tasks set start_time='14:00',end_time='15:00' where id='${taskId}'`);await server.syncLink(link,google);link=await readLink(link.id);assert.match(googleEvents.get(`work/${link.event_id}`).start.dateTime,/14:00/);
    const moveRemote = (link,start,end) => { const key=`${link.calendar_id}/${link.event_id}`;googleEvents.set(key,{...googleEvents.get(key),start:{dateTime:`2026-12-23T${start}:00+09:00`},end:{dateTime:`2026-12-23T${end}:00+09:00`},etag:`v${++version}`}); };
    moveRemote(link,'16:00','17:00');await server.syncLink(link,google);link=await readLink(link.id);const taskRow=(await db.query(`select to_jsonb(t) v from public.task_manager_tasks t where id=$1`,[taskId])).rows[0].v;assert.equal(taskRow.start_time,'16:00');assert.equal(taskRow.start_date,'2026-12-23');
    await db.exec(`update public.task_manager_tasks set start_time='10:00',end_time='11:00' where id='${taskId}'`);moveRemote(link,'18:00','19:00');await server.syncLink(link,google);link=await readLink(link.id);assert.equal(link.conflict,true);assert.match(googleEvents.get(`work/${link.event_id}`).start.dateTime,/18:00/);
    await server.syncLink(link,google,'google');link=await readLink(link.id);assert.equal(link.conflict,false);assert.equal((await db.query(`select start_time from public.task_manager_tasks where id=$1`,[taskId])).rows[0].start_time,'18:00');
    const key=`work/${link.event_id}`;googleEvents.set(key,{...googleEvents.get(key),status:'cancelled'});await server.syncLink(link,google);link=await readLink(link.id);assert.equal(link.conflict,true);await assert.rejects(()=>server.syncLink(link,google,'google'),/削除/);await server.syncLink(link,google,'local');link=await readLink(link.id);assert.notEqual(key,`work/${link.event_id}`);
    await db.exec(`update public.task_manager_tasks set all_day=true where id='${taskId}'`);await server.syncLink(link,google);link=await readLink(link.id);assert.equal(link.remote_snapshot,null);assert.equal((await db.query(`select count(*)::int n from public.task_manager_tasks`)).rows[0].n,2);
    await db.exec(`update public.task_manager_tasks set all_day=false where id='${taskId}'`);await server.syncLink(link,google);link=await readLink(link.id);assert.ok(link.remote_snapshot);
    const retry = await server.createLink(owner,'task',task2,'private');loseInsertResponse=true;await assert.rejects(()=>server.syncLink(retry,google),/lost/);const once=countInserts();await server.syncLink(await readLink(retry.id),google);assert.equal(countInserts(),once);assert.ok(googleEvents.has(`private/${retry.event_id}`));
    const privateLink=await readLink(retry.id);await server.syncLink({...privateLink,user_id:other},google).then(()=>assert.fail('other user synchronized owner task'),e=>assert.match(e.message,/所有者/));
    const booking=await server.createLink(owner,'negotiation',caseId,'work',{booking:{date:'2026-12-23',start:'10:00',end:'11:00'},recurrence:['RRULE:FREQ=WEEKLY;INTERVAL=1;COUNT=4']});await server.syncLink(booking,google);assert.deepEqual(googleEvents.get(`work/${booking.event_id}`).recurrence,['RRULE:FREQ=WEEKLY;INTERVAL=1;COUNT=4']);
    moveRemote(booking,'09:00','10:00');await server.syncLink(await readLink(booking.id),google);assert.equal((await readLink(booking.id)).booking.start,'09:00');assert.equal((await db.query(`select due_date::text from public.taskspace_negotiations where id=$1`,[caseId])).rows[0].due_date,'2026-12-25');
    const lease='550e8400-e29b-41d4-a716-446655440030';assert.equal((await db.query('select public.taskspace_google_lease($1,$2) v',[owner,lease])).rows[0].v,true);assert.equal((await db.query('select public.taskspace_google_lease($1,$2) v',[owner,taskId])).rows[0].v,false);assert.equal((await db.query('select public.taskspace_google_lease($1,$2,true) v',[owner,taskId])).rows[0].v,false);await db.query('select public.taskspace_google_lease($1,$2,true)',[owner,lease]);
    globalThis.__calendarUserDB={auth:{getUser:async()=>({data:{user:{id:owner}}})},rpc:async name=>({data:name==='is_global_admin'?false:true,error:null})};
    await assert.rejects(()=>server.calendarUser(new Request('https://task.example/api',{method:'POST',headers:{origin:'https://evil.example'}})),/同じサイト/);
    assert.equal((await server.calendarUser(new Request('https://task.example/api',{method:'POST',headers:{origin:'https://task.example'}}))).id,owner);
    globalThis.__calendarUserDB.rpc=async()=>({data:false,error:null});await assert.rejects(()=>server.calendarUser(),/利用登録/);
    const autoId='550e8400-e29b-41d4-a716-446655440040';
    await db.exec(`insert into public.task_manager_tasks(id,owner_id,title,tags,start_date,end_date) values('${autoId}','${owner}','個人自動',array['プライベート'],'2026-12-22','2026-12-22')`);
    await server.syncUser(owner);const automatic=(await server.linksFor(owner)).find(link=>link.task_id===autoId);assert.equal(automatic.calendar_id,'private');assert.ok(automatic.remote_snapshot);
    globalThis.__calendarUserDB.rpc=async name=>({data:name==='is_global_admin'?false:true,error:null});
    const routes=await import(pathToFileURL(path.resolve('app/api/taskspace/google/route.ts')).href);
    const post=async body=>routes.POST(new Request('https://task.example/api/taskspace/google',{method:'POST',headers:{origin:'https://task.example','Content-Type':'application/json'},body:JSON.stringify(body)}));
    const settingBody={action:'settings',calendar_id:'work',display_calendar_ids:['work','private','readonly'],sync_mode:'tags',tags:['TS','プライベート'],tag_calendars:{TS:'work','プライベート':'private'}};
    assert.equal((await post(settingBody)).status,200);assert.deepEqual((await server.connection(owner)).tag_calendars,{TS:'work','プライベート':'private'});
    assert.equal((await post({...settingBody,calendar_id:'readonly'})).status,400);
    const clientState=await (await routes.GET()).json();assert.equal(clientState.connected,true);assert.equal(JSON.stringify(clientState).includes('refreshed-access'),false);assert.equal('credentials' in clientState,false);assert.equal('google_sub' in clientState,false);
    const oldEvent=(await readLink(link.id)).event_id;
    assert.equal((await post({action:'link',kind:'task',source_id:taskId,calendar_id:'private',frequency:'none',interval:1,count:0})).status,200);
    const movedLink=await readLink(link.id);assert.equal(movedLink.calendar_id,'private');assert.equal(googleEvents.get(`work/${oldEvent}`).status,'cancelled');assert.ok(googleEvents.has(`private/${movedLink.event_id}`));
    assert.equal((await post({action:'link',kind:'negotiation',source_id:caseId,calendar_id:'work',frequency:'none'})).status,403);
    assert.equal((await post({action:'stop',kind:'task',source_id:taskId})).status,200);const stopped=await readLink(link.id);assert.equal(stopped.enabled,false);assert.equal(stopped.excluded,true);await server.syncUser(owner);assert.equal((await readLink(link.id)).enabled,false);
  } finally { global.fetch=oldFetch;delete globalThis.__calendarUserDB;await db.close(); }
});
