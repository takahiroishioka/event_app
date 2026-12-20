export function paymentDate(month: string, day: number) {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return month + "-" + String(Math.min(day, last)).padStart(2, "0");
}

export function parseAmount(input: string) {
  const text = input.normalize("NFKC").trim().replace(/^[¥\\]/, "").replace(/円$/, "");
  if (!input.trim()) return 0;
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(text)) return null;
  const amount = Number(text.replaceAll(",", ""));
  return amount <= 999999999 ? amount : null;
}
