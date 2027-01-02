import test from "node:test";
import assert from "node:assert/strict";
import {sameDayAmounts} from "./sameDayAmounts.ts";

const row={entry_date:"2026-12-01",amount:500,name:"店",kind:"支出",note:"A"};
const key=t=>t.note;
test("compare only to saved entries and keep both candidates visible",()=>{
  const incoming=[row,{...row,note:"B"}];
  assert.equal(sameDayAmounts(incoming,[],key).size,0);
  const saved={...row,name:"別名",kind:"収入",note:"C"};
  const matches=sameDayAmounts(incoming,[saved,{...saved,amount:501},{...saved,entry_date:"2026-12-02"}],key);
  assert.equal(matches.size,2);
  assert.deepEqual(matches.get(0),{exact:false,rows:[saved]});
});
test("distinguish existing transaction identifiers from amount matches",()=>{
  const matches=sameDayAmounts([row,{...row,note:"B"}],[row],key);
  assert.equal(matches.get(0).exact,true);
  assert.equal(matches.get(1).exact,false);
});
