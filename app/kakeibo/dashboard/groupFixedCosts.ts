import type { Item } from "./summary";

export function fixedTrends(items: Item[], scope: string) {
  const groups = new Map<string, {name: string; category: string; values: (number | null)[]}>();
  for (const row of items) {
    if (row.kind !== "支出" || (scope !== "すべて" && row.scope !== scope)) continue;
    const category = row.category.trim();
    const combined = category === "食費" || category === "通信費";
    const key = combined ? "category:" + category : row.fixed_id;
    if (!key) continue;
    const group = groups.get(key) ?? {
      name: combined ? category : row.name ?? category,
      category: combined ? "月間合計" : category,
      values: Array<number | null>(12).fill(null),
    };
    const index = Number(row.entry_date.slice(5,7)) - 1;
    group.values[index] = (group.values[index] ?? 0) + row.amount;
    groups.set(key, group);
  }
  return Array.from(groups).filter(([key,group]) =>
    key.startsWith("category:") || new Set(group.values.filter(value => value !== null)).size > 1
  );
}
