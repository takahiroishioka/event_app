import { compareTaskOrder, normalizeTaskTags, TASK_PRIORITIES, TASK_STATUSES, type ManagedTask, type TaskInput } from "./task-manager";

export const KANBAN_GROUPS = { tags: "タグ", status: "ステータス", priority: "優先度", project: "プロジェクト" } as const;
export type KanbanGroup = keyof typeof KANBAN_GROUPS;
export type KanbanConfig = { name: string; group_by: KanbanGroup; columns: string[]; filter_tags: string[]; show_unclassified: boolean; include_children: boolean; hide_empty: boolean };
export type KanbanBoard = KanbanConfig & { id: string; user_id: string; workspace_id: string; card_order: Record<string, string[]>; created_at: string; updated_at: string };
export const KANBAN_COLUMNS = "id,user_id,workspace_id,name,group_by,columns,filter_tags,show_unclassified,include_children,hide_empty,card_order,created_at,updated_at";
export function kanbanKey(column: string | null) { return column === null ? "none" : `value:${column}`; }
export function kanbanLabel(group: KanbanGroup, column: string | null) {
  if (column === null) return "未分類";
  if (group === "status") return TASK_STATUSES[column as keyof typeof TASK_STATUSES] || column;
  if (group === "priority") return TASK_PRIORITIES[column as keyof typeof TASK_PRIORITIES] || column;
  return column;
}
export function validateKanban(config: KanbanConfig): KanbanConfig {
  if (!config || typeof config.name !== "string" || !Object.hasOwn(KANBAN_GROUPS, config.group_by)) throw new Error("ボード名と列分けする項目を指定してください。");
  const name = config.name.trim(); if (!name || [...name].length > 80) throw new Error("ボード名は1〜80文字で入力してください。");
  if (!Array.isArray(config.columns) || config.columns.length < 1 || config.columns.length > 30 || config.columns.some(value => typeof value !== "string")) throw new Error("列は1〜30個選択してください。");
  const columns = config.columns.map(value => value.normalize("NFKC").trim());
  if (new Set(columns).size !== columns.length || columns.some(value => !value || [...value].length > (config.group_by === "project" ? 100 : 30) || /[\u0000-\u001f\u007f]/.test(value))) throw new Error("列名の長さ・重複を確認してください。");
  if (config.group_by === "status" && columns.some(value => !Object.hasOwn(TASK_STATUSES, value)) || config.group_by === "priority" && columns.some(value => !Object.hasOwn(TASK_PRIORITIES, value))) throw new Error("列の選択肢を確認してください。");
  if ([config.show_unclassified, config.include_children, config.hide_empty].some(value => typeof value !== "boolean")) throw new Error("ボードの表示設定を確認してください。");
  return { name, group_by: config.group_by, columns, filter_tags: normalizeTaskTags(config.filter_tags), show_unclassified: config.show_unclassified, include_children: config.include_children, hide_empty: config.hide_empty };
}
export function kanbanMatches(task: ManagedTask, board: KanbanConfig) { return (board.include_children || !task.parent_id) && (!board.filter_tags.length || board.filter_tags.some(tag => task.tags.includes(tag))); }
export function kanbanInColumn(task: ManagedTask, board: KanbanConfig, column: string | null) {
  const values = board.group_by === "tags" ? task.tags : [task[board.group_by]];
  return column === null ? !values.some(value => board.columns.includes(value)) : values.includes(column);
}
export function kanbanLayout(tasks: ManagedTask[], board: KanbanBoard) {
  const eligible = tasks.filter(task => kanbanMatches(task, board));
  const columns: (string | null)[] = [...board.columns, ...(board.show_unclassified ? [null] : [])];
  return columns.map(column => {
    const stored = board.card_order[kanbanKey(column)], order = Array.isArray(stored) ? stored : [];
    const cards = eligible.filter(task => kanbanInColumn(task, board, column)).sort((a, b) => { const ai = order.indexOf(a.id), bi = order.indexOf(b.id); return (ai < 0 ? Infinity : ai) - (bi < 0 ? Infinity : bi) || compareTaskOrder(a, b); });
    return { column, label: kanbanLabel(board.group_by, column), cards };
  }).filter(group => !board.hide_empty || group.cards.length);
}
export function kanbanTagMove(tags: string[], columns: string[], from: string | null, to: string | null) {
  if (from === to) return tags;
  const rest = tags.filter(tag => to === null ? !columns.includes(tag) : from === null || tag !== from);
  return normalizeTaskTags(to === null ? rest : [...rest, to]);
}
export function kanbanNewTask(board: KanbanConfig, column: string | null): Partial<TaskInput> | null {
  if (column === null && ["status", "priority"].includes(board.group_by)) return null;
  const filterTag = board.filter_tags.find(tag => board.group_by !== "tags" || column !== null || !board.columns.includes(tag));
  if (column === null && board.filter_tags.length && !filterTag) return null;
  const tags = [...new Set([...(filterTag ? [filterTag] : []), ...(board.group_by === "tags" && column !== null ? [column] : [])])];
  return { tags, ...(board.group_by === "status" && column ? { status: column as TaskInput["status"] } : {}), ...(board.group_by === "priority" && column ? { priority: column as TaskInput["priority"] } : {}), ...(board.group_by === "project" ? { project: column || "" } : {}) };
}
