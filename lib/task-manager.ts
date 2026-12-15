export const TASK_STATUSES = { todo: "未着手", doing: "進行中", blocked: "保留", done: "完了" } as const;
export const TASK_PRIORITIES = { low: "低", medium: "中", high: "高" } as const;
export const DEFAULT_TASK_TAGS = ["月次", "週次", "日次"];
export const MAX_TASK_TAGS = 12;
export const MAX_TASK_TAG_LENGTH = 30;
export type TaskStatus = keyof typeof TASK_STATUSES;
export type TaskPriority = keyof typeof TASK_PRIORITIES;
export type ManagedTask = {
  id: string; owner_id: string; parent_id: string | null; title: string; project: string; status: TaskStatus;
  priority: TaskPriority; start_date: string | null; end_date: string | null; start_time: string; end_time: string; all_day: boolean;
  tags: string[]; sort_order: number; notes: string; created_at: string; updated_at: string;
};
export type TaskInput = Pick<ManagedTask, "parent_id" | "title" | "project" | "status" | "priority" | "start_date" | "end_date" | "start_time" | "end_time" | "tags" | "notes" | "all_day">;
export const TASK_COLUMNS = "id,owner_id,parent_id,title,project,status,priority,start_date,end_date,start_time,end_time,all_day,tags,sort_order,notes,created_at,updated_at";
export function compareTaskOrder(a: ManagedTask, b: ManagedTask) { return (a.sort_order || 0) - (b.sort_order || 0) || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id); }
export function taskTime(value: string | undefined, fallback: string) {
  const time = value ?? fallback;
  if (!/^([01]\d|2[0-3]):[0-5]\d(?::00(?:\.0+)?)?$/.test(time)) throw new Error("時刻は00:00〜23:59の範囲で指定してください。");
  return time.slice(0, 5);
}
export function timeMinutes(time: string) { return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)); }
export function minutesTime(minutes: number) { return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`; }
export function normalizeTaskTags(tags: unknown): string[] {
  if (!Array.isArray(tags) || tags.some(tag => typeof tag !== "string")) throw new Error("タグは文字列で指定してください。");
  const result = [...new Set((tags as string[]).map(tag => tag.normalize("NFKC").trim()).filter(Boolean))];
  if (result.length > MAX_TASK_TAGS) throw new Error(`タグは1タスクにつき${MAX_TASK_TAGS}個までです。`);
  if (result.some(tag => [...tag].length > MAX_TASK_TAG_LENGTH || /[\u0000-\u001f\u007f]/.test(tag))) throw new Error(`タグ名は改行を含まない${MAX_TASK_TAG_LENGTH}文字以内にしてください。`);
  return result;
}
const DAY = 86400000;
export function todayInJapan() {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const part = (type: string) => parts.find(p => p.type === type)!.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}
export function dayNumber(date: string) { return Date.parse(`${date}T00:00:00Z`) / DAY; }
export function addDays(date: string, days: number) { return new Date((dayNumber(date) + days) * DAY).toISOString().slice(0, 10); }
export function validDate(date: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= "2000-01-01" && date <= "2100-12-31" && Number.isFinite(dayNumber(date)) && addDays(date, 0) === date;
}
export function validateTask(input: TaskInput): TaskInput {
  const result = { ...input, all_day: input.all_day ?? false, start_time: taskTime(input.start_time, "12:00"), end_time: taskTime(input.end_time, "13:00"), tags: normalizeTaskTags(input.tags ?? []), title: input.title.trim(), project: input.project.trim(), notes: input.notes.trim(), start_date: input.start_date || null, end_date: input.end_date || null };
  if (typeof result.all_day !== "boolean") throw new Error("時間管理の有無を指定してください。");
  if (!result.title || result.title.length > 200) throw new Error("タスク名は1〜200文字で入力してください。");
  if (result.project.length > 100) throw new Error("プロジェクト名は100文字以内にしてください。");
  if (result.notes.length > 10000) throw new Error("メモは10,000文字以内にしてください。");
  if (!(result.status in TASK_STATUSES) || !(result.priority in TASK_PRIORITIES)) throw new Error("ステータスと優先度を選択してください。");
  if (result.start_time >= result.end_time) throw new Error("終了時刻は開始時刻より後にしてください（日をまたぐ時間帯は設定できません）。");
  if (Boolean(result.start_date) !== Boolean(result.end_date)) throw new Error("開始日と終了日は両方入力するか、両方空欄にしてください。");
  if (result.start_date && result.end_date) {
    if (!validDate(result.start_date) || !validDate(result.end_date)) throw new Error("日付は2000〜2100年の正しい日付で指定してください。");
    if (result.start_date > result.end_date) throw new Error("終了日は開始日以降にしてください。");
  }
  return result;
}
export function moveTaskDates(task: Pick<ManagedTask, "start_date" | "end_date">, delta: number, mode: "move" | "start" | "end") {
  if (!task.start_date || !task.end_date) throw new Error("先に開始日と終了日を設定してください。");
  let start = task.start_date, end = task.end_date;
  if (mode === "move") { start = addDays(start, delta); end = addDays(end, delta); }
  if (mode === "start") start = addDays(start, Math.min(delta, dayNumber(end) - dayNumber(start)));
  if (mode === "end") end = addDays(end, Math.max(delta, dayNumber(start) - dayNumber(end)));
  if (!validDate(start) || !validDate(end)) throw new Error("移動先の日付は2000〜2100年の範囲にしてください。");
  return { start_date: start, end_date: end };
}
export function timelineSpan(task: Pick<ManagedTask, "start_date" | "end_date">, start: string, days: number) {
  if (!task.start_date || !task.end_date) return null;
  const left = dayNumber(task.start_date) - dayNumber(start);
  const right = dayNumber(task.end_date) - dayNumber(start) + 1;
  if (right <= 0 || left >= days) return null;
  return { left: Math.max(0, left), width: Math.min(days, right) - Math.max(0, left), clippedStart: left < 0, clippedEnd: right > days };
}
export function taskToInput(task: ManagedTask): TaskInput {
  const { parent_id, title, project, status, priority, start_date, end_date, notes } = task;
  return { parent_id, title, project, status, priority, start_date, end_date, start_time: taskTime(task.start_time, "12:00"), end_time: taskTime(task.end_time, "13:00"), tags: task.tags || [], all_day: task.all_day ?? false, notes };
}
export function descendantIds(tasks: ManagedTask[], id: string) {
  const found = new Set<string>([id]);
  let changed = true;
  while (changed) { changed = false; for (const task of tasks) if (task.parent_id && found.has(task.parent_id) && !found.has(task.id)) { found.add(task.id); changed = true; } }
  return found;
}
export function buildTaskTree(tasks: ManagedTask[], matches: Set<string>, collapsed: Set<string>, sort: "manual" | "date" | "priority" = "manual") {
  const byId = new Map(tasks.map(t => [t.id, t]));
  const keep = new Set(matches);
  for (const id of matches) {
    let current = byId.get(id);
    const seen = new Set<string>();
    while (current?.parent_id && !seen.has(current.parent_id)) { seen.add(current.parent_id); keep.add(current.parent_id); current = byId.get(current.parent_id); }
  }
  const children = new Map<string | null, ManagedTask[]>();
  for (const task of tasks) {
    if (!keep.has(task.id)) continue;
    const key = task.parent_id && byId.has(task.parent_id) ? task.parent_id : null;
    const group = children.get(key) || []; group.push(task); children.set(key, group);
  }
  const result: { task: ManagedTask; depth: number; context: boolean }[] = [];
  const visited = new Set<string>();
  function visit(parent: string | null, depth: number) {
    const group = [...(children.get(parent) || [])].sort((a, b) => {
      if (sort === "date") return (a.start_date || "9999").localeCompare(b.start_date || "9999") || a.created_at.localeCompare(b.created_at);
      if (sort === "priority") return ({ high: 0, medium: 1, low: 2 }[a.priority] - { high: 0, medium: 1, low: 2 }[b.priority]) || a.created_at.localeCompare(b.created_at);
      return compareTaskOrder(a, b);
    });
    for (const task of group) {
      if (visited.has(task.id)) continue; visited.add(task.id);
      result.push({ task, depth, context: !matches.has(task.id) });
      if (!collapsed.has(task.id)) visit(task.id, depth + 1);
    }
  }
  visit(null, 0);
  return result;
}
export function shiftCalendarMonths(date: string, offset: number) {
  if (!validDate(date) || !Number.isInteger(offset)) throw new Error("正しい日付と月数を指定してください。");
  const original = new Date(`${date}T00:00:00Z`);
  const first = new Date(Date.UTC(original.getUTCFullYear(), original.getUTCMonth() + offset, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(original.getUTCDate(), lastDay));
  const result = first.toISOString().slice(0, 10);
  if (!validDate(result)) throw new Error("コピー先の日付は2000〜2100年の範囲にしてください。");
  return result;
}
export function monthlyCopySources(tasks: ManagedTask[], month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || !validDate(`${month}-01`)) return [];
  const selected = new Set<string>();
  for (const task of tasks) if (task.tags?.includes("月次") && task.start_date?.startsWith(`${month}-`)) {
    for (const id of descendantIds(tasks, task.id)) selected.add(id);
  }
  return tasks.filter(task => selected.has(task.id));
}
export function moveTaskTimes(task: Pick<ManagedTask, "start_time" | "end_time">, delta: number, mode: "move" | "start" | "end") {
  let start = timeMinutes(taskTime(task.start_time, "12:00"));
  let end = timeMinutes(taskTime(task.end_time, "13:00"));
  if (mode === "move") { const offset = Math.max(-start, Math.min(delta, 1439 - end)); start += offset; end += offset; }
  if (mode === "start") start = Math.max(0, Math.min(start + delta, end - 1));
  if (mode === "end") end = Math.min(1439, Math.max(end + delta, start + 1));
  return { start_time: minutesTime(start), end_time: minutesTime(end) };
}
export function dailyTaskLayout(tasks: ManagedTask[], date: string) {
  const sorted = tasks.filter(t => !t.all_day && t.start_date && t.end_date && t.start_date <= date && t.end_date >= date)
    .map(task => ({ task, start: timeMinutes(taskTime(task.start_time, "12:00")), end: timeMinutes(taskTime(task.end_time, "13:00")), column: 0, columns: 1 }))
    .sort((a, b) => a.start - b.start || b.end - a.end || a.task.id.localeCompare(b.task.id));
  let group: typeof sorted = [], ends: number[] = [], groupEnd = -1;
  const finish = () => { for (const item of group) item.columns = ends.length; };
  for (const item of sorted) {
    if (item.start >= groupEnd) { finish(); group = []; ends = []; }
    let column = ends.findIndex(end => end <= item.start);
    if (column < 0) column = ends.length;
    item.column = column; ends[column] = item.end; group.push(item); groupEnd = Math.max(...ends);
  }
  finish(); return sorted;
}
export function taskWeekStart(date: string) {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((weekday + 6) % 7));
}

export function multiDayTaskLayout(tasks: ManagedTask[], start: string, days: number) {
  const end = addDays(start, days - 1);
  const lanes: number[] = [];
  return tasks.filter(task => !task.all_day && task.start_date && task.end_date && task.start_date < task.end_date && task.start_date <= end && task.end_date >= start)
    .sort((a, b) => a.start_date!.localeCompare(b.start_date!) || a.end_date!.localeCompare(b.end_date!) || compareTaskOrder(a, b))
    .map(task => {
      const offset = Math.max(0, dayNumber(task.start_date!) - dayNumber(start));
      const last = Math.min(days - 1, dayNumber(task.end_date!) - dayNumber(start));
      let lane = lanes.findIndex(previousEnd => previousEnd < offset);
      if (lane < 0) lane = lanes.length;
      lanes[lane] = last;
      return { task, offset, span: last - offset + 1, lane };
    });
}
