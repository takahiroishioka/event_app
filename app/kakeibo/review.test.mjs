import test from "node:test";
import assert from "node:assert/strict";
import {unmatchedDebits,reviewKeys} from "./review.ts";
import {reconcileRakuten} from "./rakuten.ts";
const bank={entry_date:"2026-12-18",kind:"支出",amount:3500,name:"Mastercardデビット B0380545",note:"楽天銀行 口座"};
const card={...bank,name:"店",note:"楽天銀行 デビット"};
test("only unmatched debit withdrawals go to review",()=>{
 const rows=[bank,{...bank,name:"ATM"},{...bank,kind:"収入"},card];
 assert.deepEqual([...unmatchedDebits(rows,[{...bank,name:"振込"}])],[0]);
 assert.equal(unmatchedDebits(rows,[card]).size,0);
});
test("two equal withdrawals with one confirmed debit leave one for review",()=>{
 const rows=reconcileRakuten([{...bank},{...bank},{...card}]);
 assert.deepEqual([...unmatchedDebits(rows,[])],[1]);
 assert.equal(new Set(reviewKeys(rows,"rakuten")).size,3);
 assert.deepEqual(reviewKeys(rows,"rakuten"),reviewKeys(structuredClone(rows),"rakuten"));
});
test("pending debit does not clear a review",()=>{
 const rows=reconcileRakuten([{...bank},{...card,note:"楽天銀行 デビット 未確定"}]);
 assert.deepEqual([...unmatchedDebits(rows,[])],[0]);
});
