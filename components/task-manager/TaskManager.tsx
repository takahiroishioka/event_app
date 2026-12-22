"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type PointerEvent as ReactPointerEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowRight, ArrowUp, CalendarDays, Check, ChevronDown, ChevronRight, Circle, Copy, CornerDownRight, Database, Handshake, GitBranch, GripVertical, LayoutList, ListTodo, Plus, RefreshCw, Search, SlidersHorizontal, Trash2, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { addDays, buildTaskTree, compareTaskOrder, dayNumber, DEFAULT_TASK_TAGS, descendantIds, monthlyCopySources, moveTaskDates, normalizeTaskTags, shiftCalendarMonths, TASK_COLUMNS, TASK_PRIORITIES, TASK_STATUSES, taskToInput, timelineSpan, todayInJapan, validateTask, type ManagedTask, type TaskInput, type TaskPriority, type TaskStatus } from "@/lib/task-manager";
import s from "./task-manager.module.css";
import DailyVertical from "./DailyVertical";
import KanbanBoard from "./KanbanBoard";
import { useGoogleCalendar } from "./useGoogleCalendar";
import type { TaskSpace } from "@/lib/taskspace-access";

const TABLE = "task_manager_tasks";
const SQL_URL = "https://github.com/takahiroishioka/event_app/blob/main/supabase/migrations/20261215090000_create_personal_task_manager.sql";
const TIME_SQL_URL = "https://github.com/takahiroishioka/event_app/blob/main/supabase/migrations/20261215110000_add_task_manager_vertical_and_order.sql";
const TAG_SQL_URL = "https://github.com/takahiroishioka/event_app/blob/main/supabase/migrations/20261215093000_add_task_manager_tags.sql";
const UNTIMED_SQL_URL = "https://github.com/takahiroishioka/event_app/blob/main/supabase/migrations/20261215130000_taskspace_accounts_and_untimed_tasks.sql";
const COPY_SQL_URL = "https://github.com/takahiroishioka/event_app/blob/main/supabase/migrations/20261215100000_add_task_manager_monthly_copy.sql";
const emptyInput = (): TaskInput => ({ parent_id: null, title: "", project: "", tags: [], status: "todo", priority: "medium", start_date: null, end_date: null, start_time: "12:00", end_time: "13:00", all_day: false, notes: "" });
const statusClass = (status: TaskStatus) => s[status];
const friendlyError = (error: unknown) => {
  const e = error as { code?: string; message?: string };
  if ((e.code === "42703" || e.code === "PGRST204") && /all_day/.test(e.message || "")) return "時間管理しない設定用の追加SQLをSupabaseで実行してください。";
  if ((e.code === "42703" || e.code === "PGRST204") && /start_time|end_time|sort_order/.test(e.message || "")) return "時間帯・並び順用の追加SQLを実行してください。既存タスクは12:00〜13:00になります。";
  if (e.code === "42703" || e.code === "PGRST204") return "タグ用の追加SQLが必要です。既存タスクはそのまま残っています。SupabaseのSQL Editorでタグ追加SQLを実行してください。";
  if (e.code === "42P01" || e.code === "PGRST205") return "初期設定が必要です。専用SQLを既存SupabaseのSQL Editorで実行してください。";
  if (e.code === "23503") return "子タスクが残っています。一覧を更新し、子タスクを含めて削除するか、先に移動してください。";
  return e.message || "保存できませんでした。通信状況を確認して、一覧を更新してください。";
};
type DragMode = "move" | "start" | "end";
type DragState = { task: ManagedTask; mode: DragMode; x: number; delta: number; pointerId: number };

