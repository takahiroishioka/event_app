import {test} from "node:test";
import assert from "node:assert/strict";
import {accounts,dailyBalances,parseBalance,uses} from "./balances/calculate.ts";
import {detect,parseRows} from "./balances/statement.ts";
const opening={rakuten:10000,sony:0,mizuho:0,paypay_bank:1000};
const rows=[["取引日","入出金(円)","残高(円)","入出金先内容"],["20280201","-3,500","6500","振替"],["20280229","-100","6400","ATM"],["20280301","-10","6390","月外"]];
test("four banks without PayPay wallet or cash",()=>{
 assert.deepEqual(accounts,["rakuten","sony","paypay_bank","mizuho"]);
 assert.deepEqual(accounts.map(a=>uses[a]),["家族共用","事業","個人","証券用"]);
});
test("full statement including transfers, opening and month boundary",()=>{
 const {entries,outside}=parseRows(rows,1,detect(rows[0]),"rakuten","2028-02",false);
 assert.equal(outside,1);
 const days=dailyBalances("2028-02",opening,[...entries,{...entries[0],bank:"sony",kind:"収入",reported:3500}]);
 assert.equal(days.length,29);assert.equal(days[0].total,11000);assert.equal(days[28].total,10900);
 assert.equal(days[28].rakuten.reported,6400);
 assert.equal(days[28].rakuten.balance,6400);
});
test("separate columns, same-day order and missing opening",()=>{
 const csv=[["日付","出金額","入金額","残高","摘要"],["2028/2/1","100","","400","A"],["2028/2/1","","500","500","B"]];
 const {entries}=parseRows(csv,1,detect(csv[0]),"paypay_bank","2028-02",true);
 const day=dailyBalances("2028-02",{...opening,paypay_bank:null},entries)[0];
 assert.equal(day.paypay_bank.reported,400);assert.equal(day.paypay_bank.balance,null);assert.equal(day.total,10000);
 assert.throws(()=>parseRows(csv,1,detect([]),"mizuho","2028-02",false));
});
test("zero, missing and invalid opening balances are distinct",()=>{
 assert.equal(parseBalance("０"),0);assert.equal(parseBalance(""),null);
 assert.equal(parseBalance("−1,200"),-1200);assert.equal(parseBalance("1,2"),undefined);
});
