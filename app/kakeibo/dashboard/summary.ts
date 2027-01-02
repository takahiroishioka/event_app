export type Item = {
  name?: string; entry_date: string; amount: number; kind: string; category: string;
  purpose: string; fixed_id: string | null; scope: string;
};

export const purposeOrder = ["消費","浪費","投資","未分類"] as const;
export type PurposeTotals = Record<typeof purposeOrder[number], number>;

export function summarize(items: Item[], month: string, scope: string) {
  const months = Array.from({length:12}, () => ({income:0, expense:0, count:0}));
  const categories = new Map<string,number>();
  const byCategory = new Map<string,PurposeTotals>();
  const purposes = new Map<string,number>();
  const index = Number(month.slice(5))-1;
  let fixed = 0;
  for (const item of items) {
    if (scope !== "すべて" && item.scope !== scope) continue;
    const i = Number(item.entry_date.slice(5,7))-1;
    const bucket = months[i];
    bucket.count++;
    if (item.kind === "収入") { bucket.income += item.amount; continue; }
    bucket.expense += item.amount;
    if (i !== index) continue;
    if (item.fixed_id) fixed += item.amount;
    categories.set(item.category, (categories.get(item.category) ?? 0) + item.amount);
    const parts = byCategory.get(item.category) ?? {消費:0,浪費:0,投資:0,未分類:0};
    const p = item.purpose;
    parts[p==="消費" || p==="浪費" || p==="投資" ? p : "未分類"] += item.amount;
    byCategory.set(item.category,parts);
    purposes.set(item.purpose, (purposes.get(item.purpose) ?? 0) + item.amount);
  }
  const ranked = (map: Map<string,number>) => Array.from(map).sort((a,b) => b[1]-a[1]);
  const current = months[index];
  return {byCategory,months,current,fixed,variable:current.expense-fixed,
    categories:ranked(categories),purposes:ranked(purposes)};
}
