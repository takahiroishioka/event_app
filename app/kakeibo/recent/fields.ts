import type { Transaction } from "../csv";

export const labels = {
  month: "年月", day: "日", name: "名称", scope: "家計/経費", kind: "区分", amount: "税込金額",
  category: "勘定区分", purpose: "用途区分", note: "備考",
};
export type Field = keyof typeof labels;
export const fields = Object.keys(labels) as Field[];
export type Draft = Record<Field, string>;
export type Row = Transaction & { id: string; created_at: string; fixed_id?: string | null };

export function draftOf(row: Transaction): Draft {
  const { entry_date, name, kind, amount, category, purpose, note } = row;
  return { month: entry_date.slice(0,7), day: String(Number(entry_date.slice(8))),
    scope: row.scope ?? '家計', name, kind, amount: String(amount), category, purpose, note };
}

export function lastDay(month: string) {
  if (!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)) return 0;
  return new Date(Date.UTC(Number(month.slice(0,4)), Number(month.slice(5)), 0)).getUTCDate();
}

export function change(draft: Draft, field: Field, value: string): Draft {
  const next = { ...draft, [field]: value };
  const end = lastDay(next.month);
  if (field === "month" && end && Number(next.day) > end) next.day = String(end);
  return next;
}

export function recordOf(d: Draft): Transaction | null {
  const amount = d.amount.normalize("NFKC").trim();
  if (!/^\d{1,2}$/.test(d.day) || +d.day < 1 || +d.day > lastDay(d.month)
    || !/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(amount)
    || !d.name.trim() || !d.category.trim() || (d.kind === "支出" && !d.purpose.trim())) return null;
  const n = Number(amount.replaceAll(",", ""));
  if (n < 1 || n > 999999999) return null;
  return { entry_date: d.month + "-" + d.day.padStart(2,"0"), scope: d.scope, name: d.name, kind: d.kind,
    amount: n, category: d.category, purpose: d.purpose, note: d.note };
}
