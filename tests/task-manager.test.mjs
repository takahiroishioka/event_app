import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, validDate, validateTask, moveTaskDates, timelineSpan, buildTaskTree, descendantIds, normalizeTaskTags, shiftCalendarMonths, monthlyCopySources, moveTaskTimes, dailyTaskLayout, taskWeekStart, multiDayTaskLayout } from '../lib/task-manager.ts';

const input = { parent_id: null, title: '  原稿を仕上げる  ', project: '', tags: [], status: 'todo', priority: 'medium', start_date: null, end_date: null, start_time:'12:00',end_time:'13:00',notes: '' };
const task = (id, parent_id = null, patch = {}) => ({ ...input, id, parent_id, owner_id: 'owner', created_at: `2026-12-${id.padStart(2,'0')}T00:00:00Z`, updated_at: '2026-12-15T00:00:00Z', ...patch });

test('date arithmetic is calendar-based across month/year/leap-day boundaries', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(validDate('2026-02-29'), false);
  assert.equal(validDate('2101-01-01'), false);
});
test('validation accepts unscheduled tasks and requires a complete, ordered date pair', () => {
  assert.equal(validateTask(input).title, '原稿を仕上げる');
  for (const patch of [{title:' '}, {start_date:'2026-12-15'}, {start_date:'2026-12-16',end_date:'2026-12-15'}, {start_date:'2026-02-30',end_date:'2026-03-01'}]) assert.throws(() => validateTask({...input,...patch}));
});
test('moving preserves duration and resizing cannot invert a task period', () => {
  const dates = {start_date:'2026-12-15',end_date:'2026-12-17'};
  assert.deepEqual(moveTaskDates(dates, 3, 'move'), {start_date:'2026-12-18',end_date:'2026-12-20'});
  assert.deepEqual(moveTaskDates(dates, 20, 'start'), {start_date:'2026-12-17',end_date:'2026-12-17'});
  assert.deepEqual(moveTaskDates(dates, -20, 'end'), {start_date:'2026-12-15',end_date:'2026-12-15'});
});
test('timeline uses inclusive ends, clips crossing bars and retains last-day tasks', () => {
  assert.deepEqual(timelineSpan({start_date:'2026-12-15',end_date:'2026-12-15'}, '2026-12-15', 7), {left:0,width:1,clippedStart:false,clippedEnd:false});
  assert.deepEqual(timelineSpan({start_date:'2026-12-10',end_date:'2026-12-30'}, '2026-12-15', 7), {left:0,width:7,clippedStart:true,clippedEnd:true});
  assert.equal(timelineSpan({start_date:'2026-12-14',end_date:'2026-12-14'}, '2026-12-15', 7), null);
  assert.equal(timelineSpan({start_date:'2026-12-21',end_date:'2026-12-21'}, '2026-12-15', 7).left, 6);
});
test('filtering a grandchild retains its ancestors as context', () => {
  const tasks = [task('1'),task('2','1'),task('3','2'),task('4')];
  const tree = buildTaskTree(tasks,new Set(['3']),new Set());
  assert.deepEqual(tree.map(r=>[r.task.id,r.depth,r.context]), [['1',0,true],['2',1,true],['3',2,false]]);
});
test('collapse hides a full subtree, and descendant checks prevent reparent cycles', () => {
  const tasks = [task('1'),task('2','1'),task('3','2'),task('4')];
  assert.deepEqual(buildTaskTree(tasks,new Set(tasks.map(t=>t.id)),new Set(['1'])).map(r=>r.task.id), ['1','4']);
  assert.deepEqual([...descendantIds(tasks,'1')].sort(), ['1','2','3']);
});
test('tags support custom names, normalize duplicates and reject invalid input', () => {
  assert.deepEqual(normalizeTaskTags(['月次', ' 仕事 ', '週次', '仕事', 'ＡＢＣ', 'ABC', '']), ['月次', '仕事', '週次', 'ABC']);
  assert.deepEqual(validateTask({...input, tags:['日次','経理']}).tags, ['日次','経理']);
  assert.throws(()=>normalizeTaskTags(['あ'.repeat(31)]));
  assert.throws(()=>normalizeTaskTags(['仕事\n経理']));
  assert.throws(()=>normalizeTaskTags(Array.from({length:13},(_,i)=>String(i))));
  assert.throws(()=>normalizeTaskTags([null]));
});
test('month shifts clamp short months and handle leap years/year boundaries', () => {
  assert.equal(shiftCalendarMonths('2027-01-31',1),'2027-02-28');
  assert.equal(shiftCalendarMonths('2028-01-31',1),'2028-02-29');
  assert.equal(shiftCalendarMonths('2026-12-15',1),'2027-01-15');
  assert.equal(shiftCalendarMonths('2027-03-31',-1),'2027-02-28');
  assert.throws(()=>shiftCalendarMonths('2100-12-31',1));
});
test('monthly copy includes descendants once and excludes unrelated or unscheduled monthly roots', () => {
  const tasks=[task('1',null,{tags:['月次'],start_date:'2026-12-15',end_date:'2026-12-20'}),task('2','1',{tags:['月次'],start_date:'2026-12-18',end_date:'2026-12-19'}),task('3','2'),task('4',null,{tags:['月次']}),task('5',null,{tags:['月次'],start_date:'2027-01-01',end_date:'2027-01-03'}),task('6')];
  assert.deepEqual(monthlyCopySources(tasks,'2026-12').map(t=>t.id),['1','2','3']);
  assert.deepEqual(monthlyCopySources(tasks,'2026-99'),[]);
});
test('time validation normalizes database seconds and rejects overnight/reversed/invalid times',()=>{
  assert.equal(validateTask({...input,start_time:'12:00:00'}).start_time,'12:00');
  for(const patch of [{start_time:'14:00',end_time:'13:00'},{start_time:'12:00',end_time:'12:00'},{start_time:'24:00'},{end_time:'13:99'}])assert.throws(()=>validateTask({...input,...patch}));
  assert.deepEqual(moveTaskTimes(input,30,'move'),{start_time:'12:30',end_time:'13:30'});
  assert.deepEqual(moveTaskTimes(input,1000,'move'),{start_time:'22:59',end_time:'23:59'});
  assert.deepEqual(moveTaskTimes(input,-1000,'move'),{start_time:'00:00',end_time:'01:00'});
});
test('vertical layout separates overlapping appointments and uses the entire date range',()=>{
  const date='2026-12-15';const period={start_date:'2026-12-14',end_date:'2026-12-16'};
  const rows=[task('1',null,period),task('2',null,{...period,start_time:'12:30',end_time:'14:00'}),task('3',null,{...period,start_time:'14:00',end_time:'15:00'}),task('4')];
  const layout=dailyTaskLayout(rows,date);
  assert.equal(layout.length,3);assert.equal(layout[0].columns,2);assert.equal(layout[1].columns,2);
  assert.notEqual(layout[0].column,layout[1].column);assert.equal(layout[2].columns,1);
  assert.equal(dailyTaskLayout(rows,'2026-12-17').length,0);
});
test('manual order moves a parent with its subtree and sorts each sibling group independently',()=>{
  const rows=[task('1',null,{sort_order:2048}),task('2','1',{sort_order:2048}),task('3','1',{sort_order:1024}),task('4',null,{sort_order:1024})];
  assert.deepEqual(buildTaskTree(rows,new Set(rows.map(t=>t.id)),new Set()).map(row=>row.task.id),['4','1','3','2']);
});
test('weekly vertical uses Monday starts across month/year and Sunday boundaries',()=>{
  assert.equal(taskWeekStart('2026-12-15'),'2026-12-14');
  assert.equal(taskWeekStart('2026-12-20'),'2026-12-14');
  assert.equal(taskWeekStart('2027-01-01'),'2026-12-28');
  assert.equal(taskWeekStart('2026-12-14'),'2026-12-14');
});

