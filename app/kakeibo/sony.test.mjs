import test from "node:test";
import assert from "node:assert/strict";
import {parsePage,sonyKey} from "./sony.ts";
import {asFixed,prepareFixed} from "./pdfFixed.ts";

const cells=["ソニー銀行","お取引日","ご利用金額","確定日"].map(text=>({text,x:20,y:755}));
const row=(y,approval,amount="1,234.00",status="27/01/02")=>[
  {x:29,y,text:"27/01/01"},{x:69,y,text:"ＡＢＣ"},{x:259,y,text:"JPY"},
  {x:325,y,text:amount},{x:529,y,text:status},{x:69,y:y-9,text:"承認番号："+approval},
  {x:335,y:y-9,text:"9.99"}
];
const cost={id:"a",scope:"経費",name:"abc",category:"通信費",purpose:"投資"};
test("different approvals stay distinct, one slot per month and pending excluded",()=>{
  const entries=parsePage([...cells,...row(600,"123456"),...row(580,"654321"),...row(560,"123789","100.00","未")],1);
  assert.equal(entries[0].amount,1234);
  assert.notEqual(sonyKey(entries[0]),sonyKey(entries[1]));
  const result=prepareFixed(entries,[]);
  assert.deepEqual([...result.omit],[2]);
  const saved=asFixed(entries[0],cost);
  assert.equal(saved.fixed_month,"2027-01-01");
  assert.equal(saved.scope,"経費");
  assert.equal(sonyKey(saved),sonyKey(entries[0]));
  assert.equal(prepareFixed(entries,[saved]).occupied.get('2027-01:a'),1234);
  assert.deepEqual(result.ids,["","",""]);
});
test("refund excluded from fixed expenses, malformed page fails closed",()=>{
  const entries=parsePage([...cells,...row(640,"111222","-320.00")],1);
  assert.equal(entries[0].kind,"収入");
  assert.equal(entries[0].amount,320);
  assert.equal(prepareFixed(entries,[]).ids[0],"");
  assert.throws(()=>parsePage([...cells,...row(640,"123456","?")],1));
});
