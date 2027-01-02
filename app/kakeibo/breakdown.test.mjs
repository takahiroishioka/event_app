import {test} from "node:test";
import assert from "node:assert/strict";
import {summarize} from "./dashboard/summary.ts";
test("勘定区分の用途別内訳は対象月・範囲の支出だけで構成する",()=>{
  const items=["消費","浪費","投資",""].map((purpose,i)=>({purpose,entry_date:"2027-01-01",scope:"家計",kind:"支出",category:"食費",amount:100*(i+1)}));
  const row=items[0];
  const result=summarize([...items,row,{...row,kind:"収入"},{...row,scope:"経費"},{...row,entry_date:"2027-02-01"},{...row,category:"交通費"}],"2027-01","家計");
  assert.deepEqual(result.byCategory.get("食費"),{消費:200,浪費:200,投資:300,未分類:400});
  for(const [key,value] of result.categories)assert.equal(Object.values(result.byCategory.get(key)).reduce((a,b)=>a+b,0),value);
});
