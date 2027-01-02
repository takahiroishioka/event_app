import {test} from "node:test";
import assert from "node:assert/strict";
import {accountOf,dailyBalances,parseBalance} from "./balances/calculate.ts";
const initial={rakuten:10000,sony:null,mizuho:0,paypay:1000,cash:500};
const row={entry_date:"2028-02-01",kind:"支出",amount:3500,note:"楽天銀行 デビット 口座と一致"};
test("opening precedes first transaction, with daily carry and leap day",()=>{
 const days=dailyBalances("2028-02",initial,[row,{...row,kind:"収入",amount:1000,cash_account:"mizuho"},{...row,entry_date:"2028-02-29",cash_account:"cash",amount:100}]);
 assert.equal(days.length,29);
 assert.equal(days[0].rakuten.balance,6500);
 assert.equal(days[0].mizuho.balance,1000);
 assert.equal(days[27].total,9000);
 assert.equal(days[28].total,8900);
 assert.equal(initial.rakuten,10000);
});
test("exclude missing opening, unassigned and excluded rows, respect override",()=>{
 const [day]=dailyBalances("2028-02",initial,[{...row,cash_account:"sony"},{...row,cash_account:"excluded"},{...row,note:""}]);
 assert.equal(day.sony.balance,null);
 assert.equal(day.sony.expense,3500);
 assert.equal(day.total,11500);
 assert.equal(accountOf({note:"みずほ銀行 口座"}),"mizuho");
 assert.equal(accountOf({note:"ソニー銀行 承認番号:123456"}),"sony");
 assert.equal(accountOf({note:"PayPay 取引番号:123"}),"paypay");
});
test("zero, missing and invalid opening balances are distinct",()=>{
 assert.equal(parseBalance("０"),0);assert.equal(parseBalance(""),null);
 assert.equal(parseBalance("−1,200"),-1200);assert.equal(parseBalance("1,2"),undefined);
});
