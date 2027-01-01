// Generate a self-contained example ledger. No user data is used as input.
export function previewSeed(value: unknown) {
  if (value === undefined) return "";
  return typeof value === "string" && /^[a-f0-9]{8}$/.test(value) ? value : "00000000";
}

export function exampleMonth(month: string, seed: string) {
  const [year, m] = month.split("-").map(Number);
  const days = new Date(year, m, 0).getDate();
  let state = parseInt(seed, 16) ^ (year * 100 + m);
  function pick(min: number, max: number) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return min + Math.floor(state / 4294967296 * (max - min + 1));
  }
  const entries = [];
  function entry(day: number, name: string, amount: number, category: string, purpose: string, scope = "家計", fixed = false) {
    const date = month + "-" + String(day).padStart(2, "0");
    return { id: date + "-" + entries.length, name, amount, category, purpose, scope, note: "",
      entry_date: date, created_at: date + "T" + pick(10,21) + ":" + pick(10,59) + ":00+09:00",
      kind: purpose ? "支出" : "収入", fixed_id: fixed ? name : null };
  }
  entries.push(
    entry(25,"給与",pick(255000,430000),"給与",""),
    entry(15,"売上",pick(50000,170000),"売上","","経費"),
    entry(27,"家賃",pick(55,92)*1000,"住居費","消費","家計",true),
    entry(8,"電気代",pick(4400,14500),"光熱費","消費","家計",true),
    entry(10,"スマホ・ネット",pick(4300,9500),"通信費","消費","家計",true),
    entry(1,"ソフト利用料",pick(1900,7600),"通信費","投資","経費",true)
  );
  const count = pick(35,75);
  for (let i=0;i<count;i++) {
    const day = pick(1,days);
    switch (pick(0,8)) {
      case 0: entries.push(entry(day,"カフェ",pick(360,1300),"外食費","浪費")); break;
      case 1: entries.push(entry(day,"書籍",pick(750,3200),"書籍代","投資","経費")); break;
      case 2: entries.push(entry(day,"電車",pick(180,1200),"交通費","消費","経費")); break;
      case 3: entries.push(entry(day,"日用品",pick(350,2600),"日用品","消費")); break;
      case 4: case 5: entries.push(entry(day,"スーパー",pick(900,5400),"食費","消費")); break;
      default: entries.push(entry(day,"コンビニご飯",pick(380,1450),"食費","浪費"));
    }
  }
  return entries;
}
