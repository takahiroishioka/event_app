export const NEGOTIATION_STATUSES = { todo: "未着手", negotiating: "商談中", waiting_supplier: "先方回答待ち", waiting_internal: "社内確認中", completed: "完了", cancelled: "見送り" } as const;
export const NEGOTIATION_ITEM_STATUSES = { todo: "未着手", doing: "対応中", done: "完了", cancelled: "見送り" } as const;
export type NegotiationStatus = keyof typeof NEGOTIATION_STATUSES;
export type NegotiationItemStatus = keyof typeof NEGOTIATION_ITEM_STATUSES;
export type NegotiationInput = { title: string; supplier_code: string; status: NegotiationStatus; assignee: string; due_date: string | null; next_action: string; notes: string };
export type Negotiation = NegotiationInput & { id: string; created_at: string; updated_at: string; created_by: string | null };
export type NegotiationItemInput = { material_code: string; status: NegotiationItemStatus };
export type NegotiationItem = NegotiationItemInput & { negotiation_id: string; supplier_code: string };
export type NegotiationHistory = { id: string; negotiation_id: string; kind: "created" | "updated"; changes: { before: Negotiation | null; after: Negotiation; items_before: NegotiationItemInput[]; items_after: NegotiationItemInput[] }; note: string; created_at: string };
export const NEGOTIATION_COLUMNS = "id,title,supplier_code,status,assignee,due_date,next_action,notes,created_at,updated_at,created_by";
export const negotiationFinished = (status: NegotiationStatus) => status === "completed" || status === "cancelled";
export function negotiationOverdue(record: Pick<Negotiation, "status" | "due_date">, today: string) { return !negotiationFinished(record.status) && Boolean(record.due_date && record.due_date < today); }
export function itemProgress(items: NegotiationItemInput[]) { return { resolved: items.filter(item => item.status === "done" || item.status === "cancelled").length, total: items.length }; }
export function negotiationInput(record: Negotiation): NegotiationInput { return { title: record.title, supplier_code: record.supplier_code, status: record.status, assignee: record.assignee, due_date: record.due_date, next_action: record.next_action, notes: record.notes }; }
export function validateNegotiation(input: NegotiationInput, items: NegotiationItemInput[]) {
  const values = { ...input, title: input.title.trim(), assignee: input.assignee.trim(), next_action: input.next_action.trim(), notes: input.notes.trim(), due_date: input.due_date || null };
  if (!values.title || [...values.title].length > 200) throw new Error("商談名は1〜200文字で入力してください。");
  if (!values.supplier_code) throw new Error("仕入先を選択してください。");
  if (!Object.hasOwn(NEGOTIATION_STATUSES, values.status)) throw new Error("商談の進捗を選択してください。");
  if ([...values.assignee].length > 100 || [...values.next_action].length > 500 || [...values.notes].length > 10000) throw new Error("担当者は100文字、次の対応は500文字、メモは10,000文字以内です。");
  if (values.due_date) {
    const timestamp = Date.parse(`${values.due_date}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(values.due_date) || values.due_date < "2000-01-01" || values.due_date > "2100-12-31" || !Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== values.due_date) throw new Error("期限は2000〜2100年の正しい日付で入力してください。");
  }
  if (items.length > 2000 || new Set(items.map(item => item.material_code)).size !== items.length || items.some(item => !item.material_code || !Object.hasOwn(NEGOTIATION_ITEM_STATUSES, item.status))) throw new Error("対象品目の選択と進捗を確認してください（2,000件まで）。");
  return values;
}
