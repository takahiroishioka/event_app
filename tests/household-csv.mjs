import assert from "node:assert/strict";
import { compare, decode, parseLedger, repeatedEntries } from "../app/kakeibo/csv.ts";

const header = ",,,年月日,年,月,日,名称,区分,小計_税込,勘定区分,用途区分,備考";
const expense = ',,,2024/2/29,2024,2,29,スタバ,支出,"1,200",食費,投資,"合宿,朝活"';
const csv = ["","","","",header,",,,2026/11/30,2026,12,,,,,,,","","",header,expense,expense,
  ",,,,2025,1,3,給与,収入,250000,給与,,"].join("\r\n");
const { entries, errors } = parseLedger(decode(new TextEncoder().encode("\uFEFF"+csv).buffer));
assert.deepEqual(errors, []);
assert.equal(entries.length, 3);
assert.equal(entries[0].scope, "家計");
const business = parseLedger(header + ",家計／経費\n" + expense + ",経費");
assert.equal(business.entries[0].scope, "経費");
assert.equal(compare(business.entries, entries).duplicates.length, 0);
assert.equal(parseLedger(header + ",家計/経費\n" + expense + ",誤記").errors.length, 1);
assert.equal(entries[0].amount, 1200);
assert.equal(entries[0].note, "合宿,朝活");
assert.equal(entries[2].entry_date, "2025-01-03");
assert.equal(compare(entries, [entries[0]]).fresh.length, 2);
assert.equal(compare(entries, entries).fresh.length, 0);
assert.deepEqual(repeatedEntries(entries, []), [entries[1]]);
assert.equal(repeatedEntries(entries, [entries[0]]).length, 2);
for (const key of Object.keys(entries[0])) {
  const changed = { ...entries[0], [key]: key === "amount" ? 1 : "別の値" };
  assert.equal(repeatedEntries([changed], [entries[0]]).length, 0);
}
assert.equal(parseLedger(header+"\n"+expense.replace("2024/2","2025/2")).errors.length,1);
assert.equal(decode(Uint8Array.from([0x8e,0x78,0x8f,0x6f]).buffer), "支出");
