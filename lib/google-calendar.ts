import { addDays, validDate, type ManagedTask } from "./task-manager";

export type GoogleEvent = { id: string; etag?: string; status?: string; summary?: string; description?: string; htmlLink?: string; recurringEventId?: string; recurrence?: string[]; start?: { date?: string; dateTime?: string; timeZone?: string }; end?: { date?: string; dateTime?: string; timeZone?: string } };
export type CalendarChoice = { id: string; summary: string; accessRole: string; primary?: boolean; backgroundColor?: string };
export type EventBody = { summary: string; description: string; start: NonNullable<GoogleEvent["start"]>; end: NonNullable<GoogleEvent["end"]>; recurrence: string[] };
export type CalendarOverlay = { id: string; title: string; start_date: string; end_date: string; start_time: string; end_time: string; whole_day: boolean; url: string; calendar: string; source_task_id: string | null };
export type Booking = { date: string; start: string; end: string };
export type CalendarLink = { id: string; user_id: string; task_id: string | null; negotiation_id: string | null; event_id: string; calendar_id: string; enabled: boolean; excluded: boolean; recurrence: string[]; booking: Booking | null; local_snapshot: EventBody | null; remote_snapshot: EventBody | null; error: string; conflict: boolean; last_attempt_at: string; updated_at: string };

export function recurrenceRule(frequency: string, interval = 1, count = 0): string[] {
  if (frequency === "none") return [];
  if (!["DAILY", "WEEKLY", "MONTHLY"].includes(frequency) || !Number.isInteger(interval) || interval < 1 || interval > 99 || !Number.isInteger(count) || count < 0 || count > 999) throw new Error("繰り返しの間隔・回数を確認してください。");
  return [`RRULE:FREQ=${frequency};INTERVAL=${interval}${count ? `;COUNT=${count}` : ""}`];
}
export function validateBooking(value: Booking) {
  if (!value || !validDate(value.date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value.start) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value.end) || value.start >= value.end) throw new Error("商談予定の日付・開始時刻・終了時刻を確認してください。");
  return { date: value.date, start: value.start, end: value.end };
}
export function taskEvent(task: ManagedTask, recurrence: string[], origin: string): EventBody | null {
  if (task.all_day || !task.start_date || !task.end_date) return null;
  const multi = task.start_date !== task.end_date;
  return { summary: task.title, description: `${task.notes}\n\nTaskSpace: ${origin}/task-manager`, start: multi ? { date: task.start_date } : { dateTime: `${task.start_date}T${task.start_time.slice(0, 5)}:00+09:00`, timeZone: "Asia/Tokyo" }, end: multi ? { date: addDays(task.end_date, 1) } : { dateTime: `${task.end_date}T${task.end_time.slice(0, 5)}:00+09:00`, timeZone: "Asia/Tokyo" }, recurrence };
}
export function bookingEvent(title: string, nextAction: string, booking: Booking, recurrence: string[], origin: string, id: string): EventBody {
  validateBooking(booking);
  return { summary: title, description: `${nextAction}\n\nTaskSpace: ${origin}/admin/negotiations?case=${id}`, start: { dateTime: `${booking.date}T${booking.start}:00+09:00`, timeZone: "Asia/Tokyo" }, end: { dateTime: `${booking.date}T${booking.end}:00+09:00`, timeZone: "Asia/Tokyo" }, recurrence };
}
function japanParts(value: string) {
  const date = new Date(value); if (!Number.isFinite(date.getTime())) throw new Error("Google予定の日時を読み取れません。");
  const iso = new Date(date.getTime() + 9 * 3600000).toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
}
export function googleDates(event: GoogleEvent) {
  if (event.start?.date && event.end?.date) {
    const start = event.start.date, end = addDays(event.end.date, -1);
    if (!validDate(start) || !validDate(end) || end < start) throw new Error("Google予定の日付が対応範囲外です。");
    return { start_date: start, end_date: end, start_time: "12:00", end_time: "13:00", whole_day: true };
  }
  if (!event.start?.dateTime || !event.end?.dateTime || Date.parse(event.start.dateTime) >= Date.parse(event.end.dateTime)) throw new Error("Google予定の日時が不正です。");
  const start = japanParts(event.start.dateTime), end = japanParts(event.end.dateTime);
  // Midnight is the exclusive boundary of the previous day in the vertical view.
  const endDate = end.time === "00:00" && end.date > start.date ? addDays(end.date, -1) : end.date;
  if (!validDate(start.date) || !validDate(endDate)) throw new Error("Google予定の日付が対応範囲外です。");
  return { start_date: start.date, end_date: endDate, start_time: start.time, end_time: end.time === "00:00" ? "23:59" : end.time, whole_day: false };
}
export function eventSnapshot(event: GoogleEvent | EventBody): EventBody {
  const point = (p: GoogleEvent["start"]) => p?.date ? { date: p.date } : { dateTime: p?.dateTime ? new Date(p.dateTime).toISOString() : "", timeZone: "Asia/Tokyo" };
  return { summary: event.summary || "", description: event.description || "", start: point(event.start), end: point(event.end), recurrence: [...(event.recurrence || [])].sort() };
}
export function sameEvent(a: GoogleEvent | EventBody | null, b: GoogleEvent | EventBody | null) { return JSON.stringify(a && eventSnapshot(a)) === JSON.stringify(b && eventSnapshot(b)); }
export function syncDirection(local: EventBody, previousLocal: EventBody | null, remote: GoogleEvent, previousRemote: EventBody | null) {
  if (remote.status === "cancelled") return "deleted";
  const localChanged = !sameEvent(local, previousLocal), remoteChanged = !sameEvent(remote, previousRemote);
  if (localChanged && remoteChanged && !sameEvent(local, remote)) return "conflict";
  if (localChanged) return "push";
  if (remoteChanged) return "pull";
  return "none";
}
export function overlayTask(event: CalendarOverlay): ManagedTask {
  return { id: `google:${event.id}`, owner_id: "", parent_id: null, title: `G · ${event.title}`, project: event.calendar, tags: [], status: "todo", priority: "medium", start_date: event.start_date, end_date: event.end_date, start_time: event.start_time, end_time: event.end_time, all_day: false, notes: "", sort_order: 0, created_at: "", updated_at: "" };
}
