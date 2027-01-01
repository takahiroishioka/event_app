import {test} from "node:test";
import assert from "node:assert/strict";
import {exampleMonth,previewSeed} from "../app/kakeibo/exampleMonth.ts";
import {summarize} from "../app/kakeibo/dashboard/summary.ts";

test("only absence of preview restores actual data",()=>{
  assert.equal(previewSeed(undefined),"");
  for (const bad of ["", "invalid", ["a","b"]]) assert.equal(previewSeed(bad),"00000000");
  assert.equal(previewSeed("abc12345"),"abc12345");
});
test("preview remains stable across views and changes on shuffle",()=>{
  const month="2028-02";
  assert.deepEqual(exampleMonth(month,"1234abcd"),exampleMonth(month,"1234abcd"));
  assert.notDeepEqual(exampleMonth(month,"1234abcd"),exampleMonth(month,"11223344"));
});
test("daily entries agree with dashboard for every month and scope",()=>{
  const months=Array.from({length:12},(_,i)=>"2028-"+String(i+1).padStart(2,"0"));
  const year=months.flatMap(m=>exampleMonth(m,"a1b2c3d4"));
  for(const month of months)for(const scope of ["すべて","家計","経費"]){
    const list=exampleMonth(month,"a1b2c3d4").filter(e=>scope==="すべて"||e.scope===scope);
    assert.ok(list.every(e=>new Date(e.entry_date).toISOString().startsWith(e.entry_date)));
    const sum=rows=>rows.reduce((n,e)=>n+e.amount,0);
    const result=summarize(year,month,scope);
    assert.equal(result.current.count,list.length);
    assert.equal(result.current.income,sum(list.filter(e=>e.kind==="収入")));
    assert.equal(result.current.expense,sum(list.filter(e=>e.kind==="支出")));
    assert.equal(result.variable,sum(list.filter(e=>e.kind==="支出"&&!e.fixed_id)));
  }
});
