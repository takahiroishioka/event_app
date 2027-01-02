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
test("extra debit entries remain selected, invalid dates rejected and refunds counted as income",()=>{
 const rows=reconcileRakuten([...read(bank),...read(debit),...read(debit)]);
 assert.deepEqual(rows.filter(t=>!skipByDefault(t)).map(t=>t.name),["お店","お店"]);
 assert.equal(parseRakuten(bank.replace("20270101","20270230")).errors.length,1);
 assert.equal(read(debit.replace("1,200","-1,200"))[0].kind,"収入");
});

test("equal amounts pair one-to-one and preserve extra bank withdrawals",()=>{
 for(const count of [2,3]){
   const rows=reconcileRakuten([...Array.from({length:count},()=>read(bank)[0]),...read(debit),...read(debit.replace("お店","別店"))]);
   assert.deepEqual(rows.filter(t=>!skipByDefault(t)).map(t=>t.name),count===2?["お店","別店"]:["ﾃﾞﾋﾞｯﾄ","お店","別店"]);
   assert.equal(rows.filter(t=>t.note.includes("口座と一致")).length,2);
 }
});
test("pending debit does not suppress a bank withdrawal",()=>{
 const pending=read(debit)[0];
 pending.note+=" 未確定";
 assert.deepEqual(reconcileRakuten([...read(bank),pending]).filter(t=>!skipByDefault(t)).map(t=>t.name),["ﾃﾞﾋﾞｯﾄ"]);
});
