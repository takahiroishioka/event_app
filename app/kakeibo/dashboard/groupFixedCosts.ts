import type { Item } from "./summary";

const order = ["電気代", "通信費", "水道代", "ガス代", "食費"];

function trendName(row: Item) {
  const category = row.category.trim();
  if (category === "通信費" || category === "食費") return category;
  for (const text of [category, row.name ?? ""]) {
    const value = text.normalize("NFKC").replace(/\s/g, "");
    if (/電気(代|料|料金)|電力料金|^電気$/.test(value)) return "電気代";
    if (/水道(代|料|料金)|^(上下)?水道$|水道局/.test(value)) return "水道代";
    if (/ガス(代|料|料金)|^(都市|プロパン|LP)?ガス$/.test(value)) return "ガス代";
  }
}

export function fixedTrends(items: Item[], scope: string) {
  const groups = new Map(order.map(name => [name, {
    name, category: "月間合計", values: Array<number | null>(12).fill(null),
  }]));
  for (const row of items) {
    if (row.kind !== "支出" || (scope !== "すべて" && row.scope !== scope)) continue;
    const name = trendName(row);
    const group = name && groups.get(name);
    if (!group) continue;
    const index = Number(row.entry_date.slice(5,7)) - 1;
    group.values[index] = (group.values[index] ?? 0) + row.amount;
  }
  return Array.from(groups).filter(([,group]) => group.values.some(value => value !== null));
}
