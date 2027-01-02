import test from "node:test";
import assert from "node:assert/strict";
import {parseRakuten,reconcileRakuten} from "./rakuten.ts";
import {skipByDefault} from "./pdfFixed.ts";
const bank="取引日,入出金(円),残高(円),入出金先内容\n20270101,-1200,5000,ﾃﾞﾋﾞｯﾄ";
const debit='ご利用日,ご利用金額（円）,ご利用店名\n2027/1/1,"1,200",お店';
const read=s=>parseRakuten(s).entries;
test("one payment counted once",()=>{
 const rows=reconcileRakuten([...read(debit),...read(bank)]);
 assert.deepEqual(rows.filter(t=>!skipByDefault(t)).map(t=>t.name),["お店"]);
});
test("unrelated bank withdrawal and opposite direction remain separate",()=>{
 for(const b of [bank.replace("ﾃﾞﾋﾞｯﾄ","ATM"),bank.replace("-1200","1200")])
 assert.equal(reconcileRakuten([...read(b),...read(debit)]).filter(t=>!skipByDefault(t)).length,2);
});
test("ambiguous pairs keep bank side, invalid dates rejected and refunds counted as income",()=>{
 const rows=reconcileRakuten([...read(bank),...read(debit),...read(debit)]);
 assert.deepEqual(rows.filter(t=>!skipByDefault(t)).map(t=>t.name),["ﾃﾞﾋﾞｯﾄ"]);
 assert.equal(parseRakuten(bank.replace("20270101","20270230")).errors.length,1);
 assert.equal(read(debit.replace("1,200","-1,200"))[0].kind,"収入");
});