test('multi-day bands clip week boundaries, include end dates and reuse non-overlapping lanes', () => {
 const rows=[task('1',null,{start_date:'2026-12-10',end_date:'2026-12-16'}),task('2',null,{start_date:'2026-12-16',end_date:'2026-12-18'}),task('3',null,{start_date:'2026-12-17',end_date:'2026-12-24'}),task('4',null,{start_date:'2026-12-15',end_date:'2026-12-15'}),task('5')];
 const bands=multiDayTaskLayout(rows,'2026-12-14',7);
 assert.deepEqual(bands.map(({offset,span,lane})=>({offset,span,lane})),[{offset:0,span:3,lane:0},{offset:2,span:3,lane:1},{offset:3,span:4,lane:0}]);
 assert.equal(multiDayTaskLayout(rows,'2026-12-16',1).length,2);
 assert.equal(multiDayTaskLayout(rows,'2027-01-01',7).length,0);
});

test('untimed tasks are excluded from vertical layouts and retain stored times',()=>{
 const dated=task('1',null,{start_date:'2026-12-15',end_date:'2026-12-15',all_day:true,start_time:'09:30',end_time:'10:45'});
 const validated=validateTask(dated);assert.equal(validated.all_day,true);assert.equal(validated.start_time,'09:30');
 assert.equal(multiDayTaskLayout([dated],'2026-12-14',7).length,0);
 assert.equal(dailyTaskLayout([dated],'2026-12-15').length,0);
 assert.equal(multiDayTaskLayout([{...dated,end_date:'2026-12-17'}],'2026-12-14',7).length,0);
 assert.equal(multiDayTaskLayout([{...dated,all_day:false}],'2026-12-14',7).length,0);
 assert.throws(()=>validateTask({...dated,all_day:'true'}));
});
