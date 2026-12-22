import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
registerHooks({ resolve(specifier, context, next) { if (specifier === './task-manager' && context.parentURL?.endsWith('/lib/taskspace-kanban.ts')) return next('./task-manager.ts', context); return next(specifier, context); } });
const { validateKanban, kanbanLayout, kanbanTagMove, kanbanNewTask, kanbanKey } = await import('../lib/taskspace-kanban.ts');
const config = { name:'仕事',group_by:'tags',columns:['月次','週次','日次'],filter_tags:['TS'],show_unclassified:true,include_children:false,hide_empty:false };
const board = { ...config,id:'board',card_order:{},workspace_id:'owner' };
const task=(id,tags,extra={})=>({id,tags,parent_id:null,project:'',status:'todo',priority:'medium',sort_order:0,created_at:id,...extra});
test('tag boards select their column tags independently from the task filter',()=>{
 const rows=[task('a',['TS','月次']),task('b',['TS','月次','週次']),task('c',['個人','月次']),task('d',['TS']),task('e',['TS','日次'],{parent_id:'a'})];
 const columns=kanbanLayout(rows,board);assert.deepEqual(columns.map(c=>c.cards.map(t=>t.id)),[['a','b'],['b'],[],['d']]);
 assert.equal(kanbanLayout(rows,{...board,include_children:true})[2].cards[0].id,'e');
 assert.equal(kanbanLayout(rows,{...board,hide_empty:true}).length,3);
});
test('tag movement preserves unrelated and other column tags and unclassified removes only board tags',()=>{
 assert.deepEqual(kanbanTagMove(['TS','月次','確認'],board.columns,'月次','週次'),['TS','確認','週次']);
 assert.deepEqual(kanbanTagMove(['TS','月次','日次'],board.columns,'月次','週次'),['TS','日次','週次']);
 assert.deepEqual(kanbanTagMove(['TS','月次','週次','確認'],board.columns,'月次',null),['TS','確認']);
 assert.deepEqual(kanbanTagMove(['TS','月次','週次'],board.columns,'月次','週次'),['TS','週次']);
});
test('status/project boards and saved card orders work without changing task hierarchy',()=>{
 const rows=[task('a',['TS']),task('b',['TS']),task('c',['TS'],{status:'doing'})];
 const columns=kanbanLayout(rows,{...board,group_by:'status',columns:['todo','doing'],card_order:{[kanbanKey('todo')]:['b','a']}});assert.deepEqual(columns[0].cards.map(t=>t.id),['b','a']);
 const projects=kanbanLayout([task('p',['TS'],{project:'イベントA'}),task('q',['TS'])],{...board,group_by:'project',columns:['イベントA']});assert.deepEqual(projects.map(c=>c.cards.map(t=>t.id)),[['p'],['q']]);
});
test('new cards inherit the selected column and filter without making an impossible unclassified card',()=>{
 assert.deepEqual(kanbanNewTask(config,'月次'),{tags:['TS','月次']});
 assert.equal(kanbanNewTask({...config,filter_tags:['月次']},null),null);
 assert.deepEqual(kanbanNewTask({...config,group_by:'status'},'doing'),{tags:['TS'],status:'doing'});
});
test('board validation rejects invalid property names, duplicates and oversized selections',()=>{
 assert.equal(validateKanban({...config,name:'  仕事  '}).name,'仕事');
 for(const invalid of [{group_by:'__proto__'},{columns:[]},{columns:['月次','月次']},{columns:['x'.repeat(31)]},{group_by:'status',columns:['架空']}])assert.throws(()=>validateKanban({...config,...invalid}));
});
