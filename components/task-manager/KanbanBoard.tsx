"use client";
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from "react";
import { ArrowDown, ArrowUp, Check, GripVertical, Plus, Settings2, Trash2, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { DEFAULT_TASK_TAGS, TASK_PRIORITIES, TASK_STATUSES, type ManagedTask, type TaskInput, type TaskStatus } from "@/lib/task-manager";
import { KANBAN_COLUMNS, KANBAN_GROUPS, kanbanInColumn, kanbanKey, kanbanLabel, kanbanLayout, kanbanMatches, kanbanNewTask, validateKanban, type KanbanBoard as Board, type KanbanConfig, type KanbanGroup } from "@/lib/taskspace-kanban";
import s from "./kanban.module.css";

const TABLE = "taskspace_kanban_boards", SQL = "https://github.com/takahiroishioka/event_app/blob/main/supabase/migrations/20261222100000_taskspace_kanban.sql";
const defaults = (): KanbanConfig => ({ name: "タスクボード", group_by: "tags", columns: [...DEFAULT_TASK_TAGS], filter_tags: [], show_unclassified: true, include_children: false, hide_empty: false });
const message = (e: unknown) => (e as { message?: string })?.message || "保存できませんでした。再読み込みしてください。";
type CardDrag = { board: string; task: ManagedTask; column: string | null };
export default function KanbanBoard({ tasks, matches, workspaceId, ownWorkspace, canEditTask, disabled, saving, onTaskSaved, onBusy, onEdit, onDelete, onNew, onPatch }: {
  tasks: ManagedTask[]; matches: Set<string>; workspaceId: string; ownWorkspace: boolean; disabled: boolean; saving: Set<string>;
  canEditTask: (task: ManagedTask) => boolean; onTaskSaved: (task: ManagedTask) => void; onBusy: (busy: boolean) => void;
  onEdit: (task: ManagedTask) => void; onNew: (patch: Partial<TaskInput>) => void; onPatch: (id: string, patch: Partial<TaskInput>) => Promise<boolean>;
  onDelete?: (task: ManagedTask) => void;
}) {
  const [boards, setBoards] = useState<Board[]>([]), [active, setActive] = useState("");
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState(""), [setup, setSetup] = useState(false);
  const [notice, setNotice] = useState(""); const busyRef = useRef(false), activeRef = useRef("");
  const [editor, setEditor] = useState<{ record: Board | null } | null>(null), [draft, setDraft] = useState<KanbanConfig>(defaults), [custom, setCustom] = useState("");
  const [formError, setFormError] = useState(""); const dialog = useRef<HTMLDialogElement>(null);
  const [drop, setDrop] = useState<{ column: string | null; before: string | null } | null>(null), [dragged, setDragged] = useState("");
  const cardDrag = useRef<CardDrag | null>(null), columnDrag = useRef<string | null>(null);
  const board = boards.find(board => board.id === active) || null;
  const storage = `taskspace:kanban:${workspaceId}`;
  const select = (id: string) => { activeRef.current = id; setActive(id); cardDrag.current = null; columnDrag.current = null; setDrop(null); try { localStorage.setItem(storage, id); } catch { /* Selection is optional. Board data is stored in Supabase. */ } };
  const showError = (e: unknown) => { const code = (e as { code?: string })?.code; setSetup(["42P01", "42883", "PGRST202", "PGRST205"].includes(code || "")); setError(message(e)); };
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const rows: Board[] = [];
      for (let offset = 0; ; offset += 200) { const { data, error } = await createClient().from(TABLE).select(KANBAN_COLUMNS).eq("workspace_id", workspaceId).order("created_at").order("id").range(offset, offset + 199); if (error) throw error; rows.push(...data as Board[]); if (data.length < 200) break; }
      setBoards(rows); setSetup(false);
      let stored = ""; try { stored = localStorage.getItem(storage) || ""; } catch { /* Optional preference. */ }
      const selected = rows.find(board => board.id === (activeRef.current || stored))?.id || rows[0]?.id || "";
      activeRef.current = selected; setActive(selected);
    } catch (e) { showError(e); } finally { setLoading(false); }
  }, [workspaceId, storage]);
  useEffect(() => { const timer = setTimeout(() => void load(), 0); return () => clearTimeout(timer); }, [load]);
  const groups = useMemo(() => board ? kanbanLayout(tasks.filter(task => matches.has(task.id)), board) : [], [tasks, matches, board]);
  const tags = [...new Set([...DEFAULT_TASK_TAGS, ...tasks.flatMap(task => task.tags), ...draft.filter_tags])];
  const candidates = draft.group_by === "tags" ? [...new Set([...tags, ...draft.columns])] : draft.group_by === "status" ? Object.keys(TASK_STATUSES) : draft.group_by === "priority" ? Object.keys(TASK_PRIORITIES) : [...new Set([...tasks.map(task => task.project).filter(Boolean), ...draft.columns])];
  const install = (saved: Board) => setBoards(current => current.some(board => board.id === saved.id) ? current.map(board => board.id === saved.id ? saved : board) : [...current, saved]);
  const openSettings = (record: Board | null) => {
    if (busyRef.current || disabled) return; setEditor({ record });
    setDraft(record ? { name: record.name, group_by: record.group_by, columns: [...record.columns], filter_tags: [...record.filter_tags], show_unclassified: record.show_unclassified, include_children: record.include_children, hide_empty: record.hide_empty } : defaults());
    setCustom(""); setFormError(""); dialog.current?.showModal();
  };
  const close = () => { if (!busyRef.current) { dialog.current?.close(); setEditor(null); } };
  async function updateConfig(record: Board, values: KanbanConfig) {
    const changedGrouping = record.group_by !== values.group_by || record.columns.some(value => !values.columns.includes(value));
    const { data, error } = await createClient().from(TABLE).update({ ...values, ...(changedGrouping ? { card_order: {} } : {}) }).eq("id", record.id).eq("updated_at", record.updated_at).select(KANBAN_COLUMNS).maybeSingle();
    if (error) throw error; if (!data) throw new Error("別の画面でボードが更新されました。再読み込みしてください。"); return data as Board;
  }
  async function saveSettings(event: FormEvent) {
    event.preventDefault(); if (!editor || busyRef.current || disabled) return;
    busyRef.current = true; setBusy(true); setFormError("");
    try {
      const values = validateKanban(draft); let saved: Board;
      if (editor.record) saved = await updateConfig(editor.record, values);
      else { const { data, error } = await createClient().from(TABLE).insert({ id: crypto.randomUUID(), workspace_id: workspaceId, ...values }).select(KANBAN_COLUMNS).single(); if (error) throw error; saved = data as Board; }
      install(saved); select(saved.id); dialog.current?.close(); setEditor(null); setNotice("ボードを保存しました。");
    } catch (e) { setFormError(message(e)); } finally { busyRef.current = false; setBusy(false); }
  }
  async function removeBoard() {
    const record = editor?.record; if (!record || busyRef.current || !confirm("このボードの表示設定だけ削除します。タスクは残ります。よろしいですか？")) return;
    busyRef.current = true; setBusy(true); setFormError("");
    try { const { data, error } = await createClient().from(TABLE).delete().eq("id", record.id).eq("updated_at", record.updated_at).select("id"); if (error) throw error; if (!data.length) throw new Error("別の画面で変更されました。再読み込みしてください。"); setBoards(current => current.filter(board => board.id !== record.id)); select(boards.find(board => board.id !== record.id)?.id || ""); dialog.current?.close(); setEditor(null); setNotice("ボードを削除しました。タスクは残っています。"); }
    catch (e) { setFormError(message(e)); } finally { busyRef.current = false; setBusy(false); }
  }
  const canMove = (task: ManagedTask) => canEditTask(task) && (board?.group_by !== "tags" || ownWorkspace);
  async function move(task: ManagedTask, from: string | null, to: string | null, before: string | null) {
    if (!board || disabled || busyRef.current || !canMove(task)) return;
    if (before === task.id) return;
    const group = groups.find(group => group.column === to); if (!group) return;
    const ids = group.cards.map(task => task.id).filter(id => id !== task.id), index = before ? ids.indexOf(before) : ids.length;
    ids.splice(index < 0 ? ids.length : index, 0, task.id);
    // Retain positions of cards hidden by the current search/status filter.
    const hidden = (board.card_order[kanbanKey(to)] || []).filter(id => !ids.includes(id) && tasks.some(task => task.id === id && kanbanMatches(task, board) && kanbanInColumn(task, board, to)));
    busyRef.current = true; setBusy(true); onBusy(true); setError(""); setDrop(null); setDragged("");
    try {
      const { data, error } = await createClient().rpc("move_taskspace_kanban_card", { p_board_id: board.id, p_task_id: task.id, p_from: from, p_to: to, p_order: [...ids, ...hidden], p_task_updated_at: task.updated_at, p_board_updated_at: board.updated_at });
      if (error) throw error; const saved = data as { task: ManagedTask; board: Board }; install(saved.board); onTaskSaved(saved.task); setNotice(from === to ? "カードの並び順を保存しました。" : "カードを移動しました。");
    } catch (e) { showError(e); } finally { busyRef.current = false; setBusy(false); onBusy(false); cardDrag.current = null; }
  }
  async function reorderColumn(from: string, to: string) {
    if (!board || from === to || disabled || busyRef.current) return;
    const after = board.columns.indexOf(from) < board.columns.indexOf(to);
    const columns = board.columns.filter(value => value !== from); columns.splice(columns.indexOf(to) + (after ? 1 : 0), 0, from);
    busyRef.current = true; setBusy(true); setError("");
    try { install(await updateConfig(board, validateKanban({ ...board, columns }))); setNotice("列の並び順を保存しました。"); } catch (e) { showError(e); } finally { busyRef.current = false; setBusy(false); columnDrag.current = null; }
  }
  function dragOver(event: DragEvent, column: string | null, before: string | null = null) { if (!cardDrag.current || cardDrag.current.board !== board?.id || disabled || busyRef.current) return; event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = "move"; setDrop({ column, before }); }
  function dropped(event: DragEvent, column: string | null, before: string | null = null) { event.preventDefault(); event.stopPropagation(); const value = cardDrag.current; if (value && value.board === board?.id) void move(value.task, value.column, column, before); }
  return <div className={s.view}>
    <div className={s.toolbar}><label>ボード<select aria-label="カンバンボード" value={active} disabled={busy || disabled} onChange={e => select(e.target.value)}>{!boards.length && <option value="">ボード未作成</option>}{boards.map(board => <option key={board.id} value={board.id}>{board.name}</option>)}</select></label><button type="button" disabled={loading || busy || disabled || setup} onClick={() => openSettings(null)}><Plus size={14} />ボードを追加</button>{board && <button type="button" disabled={busy || disabled} onClick={() => openSettings(board)}><Settings2 size={14} />表示設定</button>}<button type="button" disabled={busy || disabled} onClick={() => void load()}>ボードを再読み込み</button></div>
    {error && <p role="alert" className={s.error}>{setup ? "カンバン用の追加SQLを実行してください。" : error} {setup && <a href={SQL} target="_blank" rel="noreferrer">追加SQLを開く</a>}</p>}{notice && <p role="status" className={s.notice}>{notice}</p>}
    {loading ? <p className={s.empty}>ボードを読み込んでいます…</p> : !board ? <div className={s.empty}><h3>自分の見方で、タスクを並べる。</h3><p>タグ・ステータス・優先度・プロジェクトを列にできます。</p><button type="button" disabled={disabled || setup} onClick={() => openSettings(null)}>最初のボードを作成</button></div> : <>
    <div className={s.description}><span>列分け：{KANBAN_GROUPS[board.group_by]}{board.filter_tags.length ? ` ／ 対象タグ：${board.filter_tags.join("・")}（いずれか）` : " ／ すべてのタグ"}</span><span>{new Set(groups.flatMap(group => group.cards.map(task => task.id))).size}タスク{board.group_by === "tags" && " · 複数の列タグがあるタスクは各列に表示"}</span></div>
    {!ownWorkspace && board.group_by === "tags" && <p className={s.description}>共有タスクのタグは所有者が変更できます。カードの詳細表示や、許可されたステータスの編集はできます。</p>}
    <div className={s.columns} aria-label={board.name}>{groups.map(({ column, label, cards }, columnIndex) => <section key={kanbanKey(column)} data-kanban-column={column ?? "unclassified"} className={`${s.column} ${drop?.column === column ? s.dropColumn : ""}`} onDragOver={e => dragOver(e, column)} onDrop={e => dropped(e, column)}>
      <header draggable={column !== null && !busy && !disabled} onDragStart={e => { if (column === null) return; e.stopPropagation(); columnDrag.current = column; cardDrag.current = null; e.dataTransfer.setData("text/plain", column); e.dataTransfer.effectAllowed = "move"; }} onDragEnd={() => { columnDrag.current = null; }} onDragOver={e => { if (columnDrag.current && column !== null) { e.preventDefault(); e.stopPropagation(); } }} onDrop={e => { if (columnDrag.current && column !== null) { e.preventDefault(); e.stopPropagation(); void reorderColumn(columnDrag.current, column); } }}><div><GripVertical size={13} /><h3>{label}</h3><span>{cards.length}</span></div>{column !== null && <div className={s.columnActions}><button type="button" disabled={busy || disabled || columnIndex === 0} aria-label={`${label}列を左へ`} onClick={() => { const index = board.columns.indexOf(column); if (index > 0) void reorderColumn(column, board.columns[index - 1]); }}>←</button><button type="button" disabled={busy || disabled || board.columns.indexOf(column) === board.columns.length - 1} aria-label={`${label}列を右へ`} onClick={() => { const index = board.columns.indexOf(column); const columns = [...board.columns]; [columns[index], columns[index + 1]] = [columns[index + 1], columns[index]]; if (!busyRef.current) { busyRef.current = true; setBusy(true); void updateConfig(board, { ...board, columns }).then(install).catch(showError).finally(() => { busyRef.current = false; setBusy(false); }); } }}>→</button></div>}</header>
      <div className={s.cards}>{cards.map((task, index) => { const children = tasks.filter(child => child.parent_id === task.id), done = children.filter(child => child.status === "done").length; const parent = tasks.find(parent => parent.id === task.parent_id); const movable = canMove(task) && !busy && !disabled; return <article key={task.id} data-kanban-card={task.id} className={`${s.card} ${dragged === task.id ? s.dragging : ""} ${drop?.column === column && drop.before === task.id ? s.dropBefore : ""}`} draggable={movable} onDragStart={e => { if ((e.target as HTMLElement).closest("button,input,select,a")) { e.preventDefault(); return; } cardDrag.current = { board: board.id, task, column }; columnDrag.current = null; setDragged(task.id); e.dataTransfer.setData("text/plain", task.id); e.dataTransfer.effectAllowed = "move"; }} onDragEnd={() => { cardDrag.current = null; setDragged(""); setDrop(null); }} onDragOver={e => { const after = e.clientY > e.currentTarget.getBoundingClientRect().top + e.currentTarget.getBoundingClientRect().height / 2; dragOver(e, column, after ? cards[index + 1]?.id || null : task.id); }} onDrop={e => { const after = e.clientY > e.currentTarget.getBoundingClientRect().top + e.currentTarget.getBoundingClientRect().height / 2; dropped(e, column, after ? cards[index + 1]?.id || null : task.id); }}>
        {ownWorkspace && onDelete && <button type="button" className={s.deleteCard} aria-label={`${task.title}を削除`} disabled={busy || disabled} onClick={() => onDelete(task)}><Trash2 size={13} /></button>}
        {parent && <p className={s.parent}>↳ {parent.title}</p>}<button type="button" className={s.title} disabled={busy || disabled} onClick={() => onEdit(task)}>{task.title}</button><div className={s.tags}>{task.tags.map(tag => <span key={tag}>{tag}</span>)}</div><div className={s.meta}><select aria-label={`${task.title}のステータス`} value={task.status} disabled={busy || disabled || saving.has(task.id) || !canEditTask(task)} onChange={e => void onPatch(task.id, { status: e.target.value as TaskStatus })}>{Object.entries(TASK_STATUSES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select><span>{TASK_PRIORITIES[task.priority]}</span>{task.end_date && <time className={task.end_date < new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" }) && task.status !== "done" ? s.overdue : ""}>{task.end_date.slice(5).replace("-", "/")}まで</time>}</div>
        {children.length > 0 && <details className={s.checklist}><summary>子タスク {done}／{children.length}</summary>{children.map(child => <label key={child.id}><input type="checkbox" checked={child.status === "done"} disabled={busy || disabled || saving.has(child.id) || !canEditTask(child)} onChange={e => void onPatch(child.id, { status: e.target.checked ? "done" : "todo" })} /><button type="button" onClick={() => onEdit(child)}>{child.title}</button></label>)}</details>}
        {movable && <div className={s.cardActions}><label><span className={s.srOnly}>{task.title}の移動先</span><select aria-label={`${task.title}の移動先`} value={kanbanKey(column)} onChange={e => { const target = groups.find(group => kanbanKey(group.column) === e.target.value); if (target) void move(task, column, target.column, null); }}>{groups.filter(group => group.column !== null || !["status", "priority"].includes(board.group_by)).map(group => <option key={kanbanKey(group.column)} value={kanbanKey(group.column)}>{group.label}</option>)}</select></label><button type="button" aria-label={`${task.title}を上へ`} disabled={index === 0} onClick={() => void move(task, column, column, cards[index - 1]?.id || null)}><ArrowUp size={13} /></button><button type="button" aria-label={`${task.title}を下へ`} disabled={index === cards.length - 1} onClick={() => void move(task, column, column, cards[index + 2]?.id || null)}><ArrowDown size={13} /></button></div>}
      </article>; })}{!cards.length && <p className={s.emptyColumn}>タスクがありません</p>}</div>
      {ownWorkspace && kanbanNewTask(board, column) && <button type="button" className={s.addCard} disabled={busy || disabled} onClick={() => { const patch = kanbanNewTask(board, column); if (patch) onNew(patch); }}><Plus size={14} />タスクを追加</button>}
    </section>)}</div>{groups.length === 0 && <p className={s.empty}>表示するカードがありません。「表示設定」で空の列を表示するか、絞り込みを変更してください。</p>}
    <p className={s.hint}>列の見出し・カードをドラッグして並べ替え。カード下部の移動先・矢印でも操作できます。タグ列間の移動は元の列タグを外し、移動先タグを付けます。「未分類」への移動はこのボードの列タグだけを外します。</p></>}
    <dialog ref={dialog} className={s.dialog} aria-labelledby="kanban-settings-title" onCancel={e => { if (busyRef.current) e.preventDefault(); else setEditor(null); }}><form onSubmit={saveSettings}><header><h2 id="kanban-settings-title">{editor?.record ? "ボードの表示設定" : "新しいボード"}</h2><button type="button" disabled={busy} aria-label="ボード設定を閉じる" onClick={close}><X size={18} /></button></header><fieldset disabled={busy}><label>ボード名<input aria-label="ボード名" required maxLength={80} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} /></label><label>列に使う項目<select aria-label="列に使う項目" value={draft.group_by} onChange={e => { const group_by = e.target.value as KanbanGroup; setDraft({ ...draft, group_by, columns: group_by === "tags" ? [...DEFAULT_TASK_TAGS] : group_by === "status" ? Object.keys(TASK_STATUSES) : group_by === "priority" ? Object.keys(TASK_PRIORITIES) : [...new Set(tasks.map(task => task.project).filter(Boolean))].slice(0, 30) }); setCustom(""); }}>{Object.entries(KANBAN_GROUPS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <h3>表示する列</h3><div className={s.choices} role="group" aria-label="列にする選択肢">{candidates.map(value => <button key={value} type="button" aria-pressed={draft.columns.includes(value)} onClick={() => setDraft({ ...draft, columns: draft.columns.includes(value) ? draft.columns.filter(column => column !== value) : [...draft.columns, value] })}>{draft.columns.includes(value) && <Check size={12} />}{kanbanLabel(draft.group_by, value)}</button>)}</div>{["tags", "project"].includes(draft.group_by) && <div className={s.custom}><input aria-label="新しい列名" maxLength={draft.group_by === "tags" ? 30 : 100} value={custom} onChange={e => setCustom(e.target.value)} placeholder="列に使うタグ・プロジェクト名" /><button type="button" disabled={!custom.trim()} onClick={() => { const value = custom.normalize("NFKC").trim(); if (value && !draft.columns.includes(value)) setDraft({ ...draft, columns: [...draft.columns, value] }); setCustom(""); }}>列を追加</button></div>}
      <ol className={s.ordered}>{draft.columns.map((value, index) => <li key={value}><span>{kanbanLabel(draft.group_by, value)}</span><button type="button" aria-label={`${kanbanLabel(draft.group_by, value)}を前へ`} disabled={index === 0} onClick={() => { const columns = [...draft.columns]; [columns[index - 1], columns[index]] = [columns[index], columns[index - 1]]; setDraft({ ...draft, columns }); }}>↑</button><button type="button" aria-label={`${kanbanLabel(draft.group_by, value)}を後ろへ`} disabled={index === draft.columns.length - 1} onClick={() => { const columns = [...draft.columns]; [columns[index + 1], columns[index]] = [columns[index], columns[index + 1]]; setDraft({ ...draft, columns }); }}>↓</button></li>)}</ol>
      <h3>対象にするタグ</h3><p>未選択ならすべて。複数選択すると、いずれかを持つタスクを表示します。</p><div className={s.choices} role="group" aria-label="対象タグの選択">{tags.map(tag => <button key={tag} type="button" aria-pressed={draft.filter_tags.includes(tag)} onClick={() => setDraft({ ...draft, filter_tags: draft.filter_tags.includes(tag) ? draft.filter_tags.filter(value => value !== tag) : [...draft.filter_tags, tag] })}>{draft.filter_tags.includes(tag) && <Check size={12} />}{tag}</button>)}</div>
      <label><input type="checkbox" checked={draft.show_unclassified} onChange={e => setDraft({ ...draft, show_unclassified: e.target.checked })} />対象の列に入らないタスクを「未分類」に表示</label><label><input type="checkbox" checked={draft.include_children} onChange={e => setDraft({ ...draft, include_children: e.target.checked })} />子タスクも独立したカードで表示</label><label><input type="checkbox" checked={draft.hide_empty} onChange={e => setDraft({ ...draft, hide_empty: e.target.checked })} />空の列を隠す</label>
      <p>設定は自分用の表示として保存します。列を隠しても、タスクや閲覧権限は変わりません。</p>{formError && <p className={s.error} role="alert">{formError}</p>}</fieldset><footer>{editor?.record && <button type="button" className={s.delete} disabled={busy} onClick={() => void removeBoard()}>ボードを削除</button>}<button type="button" disabled={busy} onClick={close}>キャンセル</button><button type="submit" className={s.primary} disabled={busy}>{busy ? "保存中…" : "保存する"}</button></footer></form></dialog>
  </div>;
}
