export function parseTags(text: string) {
  return [...new Set(text.normalize("NFKC").split(/[、,\s]+/).filter(Boolean))];
}

export function moveVisible<T>(all: T[], visible: T[], from: number, to: number) {
  if (from === to || !visible[from] || !visible[to]) return all;
  const slots = new Set(visible);
  const moved = [...visible];
  moved.splice(to, 0, ...moved.splice(from, 1));
  let index = 0;
  return all.map(item => slots.has(item) ? moved[index++] : item);
}