export default function TaskManager({ space, spaces, isAdmin = false }: { space: TaskSpace; spaces: TaskSpace[]; isAdmin?: boolean }) {
  const ownWorkspace = space.own;
  const readOnly = !space.can_edit;
  const canEditTask = useCallback((task: ManagedTask) => ownWorkspace || Boolean(space.edit_tags?.some(tag => task.tags?.includes(tag))), [ownWorkspace, space.edit_tags]);
  const router = useRouter();
  const [tasks, setTasks] = useState<ManagedTask[]>([]);
  const taskRef = useRef<ManagedTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [view, setView] = useState<"table" | "timeline" | "vertical" | "weekly" | "kanban">("table");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [hideCompleted, setHideCompleted] = useState(false);
  const [project, setProject] = useState("");
  const [tagFilter, setTagFilter] = useState("");
  const [customTag, setCustomTag] = useState("");
  const [tagError, setTagError] = useState("");
  const [sort, setSort] = useState<"manual" | "date" | "priority">("manual");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [zoom, setZoom] = useState<"week" | "month" | "quarter">("month");
  const [verticalDate, setVerticalDate] = useState(todayInJapan);
  const [rangeStart, setRangeStart] = useState(() => addDays(todayInJapan(), -7));
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const [saving, setSaving] = useState<Set<string>>(new Set());
  const busy = useRef(new Set<string>());
  const generation = useRef(0);
  const [reorderBusy, setReorderBusy] = useState(false);
  const reorderBusyRef = useRef(false);
  const [rowDrag, setRowDrag] = useState<string | null>(null);
  const [rowDrop, setRowDrop] = useState<{ id: string; before: boolean } | null>(null);
  const [editor, setEditor] = useState<{ task: ManagedTask | null; id: string } | null>(null);
  const [draft, setDraft] = useState<TaskInput>(emptyInput);
  const [formError, setFormError] = useState("");
  const [formBusy, setFormBusy] = useState(false);
  const formBusyRef = useRef(false);
  const [deleteSelection, setDeleteSelection] = useState<{ task: ManagedTask; targets: ManagedTask[] } | null>(null);
  const [deleteChildren, setDeleteChildren] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [deleteSetup, setDeleteSetup] = useState(false);
  const deleteDialog = useRef<HTMLDialogElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const copyDialog = useRef<HTMLDialogElement>(null);
  const [copySource, setCopySource] = useState(() => todayInJapan().slice(0, 7));
  const [copyTarget, setCopyTarget] = useState(() => shiftCalendarMonths(todayInJapan(), 1).slice(0, 7));
  const [copyError, setCopyError] = useState("");
  const editorTrigger = useRef<HTMLElement | null>(null);
  const today = todayInJapan();
  const rangeDays = zoom === "week" ? 28 : zoom === "month" ? 56 : 112;
  const cellWidth = zoom === "week" ? 48 : zoom === "month" ? 32 : 18;
  const install = useCallback((rows: ManagedTask[]) => { taskRef.current = rows; setTasks(rows); }, []);

  const load = useCallback(async (background = false) => {
    if (busy.current.size || formBusyRef.current || reorderBusyRef.current) return;
    const version = ++generation.current;
    if (!background) setLoading(true); setError("");
    try {
      const db = createClient();
      const { data: { user }, error: authError } = await db.auth.getUser();
      if (!user || authError) { router.replace("/taskspace/login"); return; }
      const all: ManagedTask[] = [];
      for (let offset = 0; ; offset += 500) {
        const { data, error: dbError } = await db.from(TABLE).select(TASK_COLUMNS).eq("owner_id", space.owner_id).order("created_at").order("id").range(offset, offset + 499);
        if (dbError) throw dbError;
        all.push(...(data as ManagedTask[]));
        if (data.length < 500) break;
      }
      if (version !== generation.current) return;
      install(all); setConnected(true);
    } catch (e) { if (version === generation.current) { setError(friendlyError(e)); setConnected(false); } }
    finally { if (version === generation.current) setLoading(false); }
  }, [install, router, space.owner_id]);
  useEffect(() => { const timer = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(timer); }, [load]);
  useEffect(() => { if (!notice) return; const timer = window.setTimeout(() => setNotice(""), 5000); return () => window.clearTimeout(timer); }, [notice]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (busy.current.size || formBusyRef.current) event.preventDefault(); };
    window.addEventListener("beforeunload", warn); return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const refreshAfterGoogle = useCallback(() => load(true), [load]);
  const googleCalendar = useGoogleCalendar(ownWorkspace, verticalDate, view === "weekly", refreshAfterGoogle);

  const savePatch = useCallback(async (id: string, patch: Partial<TaskInput>) => {
    if (readOnly || busy.current.has(id) || reorderBusyRef.current) return false;
    const old = taskRef.current.find(t => t.id === id);
    if (!old || !canEditTask(old)) return false;
    let values: TaskInput;
    try { values = validateTask({ ...taskToInput(old), ...patch }); }
    catch (e) { setError(friendlyError(e)); return false; }
    busy.current.add(id); setSaving(new Set(busy.current)); setError("");
    generation.current++; setLoading(false);
    install(taskRef.current.map(t => t.id === id ? { ...t, ...values } : t));
    try {
      const { data, error: dbError } = await createClient().from(TABLE).update(ownWorkspace ? values : { title: values.title, project: values.project, status: values.status, priority: values.priority, start_date: values.start_date, end_date: values.end_date, start_time: values.start_time, end_time: values.end_time, all_day: values.all_day, notes: values.notes }).eq("id", id).eq("updated_at", old.updated_at).select(TASK_COLUMNS).maybeSingle();
      if (dbError) throw dbError;
      if (!data) throw new Error("別の画面で更新されています。入力内容を控えて一覧を更新し、編集し直してください。");
      install(taskRef.current.map(t => t.id === id ? data as ManagedTask : t));
      return true;
    } catch (e) { install(taskRef.current.map(t => t.id === id ? old : t)); setError(friendlyError(e)); return false; }
    finally { busy.current.delete(id); setSaving(new Set(busy.current)); }
  }, [install, ownWorkspace, readOnly, canEditTask]);

  const openEditor = (task: ManagedTask | null = null, parent: ManagedTask | null = null, newDate = verticalDate) => {
    if ((!task && !ownWorkspace) || !connected || loading || formBusyRef.current || reorderBusyRef.current || (task && busy.current.has(task.id))) return;
    editorTrigger.current = document.activeElement as HTMLElement;
    setEditor({ task, id: task?.id || crypto.randomUUID() });
    setDraft(task ? taskToInput(task) : { ...emptyInput(), parent_id: parent?.id || null, project: parent?.project || "", start_date: (view === "vertical" || view === "weekly") ? newDate : null, end_date: (view === "vertical" || view === "weekly") ? newDate : null, all_day: parent?.all_day ?? false, tags: [...(parent?.tags || [])] });
    setCustomTag(""); setTagError(""); setFormError("");  dialog.current?.showModal();
  };
  const toggleTag = (tag: string) => {
    try { const tags = normalizeTaskTags(draft.tags.includes(tag) ? draft.tags.filter(value => value !== tag) : [...draft.tags, tag]); setDraft({ ...draft, tags }); setTagError(""); }
    catch (e) { setTagError(friendlyError(e)); }
  };
  const addCustomTag = () => {
    try { const tags = normalizeTaskTags([...draft.tags, customTag]); setDraft({ ...draft, tags }); setCustomTag(""); setTagError(""); }
    catch (e) { setTagError(friendlyError(e)); }
  };
  const closeEditor = () => { if (formBusyRef.current) return; dialog.current?.close(); setEditor(null); editorTrigger.current?.focus(); };
  const openMonthlyCopy = () => {
    if (!ownWorkspace || !connected || loading || busy.current.size || formBusyRef.current || reorderBusyRef.current) return;
    editorTrigger.current = document.activeElement as HTMLElement;
    setCopyError(""); copyDialog.current?.showModal();
  };
  const closeMonthlyCopy = () => { if (!formBusyRef.current) { copyDialog.current?.close(); editorTrigger.current?.focus(); } };
  const copySelection = useMemo(() => monthlyCopySources(tasks, copySource), [tasks, copySource]);
  const copyTree = useMemo(() => buildTaskTree(copySelection, new Set(copySelection.map(task => task.id)), new Set()), [copySelection]);
  const copyMonthDelta = /^\d{4}-(0[1-9]|1[0-2])$/.test(copyTarget) && /^\d{4}-(0[1-9]|1[0-2])$/.test(copySource)
    ? (Number(copyTarget.slice(0, 4)) - Number(copySource.slice(0, 4))) * 12 + Number(copyTarget.slice(5)) - Number(copySource.slice(5)) : 0;
  const copyDatePreview = (value: string | null) => { if (!value) return "未設定"; try { return shiftCalendarMonths(value, copyMonthDelta).replaceAll("-", "/"); } catch { return "日付範囲外"; } };
  const submitMonthlyCopy = async (event: FormEvent) => {
    event.preventDefault(); if (!ownWorkspace || formBusyRef.current) return;
    setCopyError("");
    try {
      if (!copySelection.length) throw new Error("コピー元の月に、開始日が設定された月次タスクがありません。");
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(copyTarget) || copySource === copyTarget) throw new Error("コピー元とコピー先に異なる月を指定してください。");
      for (const task of copySelection) { if (task.start_date) shiftCalendarMonths(task.start_date, copyMonthDelta); if (task.end_date) shiftCalendarMonths(task.end_date, copyMonthDelta); }
      formBusyRef.current = true; setFormBusy(true);
      const { data, error: rpcError } = await createClient().rpc("copy_task_manager_month", { p_source_month: `${copySource}-01`, p_target_month: `${copyTarget}-01` });
      if (rpcError) {
        if (rpcError.code === "PGRST202" || rpcError.code === "42883") throw new Error("月次コピー用のSQLをSupabaseのSQL Editorで実行してください。");
        throw rpcError;
      }
      const result = data as { created: number; skipped: number };
      copyDialog.current?.close();
      setSearch(""); setFilter("all"); setProject(""); setTagFilter(""); setCollapsed(new Set());
      setRangeStart(addDays(`${copyTarget}-01`, -3)); setView("timeline");
      setNotice(`${copyTarget.replace("-", "年")}月へ${result.created}件コピーしました${result.skipped ? `（コピー済み${result.skipped}件はスキップ）` : ""}`);
      formBusyRef.current = false; setFormBusy(false);
      await load();
    } catch (e) { setCopyError(friendlyError(e)); }
    finally { formBusyRef.current = false; setFormBusy(false); }
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault(); if (!editor || (editor.task && !canEditTask(editor.task)) || readOnly || (!editor.task && !ownWorkspace) || formBusyRef.current) return;
    setFormError("");
    formBusyRef.current = true; setFormBusy(true);
    try {
      const input = validateTask({ ...draft, tags: normalizeTaskTags([...draft.tags, customTag]) });
      const excluded = descendantIds(taskRef.current, editor.id);
      if (input.parent_id && excluded.has(input.parent_id)) throw new Error("自分自身や子タスクを親にすることはできません。");
      let result: ManagedTask;
      const db = createClient();
      if (editor.task) {
        const { data, error: dbError } = await db.from(TABLE).update(ownWorkspace ? input : { title: input.title, project: input.project, status: input.status, priority: input.priority, start_date: input.start_date, end_date: input.end_date, start_time: input.start_time, end_time: input.end_time, all_day: input.all_day, notes: input.notes }).eq("id", editor.id).eq("updated_at", editor.task.updated_at).select(TASK_COLUMNS).maybeSingle();
        if (dbError) throw dbError;
        if (!data) throw new Error("別の画面で更新されています。入力内容を控えてから一覧を更新してください。");
        result = data as ManagedTask;
      } else {
        const { data, error: dbError } = await db.from(TABLE).insert({ id: editor.id, ...input }).select(TASK_COLUMNS).single();
        if (dbError) {
          if (dbError.code === "23505") throw new Error("登録が完了している可能性があります。画面を閉じて一覧を更新してください。");
          throw dbError;
        }
        result = data as ManagedTask;
      }
      generation.current++;
      install(editor.task ? taskRef.current.map(t => t.id === result.id ? result : t) : [...taskRef.current, result]);
      if (result.parent_id) setCollapsed(prev => { const next = new Set(prev); next.delete(result.parent_id!); return next; });
      setSearch(""); setFilter("all"); setProject(""); setTagFilter("");
      setNotice(editor.task ? "変更を保存しました" : input.parent_id ? "子タスクを追加しました" : "タスクを追加しました");
      dialog.current?.close(); setEditor(null); editorTrigger.current?.focus();
    } catch (e) { setFormError(friendlyError(e)); }
    finally { formBusyRef.current = false; setFormBusy(false); }
  };
  const openDelete = (task: ManagedTask) => {
    if (!ownWorkspace || formBusyRef.current || reorderBusyRef.current || busy.current.size || loading) return;
    const current = taskRef.current.find(row => row.id === task.id); if (!current) return;
    const ids = descendantIds(taskRef.current, task.id);
    setDeleteSelection({ task: current, targets: taskRef.current.filter(row => ids.has(row.id)) });
    setDeleteChildren(false); setDeleteError(""); setDeleteSetup(false); deleteDialog.current?.showModal();
  };
  const closeDelete = () => { if (!formBusyRef.current) { deleteDialog.current?.close(); setDeleteSelection(null); } };
  const deleteTask = async (event: FormEvent) => {
    event.preventDefault();
    if (!ownWorkspace || !deleteSelection || formBusyRef.current || (deleteSelection.targets.length > 1 && !deleteChildren)) return;
    formBusyRef.current = true; setFormBusy(true); setDeleteError("");
    generation.current++;
    try {
      let deleted: string[];
      if (deleteSelection.targets.length === 1) {
        const { data, error: dbError } = await createClient().from(TABLE).delete().eq("id", deleteSelection.task.id).eq("owner_id", space.owner_id).eq("updated_at", deleteSelection.task.updated_at).select("id");
        if (dbError) throw dbError;
        if (!data?.length) throw new Error("別の画面で更新・削除されています。一覧を更新して確認してください。");
        deleted = data.map(row => row.id);
      } else {
        const { data, error: dbError } = await createClient().rpc("delete_taskspace_task", { p_task_id: deleteSelection.task.id, p_expected: deleteSelection.targets.map(task => ({ id: task.id, updated_at: task.updated_at })) });
        if (dbError) throw dbError;
        deleted = (data as { deleted_ids: string[] }).deleted_ids;
      }
      const ids = new Set(deleted);
      install(taskRef.current.filter(task => !ids.has(task.id)));
      setCollapsed(current => new Set([...current].filter(id => !ids.has(id))));
      dialog.current?.close(); setEditor(null); deleteDialog.current?.close(); setDeleteSelection(null);
      setNotice(ids.size > 1 ? `タスクを子タスクと合わせて${ids.size}件削除しました` : "タスクを削除しました");
    } catch (e) {
      const missing = ["42883", "PGRST202"].includes((e as { code?: string }).code || "");
      setDeleteSetup(missing); setDeleteError(missing ? "削除機能用の追加SQLをSupabaseで実行してください。" : friendlyError(e));
    } finally { formBusyRef.current = false; setFormBusy(false); }
  };

  const projects = useMemo(() => [...new Set(tasks.map(t => t.project).filter(Boolean))].sort(), [tasks]);
  const availableTags = useMemo(() => [...new Set([...DEFAULT_TASK_TAGS, ...tasks.flatMap(t => t.tags || []), ...draft.tags])], [tasks, draft.tags]);
  const filterTags = useMemo(() => [...new Set([...DEFAULT_TASK_TAGS, ...tasks.flatMap(task => task.tags || []), ...(tagFilter.startsWith("tag:") ? [tagFilter.slice(4)] : [])])], [tasks, tagFilter]);
  const matches = useMemo(() => new Set(tasks.filter(t => {
    const term = search.trim().normalize("NFKC").toLocaleLowerCase("ja-JP");
    return (!hideCompleted || t.status !== "done") && (!term || `${t.title} ${t.project} ${t.notes} ${(t.tags || []).join(" ")}`.normalize("NFKC").toLocaleLowerCase("ja-JP").includes(term)) && (!project || t.project === project) && (!tagFilter || (tagFilter === "untagged" ? !t.tags?.length : t.tags?.includes(tagFilter.slice(4)))) && (filter === "all" || (filter === "active" ? t.status !== "done" : filter === "overdue" ? t.status !== "done" && Boolean(t.end_date && t.end_date < today) : t.status === filter));
  }).map(t => t.id)), [tasks, search, project, tagFilter, filter, today, hideCompleted]);
  const tree = useMemo(() => buildTaskTree(hideCompleted ? tasks.filter(task => task.status !== "done") : tasks, matches, search || filter !== "all" || project || tagFilter || hideCompleted ? new Set() : collapsed, sort), [tasks, matches, collapsed, sort, search, filter, project, tagFilter, hideCompleted]);
  const children = useMemo(() => {
    const map = new Map<string, ManagedTask[]>();
    for (const task of tasks) if (task.parent_id) map.set(task.parent_id, [...(map.get(task.parent_id) || []), task]);
    return map;
  }, [tasks]);
  const siblingOrder = useMemo(() => {
    const groups = new Map<string | null, ManagedTask[]>();
    for (const task of tasks) groups.set(task.parent_id, [...(groups.get(task.parent_id) || []), task]);
    for (const group of groups.values()) group.sort(compareTaskOrder);
    return groups;
  }, [tasks]);
  const moveRow = async (id: string, target: string, before: boolean) => {
    if (!ownWorkspace || id === target || reorderBusyRef.current || busy.current.size || formBusyRef.current || sort !== "manual") return;
    reorderBusyRef.current = true; setReorderBusy(true); setError(""); setRowDrag(null); setRowDrop(null);
    try {
      const { data, error: rpcError } = await createClient().rpc("move_task_manager_task", { p_task_id: id, p_target_id: target, p_before: before }).select(TASK_COLUMNS);
      if (rpcError) { if (rpcError.code === "PGRST202") throw new Error("並び順用の追加SQLをSupabaseで実行してください。"); throw rpcError; }
      const changed = new Map((data as ManagedTask[]).map(task => [task.id, task]));
      const known = new Set(taskRef.current.map(task => task.id));
      generation.current++;
      install([...taskRef.current.map(task => changed.get(task.id) || task), ...(data as ManagedTask[]).filter(task => !known.has(task.id))]);
      setNotice("並び順を保存しました");
    } catch (e) { setError(friendlyError(e)); }
    finally { reorderBusyRef.current = false; setReorderBusy(false); }
  };
  const moveAdjacent = (task: ManagedTask, direction: number) => {
    const siblings = taskRef.current.filter(value => value.parent_id === task.parent_id).sort(compareTaskOrder);
    const target = siblings[siblings.findIndex(value => value.id === task.id) + direction];
    if (target) void moveRow(task.id, target.id, direction < 0);
  };
  const rowDragOver = (event: React.DragEvent, task: ManagedTask) => {
    const moving = tasks.find(value => value.id === rowDrag);
    if (!ownWorkspace || !moving || moving.id === task.id || moving.parent_id !== task.parent_id || reorderBusy || saving.size || sort !== "manual") return;
    event.preventDefault(); event.dataTransfer.dropEffect = "move";
    const bounds = event.currentTarget.getBoundingClientRect();
    setRowDrop({ id: task.id, before: event.clientY < bounds.top + bounds.height / 2 });
  };
  const rowDropped = (event: React.DragEvent, task: ManagedTask) => {
    event.preventDefault(); if (!ownWorkspace) return; const id = event.dataTransfer.getData("application/x-taskspace-task") || rowDrag;
    const moving = tasks.find(value => value.id === id);
    const bounds = event.currentTarget.getBoundingClientRect();
    if (id && moving && moving.parent_id === task.parent_id) void moveRow(id, task.id, event.clientY < bounds.top + bounds.height / 2);
    setRowDrag(null); setRowDrop(null);
  };
  const rowStyle = (task: ManagedTask, depth: number) => `${depth ? s.childRow : s.rootRow} ${rowDrag === task.id ? s.rowDragging : ""} ${(children.get(task.id)?.length || 0) > 0 ? s.parentRow : ""} ${rowDrop?.id === task.id ? rowDrop.before ? s.dropBefore : s.dropAfter : ""}`;
  const toggleCollapse = (id: string) => setCollapsed(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const hiddenChildren = (id: string) => collapsed.has(id) && !hideCompleted && !search && filter === "all" && !project && !tagFilter;
  const excludedParents = editor ? descendantIds(tasks, editor.id) : new Set<string>();
  const parentOptions = tasks.filter(t => !excludedParents.has(t.id));
  const days = Array.from({ length: rangeDays }, (_, i) => addDays(rangeStart, i));
  const todayIndex = dayNumber(today) - dayNumber(rangeStart);
  const scheduledRows = tree;

  const beginDrag = (event: ReactPointerEvent<HTMLButtonElement>, task: ManagedTask, mode: DragMode) => {
    if (event.button !== 0 || busy.current.has(task.id) || loading || editor || event.isPrimary === false) return;
    event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId);
    const next = { task, mode, x: event.clientX, delta: 0, pointerId: event.pointerId };
    dragRef.current = next; setDrag(next);
  };
  const updateDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const current = dragRef.current; if (!current || event.pointerId !== current.pointerId) return;
    const next = { ...current, delta: Math.round((event.clientX - current.x) / cellWidth) };
    dragRef.current = next; setDrag(next);
  };
  const endDrag = (event: ReactPointerEvent<HTMLButtonElement>, cancelled = false) => {
    const current = dragRef.current; if (!current || event.pointerId !== current.pointerId) return;
    dragRef.current = null; setDrag(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (cancelled) return;
    if (current.delta === 0) { if (current.mode === "move") openEditor(current.task); return; }
    try { void savePatch(current.task.id, moveTaskDates(current.task, current.delta, current.mode)); }
    catch (e) { setError(friendlyError(e)); }
  };
  const loseCapture = () => { dragRef.current = null; setDrag(null); };
  const keyboardMove = (event: React.KeyboardEvent<HTMLButtonElement>, task: ManagedTask, mode: DragMode) => {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      try { void savePatch(task.id, moveTaskDates(task, event.key === "ArrowLeft" ? -1 : 1, mode)); }
      catch (e) { setError(friendlyError(e)); }
    } else if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openEditor(task); }
  };

  const editorReadOnly = editor?.task ? !canEditTask(editor.task) : readOnly;

  const renderName = (task: ManagedTask, depth: number, context: boolean) => {
    const kids = children.get(task.id) || [];
    const doneKids = kids.filter(t => t.status === "done").length;
    const siblings = siblingOrder.get(task.parent_id) || [];
    const index = siblings.findIndex(value => value.id === task.id);
    const orderDisabled = !ownWorkspace || sort !== "manual" || loading || reorderBusy || saving.size > 0 || formBusy;
    const startRowDrag = (event: React.DragEvent) => {
      const target = event.target as HTMLElement;
      if (orderDisabled || target.closest('select,input,textarea') || (target.closest('button') && !target.closest(`.${s.rowGrip},.${s.nameButton}`))) { event.preventDefault(); return; }
      event.dataTransfer.setData("application/x-taskspace-task", task.id);
      event.dataTransfer.effectAllowed = "move"; setRowDrag(task.id);
    };
    return <div draggable={!orderDisabled} onDragStart={startRowDrag} onDragEnd={() => { setRowDrag(null); setRowDrop(null); }} className={`${s.taskName} ${context ? s.context : ""} ${kids.length ? s.parentName : ""} ${depth ? s.childName : ""}`} style={{ paddingLeft: 10 + Math.min(depth, 8) * 26 }}>
      {view !== "vertical" && view !== "weekly" && <div className={s.rowOrder}><button type="button" className={s.rowGrip} draggable={!orderDisabled} disabled={orderDisabled} aria-label={`${task.title}の行をドラッグして並べ替え`} title={sort === "manual" ? "ドラッグして行を並べ替え" : "並び順を「手動順」にするとドラッグできます"} onDragStart={startRowDrag} onDragEnd={() => { setRowDrag(null); setRowDrop(null); }}><GripVertical size={13} /></button><span className={s.rowArrows}><button type="button" disabled={orderDisabled || index === 0} aria-label={`${task.title}を上へ移動`} onClick={() => moveAdjacent(task, -1)}><ArrowUp size={10} /></button><button type="button" disabled={orderDisabled || index === siblings.length - 1} aria-label={`${task.title}を下へ移動`} onClick={() => moveAdjacent(task, 1)}><ArrowDown size={10} /></button></span></div>}
      <button type="button" className={s.disclosure} disabled={!kids.length} onClick={() => toggleCollapse(task.id)} aria-label={`${task.title}の子タスクを${hiddenChildren(task.id) ? "展開" : "折りたたみ"}`} aria-expanded={kids.length ? !hiddenChildren(task.id) : undefined}>{kids.length ? hiddenChildren(task.id) ? <ChevronRight size={14} /> : <ChevronDown size={14} /> : depth ? <CornerDownRight size={13} /> : <span />}</button>
      <button type="button" className={`${s.checkButton} ${task.status === "done" ? s.checked : ""}`} disabled={!canEditTask(task) || saving.has(task.id)} aria-label={`${task.title}を${task.status === "done" ? "未着手" : "完了"}にする`} onClick={() => void savePatch(task.id, { status: task.status === "done" ? "todo" : "done" })}>{task.status === "done" ? <Check size={12} /> : <Circle size={14} />}</button>
      <button type="button" className={`${s.nameButton} ${task.status === "done" ? s.strike : ""}`} onClick={() => openEditor(task)} title={task.title}>{task.title}</button>
      {context && <span className={s.filterContext} title="絞り込み対象の子タスクの親を参考表示しています">参考</span>}
      {view !== "table" && <select className={`${s.status} ${s.timelineStatus} ${statusClass(task.status)}`} aria-label={`${task.title}のステータス`} value={task.status} disabled={!canEditTask(task) || saving.has(task.id)} onChange={e => void savePatch(task.id, { status: e.target.value as TaskStatus })}>{Object.entries(TASK_STATUSES).map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select>}
      {view !== "table" && Boolean(task.tags?.length) && <span className={s.compactTags} title={task.tags.join("・")}>{task.tags[0]}{task.tags.length > 1 ? ` +${task.tags.length - 1}` : ""}</span>}
      {kids.length > 0 && <span className={s.childProgress} title={`子タスク ${kids.length}件中${doneKids}件完了`}><GitBranch size={11} />{doneKids}/{kids.length}</span>}
      <button type="button" className={s.addChild} disabled={!ownWorkspace} onClick={() => openEditor(null, task)} aria-label={`${task.title}に子タスクを追加`}><Plus size={14} /></button>{ownWorkspace && <button type="button" className={s.deleteTaskButton} disabled={saving.has(task.id) || formBusy || reorderBusy} onClick={() => openDelete(task)} aria-label={`${task.title}を削除`}><Trash2 size={13} /></button>}
    </div>;
  };

  return <main className={s.page}>
    <aside className={s.sidebar}><Link href="/task-manager" className={s.brand}><span><ListTodo size={20} /></span>TaskSpace<span className={s.brandDot}>.</span></Link><div className={s.workspaceLabel}>PERSONAL WORKSPACE</div><button className={s.navActive} onClick={() => { setFilter("all"); setHideCompleted(false); setSearch(""); setProject(""); setTagFilter(""); }}><LayoutList size={16} />すべてのタスク<span>{tasks.length}</span></button><button className={s.navItem} onClick={() => setFilter("active")}><Circle size={15} />未完了</button><button className={s.navItem} onClick={() => setFilter("overdue")}><CalendarDays size={15} />期限超過</button>{isAdmin && <><Link href="/admin/negotiations" className={s.navItem}><Handshake size={16} />商談進捗</Link><Link href="/admin/masters" className={s.navItem}><Database size={16} />原料・仕入先マスタ</Link></>}<Link href="/task-manager/calendar" className={s.navItem}><CalendarDays size={16} />Googleカレンダー</Link><div className={s.sidebarNote}><GitBranch size={17} /><p>大きな目標を、<br />小さな一歩に。</p><span>親子タスクで、やることを整理。</span></div><div className={s.sidebarBottom}>{isAdmin && <><Link href="/admin/taskspace">ユーザー・共有権限</Link></>}<button type="button" onClick={async () => { await createClient().auth.signOut(); router.replace("/taskspace/login"); router.refresh(); }}>ログアウト</button><span>既存のイベント用タスクとは別管理</span></div></aside>
    <div className={s.content}><header className={s.topbar}><span>{ownWorkspace ? "プライベート" : "共有"} <span>/</span> タスク管理</span><span className={s.syncState}>{saving.size || formBusy || reorderBusy ? "保存中…" : connected ? "Supabaseに保存" : "接続待ち"}<span className={connected ? s.liveDot : s.offDot} /></span></header>
    <div className={s.main}><div className={s.heading}><div><p className={s.eyebrow}>MAKE ROOM FOR WHAT MATTERS</p><h1>タスクと、その先へ<span>。</span></h1><p className={s.subtitle}>一覧で整理。タイムラインで、見通しを。</p></div><div className={s.headingActions}><button type="button" className={s.secondary} disabled={!ownWorkspace || !connected || loading || saving.size > 0 || formBusy} onClick={openMonthlyCopy}><Copy size={15} />月次一括コピー</button><button type="button" className={s.primary} disabled={!ownWorkspace || !connected || loading} onClick={() => openEditor()}><Plus size={17} />新規タスク</button></div></div>
    <div className={s.workspacePicker}><Link href="/task-manager/calendar" className={s.mobileNav}>Googleカレンダー</Link><label>表示するタスク <select aria-label="表示するタスク" value={space.owner_id} disabled={saving.size > 0 || formBusy || reorderBusy} onChange={e => router.push(`/task-manager?workspace=${e.target.value}`)}>{spaces.map(item => <option key={item.owner_id} value={item.owner_id}>{item.name}{item.own ? "" : " の共有タスク"}</option>)}</select></label>{!ownWorkspace && <span>{readOnly ? "閲覧のみ" : "編集可"} · 許可タグ：{space.tags.join("・")}</span>}{isAdmin && <><Link href="/admin/taskspace">ユーザー・共有権限</Link><Link href="/admin/negotiations" className={s.mobileNav}>商談進捗</Link><Link href="/admin/masters" className={s.mobileNav}>原料・仕入先マスタ</Link></>}</div>
    <section className={s.quickFilters} aria-label="タスクの絞り込み">
      <div className={s.quickFilterRow}><span className={s.quickFilterLabel}>ステータス</span><div className={s.quickFilterChoices} role="group" aria-label="ステータスで絞り込み">{[["all", "すべて"], ...Object.entries(TASK_STATUSES), ["active", "未完了"], ["overdue", "期限超過"]].map(([key, text]) => <button type="button" key={key} className={s.filterPill} aria-pressed={filter === key} onClick={() => setFilter(key)}>{text}</button>)}<label className={s.hideCompleted}><input type="checkbox" checked={hideCompleted} onChange={e => setHideCompleted(e.target.checked)} />完了済みを非表示</label></div></div>
      <div className={s.quickFilterRow}><span className={s.quickFilterLabel}>タグ</span><div className={s.quickFilterChoices} role="group" aria-label="タグで絞り込み"><button type="button" className={s.filterPill} aria-pressed={!tagFilter} onClick={() => setTagFilter("")}>すべて</button>{filterTags.map(tag => <button type="button" key={tag} className={s.filterPill} aria-pressed={tagFilter === `tag:${tag}`} onClick={() => setTagFilter(`tag:${tag}`)}>{tag}</button>)}<button type="button" className={s.filterPill} aria-pressed={tagFilter === "untagged"} onClick={() => setTagFilter("untagged")}>タグ未設定</button></div></div>
      {(hideCompleted || filter !== "all" || tagFilter || project || search) && <button type="button" className={s.clearFilters} onClick={() => { setFilter("all"); setHideCompleted(false); setTagFilter(""); setProject(""); setSearch(""); }}><X size={12} />絞り込みを解除</button>}
    </section>
    {error && <div className={s.error} role="alert">{error}<a href={error.includes("時間管理しない") ? UNTIMED_SQL_URL : (error.includes("時間帯") || error.includes("並び順")) ? TIME_SQL_URL : error.includes("タグ") ? TAG_SQL_URL : SQL_URL} target="_blank" rel="noopener noreferrer">初期設定SQLを開く</a></div>}
    <section className={s.workspace} aria-label="タスクデータベース"><div className={s.viewbar}><div className={s.tabs} role="group" aria-label="表示切り替え"><button aria-pressed={view === "table"} className={view === "table" ? s.activeTab : ""} onClick={() => setView("table")}><LayoutList size={16} />データベース</button><button aria-pressed={view === "kanban"} className={view === "kanban" ? s.activeTab : ""} onClick={() => setView("kanban")}><LayoutList size={16} />カンバン</button><button aria-pressed={view === "timeline"} className={view === "timeline" ? s.activeTab : ""} onClick={() => setView("timeline")}><CalendarDays size={16} />タイムライン</button><button aria-pressed={view === "vertical"} className={view === "vertical" ? s.activeTab : ""} onClick={() => setView("vertical")}><CalendarDays size={16} />日次バーチカル</button><button aria-pressed={view === "weekly"} className={view === "weekly" ? s.activeTab : ""} onClick={() => setView("weekly")}><CalendarDays size={16} />週間バーチカル</button></div><button className={s.refresh} onClick={() => void load()} disabled={loading || saving.size > 0 || formBusy}><RefreshCw size={14} />更新</button></div>
    <div className={s.toolbar}><label className={s.search}><Search size={15} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="タスク・プロジェクトを検索" aria-label="タスク・プロジェクト・メモを検索" /></label><div className={s.filters}><SlidersHorizontal size={14} /><select aria-label="プロジェクトで絞り込み" value={project} onChange={e => setProject(e.target.value)}><option value="">すべてのプロジェクト</option>{projects.map(p => <option key={p}>{p}</option>)}</select>{view !== "kanban" && <select aria-label="並び順" value={sort} onChange={e => setSort(e.target.value as typeof sort)}><option value="manual">手動順</option><option value="date">開始日順</option><option value="priority">優先度順</option></select>}</div></div>
    {loading ? <div className={s.empty}><RefreshCw size={25} /><h2>タスクを読み込んでいます</h2></div> : tree.length === 0 && view !== "vertical" && view !== "weekly" && view !== "kanban" ? <div className={s.empty}><span className={s.emptyIcon}><ListTodo size={30} /></span><h2>{!connected ? "ワークスペースの接続待ちです" : tasks.length ? "条件に合うタスクがありません" : "最初の一歩を、ここから。"}</h2><p>{!connected ? "上のメッセージを確認して、設定後に更新してください。" : tasks.length ? "検索条件やフィルターを変更してください。" : "タスクを追加して、必要なら子タスクへ分解しましょう。"}</p>{connected && <button className={s.secondary} onClick={() => tasks.length ? (setSearch(""), setProject(""), setTagFilter(""), setFilter("all"), setHideCompleted(false)) : openEditor()}>{tasks.length ? "絞り込みを解除" : "タスクを追加する"}<Plus size={15} /></button>}</div> : view === "kanban" ? <KanbanBoard tasks={tasks} matches={matches} workspaceId={space.owner_id} ownWorkspace={ownWorkspace} canEditTask={canEditTask} disabled={loading || saving.size > 0 || formBusy || reorderBusy} saving={saving} onTaskSaved={task => { generation.current++; install(taskRef.current.map(current => current.id === task.id ? task : current)); }} onBusy={value => { reorderBusyRef.current = value; setReorderBusy(value); if (value) generation.current++; }} onEdit={task => openEditor(task)} onDelete={ownWorkspace ? openDelete : undefined} onNew={patch => { if (!ownWorkspace || !connected || loading || formBusyRef.current || reorderBusyRef.current) return; openEditor(); setDraft(current => ({ ...current, ...patch })); }} onPatch={savePatch} /> : view === "table" ? <div className={s.tableScroll}><table className={s.table}><thead><tr><th>タスク名 <span>{matches.size}</span></th><th>ステータス</th><th>優先度</th><th>タグ</th><th>開始日</th><th>終了日</th><th>プロジェクト</th><th><span className={s.srOnly}>詳細</span></th></tr></thead><tbody>{tree.map(({ task, depth, context }) => <tr key={task.id} onDragOver={e => rowDragOver(e, task)} onDrop={e => rowDropped(e, task)} aria-busy={saving.has(task.id) || reorderBusy} className={`${rowStyle(task, depth)} ${task.end_date && task.end_date < today && task.status !== "done" ? s.overdueRow : ""}`}><td>{renderName(task, depth, context)}</td><td><select className={`${s.status} ${statusClass(task.status)}`} aria-label={`${task.title}のステータス`} value={task.status} disabled={!canEditTask(task) || saving.has(task.id)} onChange={e => void savePatch(task.id, { status: e.target.value as TaskStatus })}>{Object.entries(TASK_STATUSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></td><td><select className={`${s.priority} ${s[task.priority]}`} aria-label={`${task.title}の優先度`} value={task.priority} disabled={!canEditTask(task) || saving.has(task.id)} onChange={e => void savePatch(task.id, { priority: e.target.value as TaskPriority })}>{Object.entries(TASK_PRIORITIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></td><td><button className={s.tagCell} aria-label={`${task.title}のタグを編集`} onClick={() => openEditor(task)}>{task.tags?.length ? task.tags.map(tag => <span className={s.tagChip} key={tag} title={tag}>{tag}</span>) : <span className={s.noTags}>未設定</span>}</button></td><td><button className={s.dateCell} onClick={() => openEditor(task)}>{task.start_date?.replaceAll("-", "/") || "日付を設定"}</button></td><td><button className={s.dateCell} onClick={() => openEditor(task)}>{task.end_date?.replaceAll("-", "/") || "—"}</button></td><td><InlineText value={task.project} label={`${task.title}のプロジェクト`} placeholder="未分類" disabled={!canEditTask(task) || saving.has(task.id)} onSave={value => void savePatch(task.id, { project: value })} /></td><td><button className={s.detailButton} aria-label={`${task.title}の詳細を開く`} onClick={() => openEditor(task)}><ArrowRight size={15} /></button></td></tr>)}</tbody></table></div> : (view === "vertical" || view === "weekly") ? <DailyVertical calendarEvents={googleCalendar.events.filter(event => !event.source_task_id || matches.has(event.source_task_id))} calendarError={googleCalendar.error} canEdit={canEditTask} readOnly={readOnly} canCreate={ownWorkspace} mode={view === "weekly" ? "week" : "day"} tasks={tasks.filter(task => matches.has(task.id))} date={verticalDate} onDate={setVerticalDate} onEdit={task => openEditor(task)} onNew={day => { if (day) setVerticalDate(day); openEditor(null, null, day || verticalDate); }} onSave={savePatch} saving={saving} /> : <>
    <div className={s.timelineToolbar}><div><button aria-label="前の期間" onClick={() => setRangeStart(addDays(rangeStart, -Math.floor(rangeDays / 2)))}><ChevronRight className={s.flip} size={16} /></button><strong>{rangeStart.replaceAll("-", "/")} <span>—</span> {addDays(rangeStart, rangeDays - 1).replaceAll("-", "/")}</strong><button aria-label="次の期間" onClick={() => setRangeStart(addDays(rangeStart, Math.floor(rangeDays / 2)))}><ChevronRight size={16} /></button><button onClick={() => setRangeStart(addDays(today, -7))}>今日</button></div><select aria-label="タイムラインの表示幅" value={zoom} onChange={e => setZoom(e.target.value as typeof zoom)}><option value="week">週 · 4週間</option><option value="month">月 · 8週間</option><option value="quarter">四半期 · 16週間</option></select></div>
    <div className={s.timelineScroll}><div className={s.timeline} style={{ "--day-width": `${cellWidth}px`, "--chart-width": `${rangeDays * cellWidth}px` } as CSSProperties}><div className={s.timelineHeader}><div className={s.stickyLabel}>タスク / 子タスク</div><div className={s.days}>{days.map(day => <div key={day} className={`${s.day} ${new Date(`${day}T00:00:00Z`).getUTCDay() % 6 === 0 ? s.weekend : ""} ${day === today ? s.today : ""}`} style={{ width: cellWidth }}>{day.endsWith("-01") || day === rangeStart ? <span>{Number(day.slice(5, 7))}月</span> : <span />}{cellWidth >= 30 ? <strong>{Number(day.slice(8))}</strong> : Number(day.slice(8)) % 7 === 1 ? <strong>{Number(day.slice(8))}</strong> : null}</div>)}</div></div>
    {scheduledRows.map(({ task, depth, context }) => {
      let current = task;
      if (drag?.task.id === task.id) { try { current = { ...task, ...moveTaskDates(task, drag.delta, drag.mode) }; } catch { /* Keep last valid dates. */ } }
      const span = timelineSpan(current, rangeStart, rangeDays);
      return <div className={`${s.timelineRow} ${rowStyle(task, depth)}`} key={task.id} onDragOver={e => rowDragOver(e, task)} onDrop={e => rowDropped(e, task)}><div className={s.stickyLabel}>{renderName(task, depth, context)}</div><div className={s.track}>{todayIndex >= 0 && todayIndex < rangeDays && <div className={s.todayLine} style={{ left: (todayIndex + 0.5) * cellWidth }} />}{span ? <TimelineBar task={task} display={current} span={span} cellWidth={cellWidth} moving={drag?.task.id === task.id} disabled={!canEditTask(task) || saving.has(task.id)} onBegin={beginDrag} onMove={updateDrag} onEnd={endDrag} onLost={loseCapture} onKeyboard={keyboardMove} /> : !task.start_date ? <button className={s.outOfRange} onClick={() => openEditor(task)}>日程未設定 · 日程を設定 <CalendarDays size={12} /></button> : <button className={s.outOfRange} onClick={() => setRangeStart(addDays(task.start_date!, -3))}>表示期間外 · 日程へ移動 <ArrowRight size={12} /></button>}</div></div>;
    })}{scheduledRows.length === 0 && <div className={s.noSchedule}>日程を設定したタスクがここに表示されます。</div>}</div></div>
    <div className={s.timelineHint}>左のタスク名または⠿を上下にドラッグして並べ替え（手動順）。親は子タスクごと移動します。バーのドラッグは日程変更です。</div>

    </>}
    {ownWorkspace && connected && !loading && tree.length > 0 && <button className={s.addRow} onClick={() => openEditor()}><Plus size={15} />新規タスクを追加</button>}
    <div className={s.workspaceFooter}><span>{matches.size}件{tasks.some(t => t.parent_id) ? " · 子タスクを含む" : ""}</span><span>DBとタイムラインは同じデータに同期</span></div></section>
    <footer className={s.footer}>TaskSpace <span>自分のペースで、ひとつずつ。</span></footer></div></div>

    <dialog ref={dialog} className={s.dialog} aria-labelledby="task-editor-title" onCancel={event => { if (formBusyRef.current) event.preventDefault(); else setEditor(null); }}>
      <form onSubmit={submit}><header className={s.editorHeader}><div><p className={s.eyebrow}>{draft.parent_id ? "SUBTASK DETAILS" : "TASK DETAILS"}</p><h2 id="task-editor-title">{editor?.task ? editorReadOnly ? "タスクの詳細" : "タスクを編集" : draft.parent_id ? "子タスクを追加" : "新しいタスク"}</h2>{editor?.task && ownWorkspace && <Link href={`/task-manager/calendar?task=${editor.task.id}`}>Googleカレンダーの予定設定</Link>}</div><button type="button" aria-label="閉じる" disabled={formBusy} onClick={closeEditor}><X size={20} /></button></header>
      <div className={s.editorBody}><label className={s.field}>タスク名 <span>必須</span><input autoFocus required maxLength={200} value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} disabled={editorReadOnly || formBusy} placeholder="次の一歩を書いてみましょう" /></label>
      <fieldset className={s.tagEditor} disabled={!ownWorkspace || editorReadOnly || formBusy}><legend>タグ <span>複数選択できます</span></legend><div className={s.tagChoices}>{availableTags.map(tag => <button type="button" key={tag} aria-pressed={draft.tags.includes(tag)} onClick={() => toggleTag(tag)} title={tag}>{draft.tags.includes(tag) && <Check size={12} />}{tag}</button>)}</div><div className={s.customTag}><input value={customTag} onChange={e => setCustomTag(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); addCustomTag(); } }} maxLength={60} aria-label="新しいタグ名" placeholder="新しいタグ名（例：仕事・経理）" /><button type="button" disabled={!customTag.trim()} onClick={addCustomTag}><Plus size={13} />追加</button></div><p className={s.tagHelp}>タグは各30文字・1タスク12個まで。月次・週次・日次は分類用です。</p>{tagError && <p className={s.formError} role="alert">{tagError}</p>}</fieldset>
      <div className={s.formGrid}><label className={s.field}>ステータス<select disabled={editorReadOnly || formBusy} value={draft.status} onChange={e => setDraft({ ...draft, status: e.target.value as TaskStatus })}>{Object.entries(TASK_STATUSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label><label className={s.field}>優先度<select disabled={editorReadOnly || formBusy} value={draft.priority} onChange={e => setDraft({ ...draft, priority: e.target.value as TaskPriority })}>{Object.entries(TASK_PRIORITIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label></div>
      <div className={s.formGrid}><label className={s.field}>開始日<input type="date" min="2000-01-01" max="2100-12-31" disabled={editorReadOnly || formBusy} value={draft.start_date || ""} onChange={e => setDraft({ ...draft, start_date: e.target.value || null, end_date: draft.end_date || e.target.value || null })} /></label><label className={s.field}>終了日<input type="date" min={draft.start_date || "2000-01-01"} max="2100-12-31" disabled={editorReadOnly || formBusy} value={draft.end_date || ""} onChange={e => setDraft({ ...draft, end_date: e.target.value || null, start_date: draft.start_date || e.target.value || null })} /></label></div><button type="button" className={s.clearDates} disabled={editorReadOnly || formBusy} onClick={() => setDraft({ ...draft, start_date: null, end_date: null })}>日程を未設定にする</button>
      <label className={s.untimedCheck}><input type="checkbox" checked={draft.all_day} disabled={editorReadOnly || formBusy} onChange={e => setDraft({ ...draft, all_day: e.target.checked })} />時間管理しない</label>
      <div className={s.formGrid}><label className={s.field}>開始時刻<input type="time" required disabled={draft.all_day || editorReadOnly || formBusy} value={draft.start_time} onChange={e => setDraft({ ...draft, start_time: e.target.value })} /></label><label className={s.field}>終了時刻<input type="time" required disabled={draft.all_day || editorReadOnly || formBusy} value={draft.end_time} onChange={e => setDraft({ ...draft, end_time: e.target.value })} /></label></div><p className={s.tagHelp}>日本時間・同日内の時間帯。複数日にまたがるタスクは、バーチカル上部の期間バーに表示します。</p>
      <label className={s.field}>プロジェクト<input list="task-manager-projects" maxLength={100} value={draft.project} disabled={editorReadOnly || formBusy} onChange={e => setDraft({ ...draft, project: e.target.value })} placeholder="例：Webサイト制作" /></label><datalist id="task-manager-projects">{projects.map(p => <option key={p}>{p}</option>)}</datalist>
      <label className={s.field}>親タスク<select disabled={!ownWorkspace || editorReadOnly || formBusy} value={draft.parent_id || ""} onChange={e => setDraft({ ...draft, parent_id: e.target.value || null })}><option value="">なし（独立したタスク）</option>{parentOptions.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}</select></label>
      <label className={s.field}>メモ<textarea rows={4} maxLength={10000} disabled={editorReadOnly || formBusy} value={draft.notes} onChange={e => setDraft({ ...draft, notes: e.target.value })} placeholder="進め方、参考リンク、気づいたこと…" /></label>
      {editor?.task && <div className={s.childSection}><h3><GitBranch size={15} />子タスク <span>{(children.get(editor.id) || []).filter(t => t.status === "done").length} / {(children.get(editor.id) || []).length} 完了</span></h3>{(children.get(editor.id) || []).map(child => <button type="button" key={child.id} disabled={editorReadOnly || formBusy} onClick={() => openEditor(child)}><span className={`${s.miniStatus} ${statusClass(child.status)}`}>{TASK_STATUSES[child.status]}</span>{child.title}<ChevronRight size={14} /></button>)}<button type="button" className={s.childAdd} disabled={!ownWorkspace || editorReadOnly || formBusy} onClick={() => openEditor(null, editor.task)}><Plus size={14} />子タスクに分解する</button></div>}
      {formError && <p className={s.formError} role="alert">{formError}</p>}
      </div><footer className={s.editorFooter}>{editor?.task && <button type="button" className={s.delete} disabled={!ownWorkspace || editorReadOnly || formBusy} onClick={() => openDelete(editor.task!)}><Trash2 size={14} />削除</button>}<div><button type="button" className={s.secondary} disabled={formBusy} onClick={closeEditor}>キャンセル</button><button type="submit" className={s.primary} disabled={editorReadOnly || formBusy}>{formBusy ? "保存中…" : "保存する"}</button></div></footer></form>
    </dialog>
    <dialog ref={deleteDialog} className={s.dialog} aria-labelledby="delete-task-title" onCancel={event => { if (formBusyRef.current) event.preventDefault(); else setDeleteSelection(null); }}>
      <form onSubmit={deleteTask}><header className={s.editorHeader}><div><p className={s.eyebrow}>DELETE TASK</p><h2 id="delete-task-title">タスクを削除</h2></div><button type="button" aria-label="削除確認を閉じる" disabled={formBusy} onClick={closeDelete}><X size={20} /></button></header>
      <div className={s.editorBody}><p className={s.deleteDescription}>「{deleteSelection?.task.title}」を削除します。この操作は取り消せません。</p>
      {deleteSelection && deleteSelection.targets.length > 1 && <><p className={s.deleteDescription}>子タスクが{deleteSelection.targets.length - 1}件あります。</p><ul className={s.deleteTargets}>{deleteSelection.targets.filter(task => task.id !== deleteSelection.task.id).map(task => <li key={task.id}>{task.title}</li>)}</ul><label className={s.deleteTreeCheck}><input type="checkbox" checked={deleteChildren} disabled={formBusy} onChange={e => setDeleteChildren(e.target.checked)} />子タスク{deleteSelection.targets.length - 1}件もまとめて削除する</label></>}
      {deleteError && <p className={s.formError} role="alert">{deleteError}{deleteSetup && <a href="https://github.com/takahiroishioka/event_app/blob/main/supabase/migrations/20261222110000_taskspace_delete_tasks.sql" target="_blank" rel="noreferrer">削除用SQLを開く</a>}</p>}</div>
      <footer className={s.editorFooter}><div><button type="button" className={s.secondary} disabled={formBusy} onClick={closeDelete}>キャンセル</button><button type="submit" className={s.dangerButton} disabled={formBusy || !deleteSelection || (deleteSelection.targets.length > 1 && !deleteChildren)}>{formBusy ? "削除中…" : deleteSelection && deleteSelection.targets.length > 1 ? `${deleteSelection.targets.length}件を削除する` : "削除する"}</button></div></footer></form>
    </dialog>
    <dialog ref={copyDialog} className={s.dialog} aria-labelledby="monthly-copy-title" onCancel={event => { if (formBusyRef.current) event.preventDefault(); }}><form onSubmit={submitMonthlyCopy}>
      <header className={s.editorHeader}><div><p className={s.eyebrow}>PLAN THE NEXT MONTH</p><h2 id="monthly-copy-title">月次タスクを一括コピー</h2></div><button type="button" aria-label="月次コピーを閉じる" disabled={readOnly || formBusy} onClick={closeMonthlyCopy}><X size={20} /></button></header>
      <div className={s.editorBody}><p className={s.copyIntro}>「月次」タグのあるタスクと、その子タスクをまとめてコピーします。元のタスクは残ります。</p><div className={s.formGrid}><label className={s.field}>コピー元の月<input type="month" min="2000-01" max="2100-12" required value={copySource} disabled={readOnly || formBusy} onChange={e => setCopySource(e.target.value)} /></label><label className={s.field}>コピー先の月<input type="month" min="2000-01" max="2100-12" required value={copyTarget} disabled={readOnly || formBusy} onChange={e => setCopyTarget(e.target.value)} /></label></div>
      <div className={s.copyRules}><span><Check size={13} />親子関係・タグ・優先度・メモを引き継ぐ</span><span><Check size={13} />ステータスはすべて「未着手」にする</span><span><Check size={13} />日付を月数分移動し、存在しない日は月末に合わせる</span><span><Check size={13} />同じタスクを同じ月にコピー済みならスキップ</span></div>
      <div className={s.copyPreview}><h3>対象 {copySelection.length}件 <span>子タスクを含む</span></h3><p>コピー元の月に開始日がある月次タスクが対象です。開始日未設定の親タスクは対象外です。</p>{copyTree.length ? <ul>{copyTree.map(({ task, depth }) => <li key={task.id} style={{ paddingLeft: 12 + Math.min(depth, 8) * 15 }}><span>{depth > 0 && <GitBranch size={11} />}{task.title}</span><small>{copyDatePreview(task.start_date)} → {copyDatePreview(task.end_date)}</small></li>)}</ul> : <div className={s.copyEmpty}>対象の月次タスクがありません。</div>}</div>
      {copyError && <div className={s.formError} role="alert">{copyError}<a href={COPY_SQL_URL} target="_blank" rel="noopener noreferrer">月次コピー用SQLを開く</a></div>}</div>
      <footer className={s.editorFooter}><div><button type="button" className={s.secondary} disabled={readOnly || formBusy} onClick={closeMonthlyCopy}>キャンセル</button><button type="submit" className={s.primary} disabled={formBusy || !copySelection.length || !copyTarget || copySource === copyTarget}>{formBusy ? "コピー中…" : `${copySelection.length}件をコピー`}</button></div></footer>
    </form></dialog>
    {notice && <div className={s.toast} role="status"><Check size={16} />{notice}</div>}
  </main>;
}

function TimelineBar({ task, display, span, cellWidth, moving, disabled, onBegin, onMove, onEnd, onLost, onKeyboard }: {
  task: ManagedTask; display: ManagedTask; span: NonNullable<ReturnType<typeof timelineSpan>>; cellWidth: number; moving: boolean; disabled: boolean;
  onBegin: (event: ReactPointerEvent<HTMLButtonElement>, task: ManagedTask, mode: DragMode) => void;
  onMove: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onEnd: (event: ReactPointerEvent<HTMLButtonElement>, cancelled?: boolean) => void;
  onLost: () => void;
  onKeyboard: (event: React.KeyboardEvent<HTMLButtonElement>, task: ManagedTask, mode: DragMode) => void;
}) {
  return <div className={`${s.bar} ${statusClass(task.status)} ${moving ? s.dragging : ""}`} style={{ left: span.left * cellWidth + 3, width: Math.max(span.width * cellWidth - 6, 10) }}>
    <button className={s.barBody} disabled={disabled} onPointerDown={e => onBegin(e, task, "move")} onPointerMove={onMove} onPointerUp={e => onEnd(e)} onPointerCancel={e => onEnd(e, true)} onLostPointerCapture={onLost} onKeyDown={e => onKeyboard(e, task, "move")} aria-label={`${task.title}：${display.start_date}〜${display.end_date}。左右キーで1日移動、Enterで編集`} title={`${task.title} · ${display.start_date} → ${display.end_date}`}>{span.clippedStart ? "‹ " : ""}{task.title}{span.clippedEnd ? " ›" : ""}</button>
    {!span.clippedStart && <button className={`${s.handle} ${s.handleStart}`} disabled={disabled} onPointerDown={e => onBegin(e, task, "start")} onPointerMove={onMove} onPointerUp={e => onEnd(e)} onPointerCancel={e => onEnd(e, true)} onLostPointerCapture={onLost} onKeyDown={e => onKeyboard(e, task, "start")} aria-label={`${task.title}の開始日を変更`} />}
    {!span.clippedEnd && <button className={`${s.handle} ${s.handleEnd}`} disabled={disabled} onPointerDown={e => onBegin(e, task, "end")} onPointerMove={onMove} onPointerUp={e => onEnd(e)} onPointerCancel={e => onEnd(e, true)} onLostPointerCapture={onLost} onKeyDown={e => onKeyboard(e, task, "end")} aria-label={`${task.title}の終了日を変更`} />}
  </div>;
}

function InlineText({ value, label, placeholder, disabled, onSave }: { value: string; label: string; placeholder: string; disabled: boolean; onSave: (value: string) => void }) {
  const [draft, setDraft] = useState(value);
  const [focused, setFocused] = useState(false);
  const cancelled = useRef(false);
  return <input className={s.inlineInput} aria-label={label} maxLength={100} placeholder={placeholder} disabled={disabled} value={focused ? draft : value} onFocus={() => { cancelled.current = false; setFocused(true); setDraft(value); }} onChange={e => setDraft(e.target.value)} onBlur={() => { setFocused(false); if (!cancelled.current && draft.trim() !== value) onSave(draft); }} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { cancelled.current = true; setDraft(value); setFocused(false); e.currentTarget.blur(); } }} />;
}
