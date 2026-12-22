"use client";
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { ChevronLeft, ChevronRight, Clock3, Plus } from "lucide-react";
import { addDays, dailyTaskLayout, multiDayTaskLayout, moveTaskDates, moveTaskTimes, taskTime, taskWeekStart, TASK_STATUSES, todayInJapan, type ManagedTask, type TaskInput, type TaskStatus } from "@/lib/task-manager";
import s from "./task-manager.module.css";
import Link from "next/link";
import { overlayTask, type CalendarOverlay } from "@/lib/google-calendar";
type Mode = "move" | "start" | "end";
type Motion = { task: ManagedTask; x: number; y: number; delta: number; days: number; width: number; day: string; mode: Mode; pointerId: number };
export default function DailyVertical({ tasks: localTasks, calendarEvents = [], calendarError = "", date, onDate, onEdit: editLocal, onNew, onSave, saving, canEdit, readOnly = false, canCreate = true, mode = "day" }: {
  calendarEvents?: CalendarOverlay[]; calendarError?: string;
  tasks: ManagedTask[]; date: string; onDate: (date: string) => void; onEdit: (task: ManagedTask) => void; onNew: (date?: string) => void; mode?: "day" | "week"; readOnly?: boolean; canEdit?: (task: ManagedTask) => boolean; canCreate?: boolean;
  onSave: (id: string, patch: Partial<TaskInput>) => Promise<boolean>; saving: Set<string>;
}) {
  const googleById = new Map(calendarEvents.map(event => [`google:${event.id}`, event]));
  const linked = new Set(calendarEvents.map(event => event.source_task_id).filter(Boolean));
  const tasks = [...localTasks.filter(task => !linked.has(task.id)), ...calendarEvents.map(overlayTask)];
  const onEdit = (task: ManagedTask) => { const event = googleById.get(task.id); if (event) { if (event.source_task_id) { const original = localTasks.find(task => task.id === event.source_task_id); if (original) { editLocal(original); return; } } window.open(event.url, "_blank", "noopener,noreferrer"); } else editLocal(task); };
  const [motion, setMotion] = useState<Motion | null>(null);
  const [interactionError, setInteractionError] = useState("");
  const [agenda, setAgenda] = useState<{ day: string; tasks: ManagedTask[] } | null>(null);
  const agendaDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (agenda && !agendaDialog.current?.open) agendaDialog.current?.showModal(); }, [agenda]);
  const motionRef = useRef<Motion | null>(null);
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const canvas = scroll.current;
    if (!canvas) return;
    canvas.scrollTop = 8 * 60;
    canvas.scrollLeft = 0;
  }, [date, mode]);
  const adjusted = tasks.map(task => motion?.task.id === task.id ? { ...task, ...moveTaskTimes(task, motion.delta, motion.mode) } : task);
  const week = mode === "week";
  const firstDay = week ? taskWeekStart(date) : date;
  const days = Array.from({ length: week ? 7 : 1 }, (_, index) => addDays(firstDay, index));
  const timedTasks = adjusted.filter(task => !task.all_day && task.start_date === task.end_date && !googleById.get(task.id)?.whole_day);
  const layouts = days.map(day => dailyTaskLayout(timedTasks, day));
  const multiDay = multiDayTaskLayout(tasks, firstDay, days.length);
  const bandHeight = multiDay.length ? (Math.max(...multiDay.map(item => item.lane)) + 1) * 28 + 8 : 0;
  const timeOffset = (week ? 52 : 0) + bandHeight;
  const layout = layouts[0];
  const denseGroups = layouts.map(items => {
    const groups: (typeof items)[] = [];
    for (const item of [...items].sort((a, b) => a.start - b.start)) {
      const last = groups[groups.length - 1];
      if (last && item.start < Math.max(...last.map(value => value.end))) last.push(item);
      else groups.push([item]);
    }
    return groups.filter(group => week && group.every(item => !item.task.parent_id) && group.some(item => item.columns > 3));
  });
  const minWidth = week ? 0 : Math.max(430, ...layout.map(item => item.columns * 175 + 58));
  const unscheduled = tasks.filter(task => !task.all_day && !task.start_date);
  const begin = (event: ReactPointerEvent<HTMLButtonElement>, task: ManagedTask, dragMode: Mode, day: string) => {
    if (readOnly) { onEdit(task); return; }
    if (event.button !== 0 || saving.has(task.id) || event.isPrimary === false) return;
    event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId);
    const column = event.currentTarget.closest("[data-vertical-day]");
    const next = { task, mode: dragMode, x: event.clientX, y: event.clientY, delta: 0, days: 0, width: column?.getBoundingClientRect().width || 1, day, pointerId: event.pointerId };
    setInteractionError("");
    motionRef.current = next; setMotion(next);
  };
  const move = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const value = motionRef.current;
    if (!value || value.pointerId !== event.pointerId) return;
    const index = days.indexOf(value.day);
    const dayDelta = week && value.mode === "move" ? Math.max(-index, Math.min(6 - index, Math.round((event.clientX - value.x) / value.width))) : 0;
    const next = { ...value, days: dayDelta, delta: Math.round((event.clientY - value.y) / 15) * 15 };
    motionRef.current = next; setMotion(next);
  };
  const end = (event: ReactPointerEvent<HTMLButtonElement>, cancel = false) => {
    const value = motionRef.current;
    if (!value || value.pointerId !== event.pointerId) return;
    motionRef.current = null; setMotion(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (cancel) return;
    if (!value.delta && !value.days) { if (value.mode === "move") onEdit(value.task); return; }
    try { void onSave(value.task.id, { ...moveTaskTimes(value.task, value.delta, value.mode), ...(value.days ? moveTaskDates(value.task, value.days, "move") : {}) }); }
    catch (error) { setInteractionError((error as Error).message); }
  };
  const lost = () => { motionRef.current = null; setMotion(null); };
  const keyboard = (event: React.KeyboardEvent<HTMLButtonElement>, task: ManagedTask, mode: Mode) => {
    if (event.key === "ArrowUp" || event.key === "ArrowDown") { event.preventDefault(); void onSave(task.id, moveTaskTimes(task, event.key === "ArrowUp" ? -15 : 15, mode)); }
    else if (week && mode === "move" && (event.key === "ArrowLeft" || event.key === "ArrowRight")) { event.preventDefault(); try { void onSave(task.id, moveTaskDates(task, event.key === "ArrowLeft" ? -1 : 1, "move")); } catch (error) { setInteractionError((error as Error).message); } }
    else if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onEdit(task); }
  };
  return <div className={s.verticalView}>
    {calendarError && <p className={s.timelineHint} role="status">Google予定：{calendarError} <Link href="/task-manager/calendar">連携設定を開く</Link></p>}
    {calendarEvents.some(event => event.whole_day && event.start_date === event.end_date) && <div className={s.googleAllDay}><strong>Google 終日</strong>{calendarEvents.filter(event => event.whole_day && event.start_date === event.end_date).map(event => <button key={event.id} type="button" onClick={() => onEdit(overlayTask(event))}>{event.start_date.slice(5).replace("-", "/")} · {event.title}<small>{event.calendar}</small></button>)}</div>}
    <div className={s.verticalToolbar}><div><button type="button" aria-label={week ? "前の週" : "前の日"} onClick={() => onDate(addDays(date, week ? -7 : -1))}><ChevronLeft size={16} /></button><input type="date" aria-label="バーチカルの日付" min="2000-01-01" max="2100-12-31" value={date} onChange={event => { if (event.target.value) onDate(event.target.value); }} /><button type="button" aria-label={week ? "次の週" : "次の日"} onClick={() => onDate(addDays(date, week ? 7 : 1))}><ChevronRight size={16} /></button><button type="button" onClick={() => onDate(todayInJapan())}>{week ? "今週" : "今日"}</button></div><button type="button" disabled={!canCreate} onClick={() => onNew(date)}><Plus size={14} />この日に追加</button></div>
    <div className={s.verticalSummary}><Clock3 size={14} /><span>{week ? `${firstDay.replaceAll("-", "/")}〜${days[6].replaceAll("-", "/")} · ${new Set([...layouts.flat().map(item => item.task.id), ...multiDay.map(item => item.task.id)]).size}件` : `${layout.length + multiDay.length}件の予定`}</span><span>日本時間 · {week ? "月曜始まり・左右ドラッグで日付変更" : "重なる予定は横に並びます"}</span></div>
    {interactionError && <p className={s.formError} role="alert">{interactionError}</p>}
    <div ref={scroll} className={`${s.verticalScroll} ${week ? s.weekScroll : ""}`}><div className={`${s.verticalGrid} ${week ? s.weekGrid : ""}`} style={{ minWidth, height: 1440 + timeOffset, "--time-offset": `${timeOffset}px` } as CSSProperties}>
      {week && <div className={s.weekHeader}><div className={s.weekCorner}>時間</div><div className={s.weekHeadingDays}>{days.map(day => <div key={day} className={day === todayInJapan() ? s.weekToday : ""}><button type="button" onClick={() => onDate(day)}>{Number(day.slice(5, 7))}/{Number(day.slice(8))}（{["日", "月", "火", "水", "木", "金", "土"][new Date(`${day}T00:00:00Z`).getUTCDay()]}）</button><button type="button" disabled={!canCreate} aria-label={`${day}にタスクを追加`} onClick={() => onNew(day)}><Plus size={13} /></button></div>)}</div></div>}
      {multiDay.length > 0 && <div className={s.multiDayArea} style={{ height: bandHeight, top: week ? 52 : 0 }}><div className={s.multiDayLabel}>複数日</div><div className={s.multiDayTracks}>{multiDay.map(({ task, offset, span, lane }) => <button type="button" key={task.id} className={s.multiDayBar + " " + s[task.status]} style={{ left: `calc(${offset / days.length * 100}% + 2px)`, width: `calc(${span / days.length * 100}% - 4px)`, top: lane * 28 + 4 }} title={task.title + " · " + task.start_date + "〜" + task.end_date} onClick={() => onEdit(task)}><span>{task.title}</span><small>{TASK_STATUSES[task.status]}</small></button>)}</div></div>}
      <div className={s.hourLabels}>{Array.from({ length: 24 }, (_, hour) => <span key={hour} style={{ top: hour * 60 }}>{String(hour).padStart(2, "0")}:00</span>)}</div>
      <div className={s.dayCanvas}>{days.map((day, index) => <div data-vertical-day={day} key={day} className={s.verticalDayColumn} style={{ left: `${index / days.length * 100}%`, width: `${100 / days.length}%` }}>{layouts[index].filter(item => !denseGroups[index].some(group => group.includes(item))).map(item => <VerticalCard key={item.task.id} item={item} day={day} week={week} offset={motion?.task.id === item.task.id && motion.day === day ? motion.days * motion.width : 0} readOnly={googleById.has(item.task.id) || readOnly || (canEdit ? !canEdit(item.task) : false)} onEdit={() => onEdit(item.task)} busy={saving.has(item.task.id)} moving={motion?.task.id === item.task.id && motion.day === day} onBegin={begin} onMove={move} onEnd={end} onLost={lost} onKeyboard={keyboard} onStatus={(status) => void onSave(item.task.id, { status })} />)}{denseGroups[index].map(group => <button type="button" key={group[0].task.id} className={s.weekCluster} style={{ top: Math.min(...group.map(item => item.start)), height: Math.max(28, Math.max(...group.map(item => item.end)) - Math.min(...group.map(item => item.start))) }} onClick={() => setAgenda({ day, tasks: group.map(item => item.task) })}><strong>{group.length}件の予定</strong><small>一覧を開く</small></button>)}</div>)}{!week && layout.length === 0 && <div className={s.verticalEmpty} style={{ top: 9 * 60 }}>この日の予定はありません。<button type="button" onClick={() => onNew(date)}>予定を追加</button></div>}</div>
    </div></div>
    <dialog ref={agendaDialog} className={s.dialog} aria-labelledby="week-agenda-title" onClose={() => setAgenda(null)}><header className={s.editorHeader}><h2 id="week-agenda-title">{agenda?.day.replaceAll("-", "/")} の重なる予定</h2><button type="button" onClick={() => agendaDialog.current?.close()}>閉じる</button></header><div className={s.editorBody}>{agenda?.tasks.map(task => <button type="button" className={s.weekAgendaTask} key={task.id} onClick={() => { agendaDialog.current?.close(); onEdit(task); }}><strong>{task.title}</strong><span>{taskTime(task.start_time, "12:00")}〜{taskTime(task.end_time, "13:00")} · {TASK_STATUSES[task.status]}</span></button>)}</div></dialog>
    <p className={s.timelineHint}>上下のドラッグで15分単位の移動、上下の端で時間変更。選択後の↑↓キーでも調整できます。{week ? "左右ドラッグ・←→キーで期間全体を日単位で移動します。" : ""}複数日にまたがるタスクは上部の期間バーから詳細を開けます。</p>
    {unscheduled.length > 0 && <div className={s.unscheduled}><h3>日程未設定 <span>{unscheduled.length}</span></h3>{unscheduled.map(task => <div key={task.id}><span>{task.title}</span><button type="button" onClick={() => onEdit(task)}>日程・時間を設定</button></div>)}</div>}
  </div>;
}
function VerticalCard({ item, day, week, offset, busy, readOnly, onEdit, moving, onBegin, onMove, onEnd, onLost, onKeyboard, onStatus }: {
  item: ReturnType<typeof dailyTaskLayout>[number]; day: string; week: boolean; offset: number; busy: boolean; readOnly: boolean; onEdit: () => void; moving: boolean;
  onBegin: (event: ReactPointerEvent<HTMLButtonElement>, task: ManagedTask, mode: Mode, day: string) => void;
  onMove: (event: ReactPointerEvent<HTMLButtonElement>) => void; onEnd: (event: ReactPointerEvent<HTMLButtonElement>, cancel?: boolean) => void; onLost: () => void;
  onKeyboard: (event: React.KeyboardEvent<HTMLButtonElement>, task: ManagedTask, mode: Mode) => void; onStatus: (status: TaskStatus) => void;
}) {
  const { task, column, columns, start, end } = item;
  const startLabel = taskTime(task.start_time, "12:00"), endLabel = taskTime(task.end_time, "13:00");
  return <div className={`${s.verticalCard} ${s[task.status]} ${moving ? s.dragging : ""}`} style={{ top: start, height: Math.max(22, end - start), left: `calc(${column / columns * 100}% + ${week ? 1 : 3}px)`, width: `max(1px, calc(${100 / columns}% - ${week ? 2 : 6}px))`, transform: offset ? `translateX(${offset}px)` : undefined, zIndex: moving ? 10 : undefined }} data-week={week ? day : undefined}>
    <button type="button" className={s.verticalBody} disabled={busy} aria-label={`${task.title} ${startLabel}〜${endLabel}。上下キーで時間を移動、Enterで編集`} title={`${task.title} · ${startLabel}〜${endLabel}`} onClick={readOnly ? onEdit : undefined} onPointerDown={e => { if (!readOnly) onBegin(e, task, "move", day); }} onPointerMove={onMove} onPointerUp={e => onEnd(e)} onPointerCancel={e => onEnd(e, true)} onLostPointerCapture={onLost} onKeyDown={e => { if (!readOnly) onKeyboard(e, task, "move"); }}><strong>{task.title}</strong><small>{startLabel}–{endLabel}{task.project ? ` · ${task.project}` : ""}</small></button>
    {!task.id.startsWith("google:") && <select className={s.verticalStatus} aria-label={`${task.title}のステータス`} value={task.status} disabled={readOnly || busy} onChange={e => onStatus(e.target.value as TaskStatus)}>{Object.entries(TASK_STATUSES).map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select>}
    <button type="button" className={`${s.verticalHandle} ${s.verticalStart}`} disabled={readOnly || busy} aria-label={`${task.title}の開始時刻を変更`} onPointerDown={e => onBegin(e, task, "start", day)} onPointerMove={onMove} onPointerUp={e => onEnd(e)} onPointerCancel={e => onEnd(e, true)} onLostPointerCapture={onLost} onKeyDown={e => onKeyboard(e, task, "start")} />
    <button type="button" className={`${s.verticalHandle} ${s.verticalEnd}`} disabled={readOnly || busy} aria-label={`${task.title}の終了時刻を変更`} onPointerDown={e => onBegin(e, task, "end", day)} onPointerMove={onMove} onPointerUp={e => onEnd(e)} onPointerCancel={e => onEnd(e, true)} onLostPointerCapture={onLost} onKeyDown={e => onKeyboard(e, task, "end")} />
  </div>;
}
