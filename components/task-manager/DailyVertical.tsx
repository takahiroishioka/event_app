"use client";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ChevronLeft, ChevronRight, Clock3, Plus } from "lucide-react";
import { addDays, dailyTaskLayout, moveTaskTimes, taskTime, TASK_STATUSES, todayInJapan, type ManagedTask, type TaskInput, type TaskStatus } from "@/lib/task-manager";
import s from "./task-manager.module.css";
type Mode = "move" | "start" | "end";
type Motion = { task: ManagedTask; y: number; delta: number; mode: Mode; pointerId: number };
export default function DailyVertical({ tasks, date, onDate, onEdit, onNew, onSave, saving }: {
  tasks: ManagedTask[]; date: string; onDate: (date: string) => void; onEdit: (task: ManagedTask) => void; onNew: () => void;
  onSave: (id: string, patch: Partial<TaskInput>) => Promise<boolean>; saving: Set<string>;
}) {
  const [motion, setMotion] = useState<Motion | null>(null);
  const motionRef = useRef<Motion | null>(null);
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => { if (scroll.current) scroll.current.scrollTop = 8 * 60; }, [date]);
  const adjusted = tasks.map(task => motion?.task.id === task.id ? { ...task, ...moveTaskTimes(task, motion.delta, motion.mode) } : task);
  const layout = dailyTaskLayout(adjusted, date);
  const unscheduled = tasks.filter(task => !task.start_date);
  const begin = (event: ReactPointerEvent<HTMLButtonElement>, task: ManagedTask, mode: Mode) => {
    if (event.button !== 0 || saving.has(task.id) || event.isPrimary === false) return;
    event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId);
    const next = { task, mode, y: event.clientY, delta: 0, pointerId: event.pointerId };
    motionRef.current = next; setMotion(next);
  };
  const move = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const value = motionRef.current;
    if (!value || value.pointerId !== event.pointerId) return;
    const next = { ...value, delta: Math.round((event.clientY - value.y) / 15) * 15 };
    motionRef.current = next; setMotion(next);
  };
  const end = (event: ReactPointerEvent<HTMLButtonElement>, cancel = false) => {
    const value = motionRef.current;
    if (!value || value.pointerId !== event.pointerId) return;
    motionRef.current = null; setMotion(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (cancel) return;
    if (!value.delta) { if (value.mode === "move") onEdit(value.task); return; }
    void onSave(value.task.id, moveTaskTimes(value.task, value.delta, value.mode));
  };
  const lost = () => { motionRef.current = null; setMotion(null); };
  const keyboard = (event: React.KeyboardEvent<HTMLButtonElement>, task: ManagedTask, mode: Mode) => {
    if (event.key === "ArrowUp" || event.key === "ArrowDown") { event.preventDefault(); void onSave(task.id, moveTaskTimes(task, event.key === "ArrowUp" ? -15 : 15, mode)); }
    else if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onEdit(task); }
  };
  return <div className={s.verticalView}>
    <div className={s.verticalToolbar}><div><button type="button" aria-label="前の日" onClick={() => onDate(addDays(date, -1))}><ChevronLeft size={16} /></button><input type="date" aria-label="バーチカルの日付" min="2000-01-01" max="2100-12-31" value={date} onChange={event => { if (event.target.value) onDate(event.target.value); }} /><button type="button" aria-label="次の日" onClick={() => onDate(addDays(date, 1))}><ChevronRight size={16} /></button><button type="button" onClick={() => onDate(todayInJapan())}>今日</button></div><button type="button" onClick={onNew}><Plus size={14} />この日に追加</button></div>
    <div className={s.verticalSummary}><Clock3 size={14} /><span>{layout.length}件の予定</span><span>日本時間 · 重なる予定は横に並びます</span></div>
    <div ref={scroll} className={s.verticalScroll}><div className={s.verticalGrid} style={{ minWidth: Math.max(430, ...layout.map(item => item.columns * 175 + 58)) }}>
      <div className={s.hourLabels}>{Array.from({ length: 24 }, (_, hour) => <span key={hour} style={{ top: hour * 60 }}>{String(hour).padStart(2, "0")}:00</span>)}</div>
      <div className={s.dayCanvas}>{layout.map(item => <VerticalCard key={item.task.id} item={item} busy={saving.has(item.task.id)} moving={motion?.task.id === item.task.id} onBegin={begin} onMove={move} onEnd={end} onLost={lost} onKeyboard={keyboard} onStatus={(status) => void onSave(item.task.id, { status })} />)}{layout.length === 0 && <div className={s.verticalEmpty} style={{ top: 9 * 60 }}>この日の予定はありません。<button type="button" onClick={onNew}>予定を追加</button></div>}</div>
    </div></div>
    <p className={s.timelineHint}>上下のドラッグで15分単位の移動、上下の端で時間変更。選択後の↑↓キーでも調整できます。期間指定タスクは、その各日に同じ時間帯で表示します。</p>
    {unscheduled.length > 0 && <div className={s.unscheduled}><h3>日程未設定 <span>{unscheduled.length}</span></h3>{unscheduled.map(task => <div key={task.id}><span>{task.title}</span><button type="button" onClick={() => onEdit(task)}>日程・時間を設定</button></div>)}</div>}
  </div>;
}
function VerticalCard({ item, busy, moving, onBegin, onMove, onEnd, onLost, onKeyboard, onStatus }: {
  item: ReturnType<typeof dailyTaskLayout>[number]; busy: boolean; moving: boolean;
  onBegin: (event: ReactPointerEvent<HTMLButtonElement>, task: ManagedTask, mode: Mode) => void;
  onMove: (event: ReactPointerEvent<HTMLButtonElement>) => void; onEnd: (event: ReactPointerEvent<HTMLButtonElement>, cancel?: boolean) => void; onLost: () => void;
  onKeyboard: (event: React.KeyboardEvent<HTMLButtonElement>, task: ManagedTask, mode: Mode) => void; onStatus: (status: TaskStatus) => void;
}) {
  const { task, column, columns, start, end } = item;
  const startLabel = taskTime(task.start_time, "12:00"), endLabel = taskTime(task.end_time, "13:00");
  return <div className={`${s.verticalCard} ${s[task.status]} ${moving ? s.dragging : ""}`} style={{ top: start, height: Math.max(22, end - start), left: `calc(${column / columns * 100}% + 3px)`, width: `calc(${100 / columns}% - 6px)` }}>
    <button type="button" className={s.verticalBody} disabled={busy} aria-label={`${task.title} ${startLabel}〜${endLabel}。上下キーで時間を移動、Enterで編集`} title={`${task.title} · ${startLabel}〜${endLabel}`} onPointerDown={e => onBegin(e, task, "move")} onPointerMove={onMove} onPointerUp={e => onEnd(e)} onPointerCancel={e => onEnd(e, true)} onLostPointerCapture={onLost} onKeyDown={e => onKeyboard(e, task, "move")}><strong>{task.title}</strong><small>{startLabel}–{endLabel}{task.project ? ` · ${task.project}` : ""}</small></button>
    <select className={s.verticalStatus} aria-label={`${task.title}のステータス`} value={task.status} disabled={busy} onChange={e => onStatus(e.target.value as TaskStatus)}>{Object.entries(TASK_STATUSES).map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select>
    <button type="button" className={`${s.verticalHandle} ${s.verticalStart}`} disabled={busy} aria-label={`${task.title}の開始時刻を変更`} onPointerDown={e => onBegin(e, task, "start")} onPointerMove={onMove} onPointerUp={e => onEnd(e)} onPointerCancel={e => onEnd(e, true)} onLostPointerCapture={onLost} onKeyDown={e => onKeyboard(e, task, "start")} />
    <button type="button" className={`${s.verticalHandle} ${s.verticalEnd}`} disabled={busy} aria-label={`${task.title}の終了時刻を変更`} onPointerDown={e => onBegin(e, task, "end")} onPointerMove={onMove} onPointerUp={e => onEnd(e)} onPointerCancel={e => onEnd(e, true)} onLostPointerCapture={onLost} onKeyDown={e => onKeyboard(e, task, "end")} />
  </div>;
}
