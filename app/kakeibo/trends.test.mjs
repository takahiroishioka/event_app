import {test} from "node:test";
import assert from "node:assert/strict";
import {fixedTrends} from "./dashboard/groupFixedCosts.ts";

test("指定5項目を月別に集計し、対象外の固定費や収入を除く",()=>{
  const item = (name,category="インフラ",scope="家計") => ({name,category,scope,entry_date:"2027-01-02",amount:100,kind:"支出",fixed_id:name});
  const rows=[item("昼食","食費"),item("都市ガス料金"),item("水道代"),item("スマホ","通信費"),item("ネット","通信費"),item("電気代"),item("家賃"),item("ガソリン代"),item("回線","通信費","経費"),{...item("電気代"),kind:"収入"}];
  const trends=fixedTrends(rows,"家計");
  assert.deepEqual(trends.map(([n,g])=>[n,g.values[0]]),[["電気代",100],["通信費",200],["水道代",100],["ガス代",100],["食費",100]]);
  assert.equal(trends[0][1].values[1],null);
  assert.equal(fixedTrends(rows,"すべて")[1][1].values[0],300);
});
