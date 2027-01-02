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
 assert.equal(day.paypay_bank.reported,400);assert.equal(day.paypay_bank.balance,400);assert.equal(day.total,10400);
 assert.throws(()=>parseRows(csv,1,detect([]),"mizuho","2028-02",false));
});
test("zero, missing and invalid opening balances are distinct",()=>{
 assert.equal(parseBalance("０"),0);assert.equal(parseBalance(""),null);
 assert.equal(parseBalance("−1,200"),-1200);assert.equal(parseBalance("1,2"),undefined);
});

test("Rakuten sources survive either upload order and exclusions survive reload",()=>{
 const bank=parseRows(rows,1,detect(rows[0]),"rakuten","2028-02",false).entries;
 const debit=[{...bank[0],name:"店舗",reported:null}];
 for(const first of [true,false]){
   const result=combineStatements(combineStatements([],first?debit:bank,first),first?bank:debit,!first);
   assert.equal(result.length,3);
   assert.equal(overlaps(result).size,1);
   result.find(r=>r.source==="bank").excluded=true;
   const saved=combineStatements(JSON.parse(JSON.stringify(result)),debit,true);
   const day=dailyBalances("2028-02",opening,saved)[0].rakuten;
   assert.equal(day.balance,6500);
   assert.equal(day.reported,6500);
   assert.equal(saved.length,3);
 }
});
import {combineStatements,overlaps} from "./balances/calculate.ts";

test("Sony JPY account export and debit PDF coexist",()=>{
 const input=[["取引日","摘要","参考情報","通貨","預入額","引出額","差引残高"],
 ["2028年2月1日","振込","備考","JPY","500.000000","","500.000000"],
 ["2028年2月2日","デビット","","JPY","","100.000000","400.000000"]];
 const {entries}=parseRows(input,1,detect(input[0]),"sony","2028-02",false);
 assert.equal(entries[0].name,"振込 ／ 備考");
 const pdf={...entries[1],source:"pdf",reported:null,excluded:true};
 const both=combineStatements([pdf],entries,false);
 assert.equal(overlaps(both).size,1);
 const day=dailyBalances("2028-02",opening,both)[1].sony;
 assert.equal(day.balance,400);
 assert.equal(day.reported,400);
 input[1][3]="USD";
 assert.throws(()=>parseRows(input,1,detect(input[0]),"sony","2028-02",false));
});

test("bank balance overrides opening and never subtracts debit amounts again",()=>{
 const row={entry_date:"2028-02-02",bank:"rakuten",kind:"支出",amount:300,name:"A",reported:123};
 const days=dailyBalances("2028-02",opening,[row,{...row,source:"debit",reported:null}]);
 assert.equal(days[0].rakuten.balance,10000);
 assert.equal(days[1].rakuten.balance,123);
 assert.equal(days[2].total,1123);
});
