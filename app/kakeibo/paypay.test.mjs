import test from "node:test";
import assert from "node:assert/strict";
import {parsePayPay,payKey} from "./paypay.ts";
import {prepareFixed} from "./pdfFixed.ts";

const header="取引日,出金金額（円）,入金金額（円）,取引内容,取引先,取引番号";
const tx='2026/12/01 17:00,"1,030",-,支払い,"Shop, East",00123456789012345678';
test("PayPay keeps original IDs and separates rewards from payments",()=>{
  const result=parsePayPay([header,tx,
    "2026/12/01 17:00,-,5,ポイント、残高の獲得,店,00123456789012345678",
    "2026/12/01 17:01:02,-,500,チャージ,-,00000000000000000001"].join("\r\n"));
  assert.deepEqual(result.errors,[]);
  const [payment,reward]=result.entries;
  assert.equal(payment.amount,1030);
  assert.equal(payment.name,"Shop, East");
  assert.equal(payment.entry_date,"2026-12-01");
  assert.match(payKey(payment),/00123456789012345678/);
  assert.notEqual(payKey(payment),payKey(reward));
  assert.equal(payKey(payment),payKey({...payment,note:payment.note+" ／ メモ"}));
  assert.deepEqual([...prepareFixed(result.entries,[]).omit],[1,2]);
});
test("reject invalid dates, amounts and leave ledger CSV to existing parser",()=>{
  assert.equal(parsePayPay("年月日,名称,勘定区分"),null);
  assert.equal(parsePayPay([header,tx.replace("12/01","02/30"),tx.replace("1,030","invalid")].join("\n")).errors.length,2);
});

test("select outgoing and incoming PayPay transfers by default",()=>{
  const {entries}=parsePayPay([header,
    "2026/12/01 09:00,100,-,送った金額,相手,001",
    "2026/12/01 10:00,-,200,受け取った金額,相手,002"].join("\n"));
  assert.deepEqual(entries.map(t=>t.kind),["支出","収入"]);
  assert.equal(prepareFixed(entries,[]).omit.size,0);
});
