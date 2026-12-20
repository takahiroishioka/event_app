import { read, utils } from "xlsx";

export type Transaction = {
  scope: string; entry_date: string; name: string; kind: string; amount: number;
  category: string; purpose: string; note: string;
};

export function keyOf(t: Transaction) {
  return JSON.stringify([t.scope ?? '家計', t.entry_date, t.name, t.kind, t.amount, t.category, t.purpose, t.note]);
}

export function decode(bytes: ArrayBuffer) {
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { return new TextDecoder("shift_jis", { fatal: true }).decode(bytes); }
}

export function repeatedEntries(entries: Transaction[], existing: Transaction[]) {
  const seen = new Set(existing.map(keyOf));
  return entries.filter(row => {
    const key = keyOf(row);
    if (seen.has(key)) return true;
    seen.add(key);
    return false;
  });
}

function dateOf(input: string) {
  const normalized = input.normalize("NFKC");
  const match = normalized.match(/^(\d{4})[年./-](\d{1,2})[月./-](\d{1,2})日?$/)
    ?? normalized.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!match) return "";
  const [, y, m, d] = match;
  const date = [y, m.padStart(2,"0"), d.padStart(2,"0")].join("-");
  const parsed = new Date(date + "T00:00:00Z");
  return +y >= 1000 && Number.isFinite(+parsed) && parsed.toISOString().startsWith(date) ? date : "";
}

export function parseLedger(text: string) {
  const book = read(text.replace(/^\uFEFF/, ""), { type: "string", raw: true, FS: ",", cellFormula: false });
  const rows = utils.sheet_to_json<string[]>(book.Sheets[book.SheetNames[0]], { header: 1, blankrows: true, defval: "", raw: false });
  const headers = rows.map(row => row.map(v => String(v).normalize("NFKC").replace(/[\s_]/g,"")));
  const matches = headers.flatMap((row,i) => row.includes("名称") && row.includes("勘定区分") && row.includes("区分") ? [i] : []);
  const index = matches[0];
  if (index === undefined) throw Error("見出し行がありません。Excelの列名を含めて保存してください。");
  const header = headers[index];
  const price = header.findIndex(v => ["小計税込","金額","税込金額","金額(税込)"].includes(v));
  const parts = ["年","月","日"];
  if (price < 0 || !header.includes("用途区分") || (!header.includes("年月日") && !parts.every(v => header.includes(v))))
    throw Error("年月日、金額、用途区分の列を確認してください。");
  const entries: Transaction[] = [];
  const errors: string[] = [];
  // The Excel template has a scratch row between its two headings.
  const start = matches.length > 1 && matches[1] - index === 4 && headers[matches[1]].join("|") === header.join("|") &&
    !rows[index + 1][price] &&
    rows.slice(index + 2, matches[1]).every(row => row.every(v => !String(v).trim())) ? matches[1] : index;
  for (let i = start + 1; i < rows.length; i++) {
    const row = rows[i];
    if (headers[i].join("|") === header.join("|") || row.every(v => !String(v).trim())) continue;
    const val = (label: string) => String(row[header.indexOf(label)] ?? "").trim();
    const date = dateOf(val("年月日") || parts.map(val).join("/"));
    const raw = String(row[price] ?? "").normalize("NFKC").replace(/^[¥\\]|円$|\s/g,"");
    const amount = /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.0+)?$/.test(raw) ? Number(raw.replaceAll(",","")) : 0;
    const name = val("名称"), kind = val("区分"), category = val("勘定区分"), purpose = val("用途区分"), note = val("備考");
    const scope = val("家計/経費") || val("家計区分") || "家計";
    const issue = !["家計","経費"].includes(scope) ? "家計/経費" : !date ? "年月日" : !["収入","支出"].includes(kind) ? "区分（収入・支出）"
      : !amount || amount > 999999999 ? "税込金額" : !name || name.length > 150 ? "名称"
      : !category || category.length > 60 ? "勘定区分" : (kind === "支出" && !purpose) || purpose.length > 60 ? "用途区分"
      : note.length > 1000 ? "備考" : "";
    if (issue) errors.push((i + 1) + "行目　" + issue + "を確認してください");
    else entries.push({ scope, entry_date: date, name, kind, amount, category, purpose, note });
  }
  return { entries, errors };
}

export function compare(entries: Transaction[], saved: Transaction[]) {
  const counts = new Map<string, number>();
  for (const row of saved) counts.set(keyOf(row), (counts.get(keyOf(row)) ?? 0) + 1);
  const fresh: Transaction[] = [], duplicates: Transaction[] = [];
  for (const row of entries) {
    const key = keyOf(row), count = counts.get(key) ?? 0;
    if (count) { duplicates.push(row); counts.set(key, count - 1); }
    else fresh.push(row);
  }
  return { fresh, duplicates };
}
