import { randomUUID } from "node:crypto";
import { calendarConfig, CalendarError, calendarList, calendarResponseError, calendarUser, checked, connection, createLink, googleClient, allTasks, linksFor, serviceDB, syncLink, withLease, writable, unseal } from "@/lib/google-calendar-server";
import { recurrenceRule, validateBooking, type Booking } from "@/lib/google-calendar";
import { normalizeTaskTags } from "@/lib/task-manager";
export const runtime = "nodejs";
export const maxDuration = 60;
const uuid = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
export async function GET() {
  try {
    const user = await calendarUser();
    // Return setup state without disclosing secret values.
    try { calendarConfig(); } catch { return Response.json({ configured: false, connected: false }, { headers: { "Cache-Control": "no-store" } }); }
    const conn = await connection(user.id);
    if (!conn) return Response.json({ configured: true, connected: false }, { headers: { "Cache-Control": "no-store" } });
    const [calendars, tasks, links] = await Promise.all([calendarList(await googleClient(conn)), allTasks(user.id), linksFor(user.id)]);
    const cases: { id: string; title: string; due_date: string | null; next_action: string }[] = [];
    if (user.admin) for (let offset = 0; ; offset += 500) { const page = checked(await serviceDB().from("taskspace_negotiations").select("id,title,due_date,next_action").order("id").range(offset, offset + 499)) || []; cases.push(...page); if (page.length < 500) break; }
    return Response.json({ configured: true, connected: true, email: conn.email, settings: { calendar_id: conn.calendar_id, display_calendar_ids: conn.display_calendar_ids, sync_mode: conn.sync_mode, tags: conn.tags, tag_calendars: conn.tag_calendars }, last_synced_at: conn.last_synced_at, last_error: conn.last_error, calendars, tasks: tasks.map(({ id, title, tags, all_day, start_date, end_date }) => ({ id, title, tags, all_day, start_date, end_date })), cases, links: links.map(({ id, task_id, negotiation_id, enabled, excluded, calendar_id, booking, recurrence, conflict, error }) => ({ id, task_id, negotiation_id, enabled, excluded, calendar_id, booking, recurrence, conflict, error })) }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) { return calendarResponseError(e); }
}
export async function POST(request: Request) {
  try {
    const user = await calendarUser(request), input = await request.json();
    if (!input || typeof input.action !== "string") throw new CalendarError("操作を指定してください。");
    return await withLease(user.id, async () => {
      const conn = await connection(user.id); if (!conn) throw new CalendarError("Googleアカウントを接続してください。");
      const db = serviceDB(), google = await googleClient(conn);
      if (input.action === "disconnect") {
        checked(await db.from("taskspace_google_connections").delete().eq("user_id", user.id));
        const tokens = unseal<{ refresh_token: string }>(conn.credentials);
        await fetch("https://oauth2.googleapis.com/revoke", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: tokens.refresh_token }), signal: AbortSignal.timeout(8000) }).catch(() => undefined);
        return Response.json({ ok: true });
      }
      if (input.action === "settings") {
        const calendars = await calendarList(google), visible = new Set(calendars.filter(c => c.accessRole !== "freeBusyReader").map(c => c.id)), destinations = new Set(calendars.filter(writable).map(c => c.id));
        if (!destinations.has(input.calendar_id) || !Array.isArray(input.display_calendar_ids) || input.display_calendar_ids.length > 8 || input.display_calendar_ids.some((id: unknown) => typeof id !== "string" || !visible.has(id)) || !["selected", "tags"].includes(input.sync_mode)) throw new CalendarError("登録先・表示カレンダーを選んでください（表示は8つまで）。");
        const tags = normalizeTaskTags(input.tags), tagCalendars: Record<string, string> = {};
        for (const tag of tags) { const calendar = input.tag_calendars?.[tag]; if (calendar) { if (!destinations.has(calendar)) throw new CalendarError("タグの登録先カレンダーを確認してください。"); tagCalendars[tag] = calendar; } }
        checked(await db.from("taskspace_google_connections").update({ calendar_id: input.calendar_id, display_calendar_ids: [...new Set(input.display_calendar_ids)], sync_mode: input.sync_mode, tags, tag_calendars: tagCalendars }).eq("user_id", user.id));
      } else if (["link", "stop", "resolve"].includes(input.action)) {
        if (!["task", "negotiation"].includes(input.kind) || !uuid(input.source_id)) throw new CalendarError("同期元を選択してください。");
        if (input.kind === "negotiation" && !user.admin) throw new CalendarError("商談は管理者のみ同期できます。", 403);
        const sourceTable = input.kind === "task" ? "task_manager_tasks" : "taskspace_negotiations";
        let query = db.from(sourceTable).select("*").eq("id", input.source_id); if (input.kind === "task") query = query.eq("owner_id", user.id);
        const source = checked(await query.maybeSingle()); if (!source) throw new CalendarError("同期元が見つかりません。", 404);
        const links = await linksFor(user.id); let link = links.find(link => input.kind === "task" ? link.task_id === input.source_id : link.negotiation_id === input.source_id);
        if (input.action === "resolve") {
          if (!link || !["local", "google"].includes(input.resolution)) throw new CalendarError("採用する側を選択してください。");
          await syncLink(link, google, input.resolution);
        } else if (input.action === "stop") {
          // Remember explicit exclusions so tag synchronization does not re-create them.
          if (!link) link = await createLink(user.id, input.kind, input.source_id, conn.calendar_id, { enabled: false, excluded: true });
          else { link = { ...link, enabled: false, excluded: true }; checked(await db.from("taskspace_google_links").update({ enabled: false, excluded: true }).eq("id", link.id)); }
          await syncLink(link, google);
        } else {
          if (input.kind === "task" && (source.all_day || !source.start_date || !source.end_date)) throw new CalendarError("日程がある、時間管理するタスクを選んでください。");
          const calendars = await calendarList(google), destination = calendars.find(c => c.id === input.calendar_id && writable(c));
          if (!destination) throw new CalendarError("書き込み可能な登録先を選んでください。");
          const recurrence = input.keep_recurrence && link ? link.recurrence : recurrenceRule(input.frequency, input.interval, input.count);
          const booking = input.kind === "negotiation" ? validateBooking(input.booking as Booking) : null;
          if (link && link.calendar_id !== destination.id) {
            await syncLink({ ...link, enabled: false }, google);
            link = { ...link, calendar_id: destination.id, event_id: `ts${randomUUID().replaceAll("-", "")}`, local_snapshot: null, remote_snapshot: null };
          }
          if (!link) link = await createLink(user.id, input.kind, input.source_id, destination.id, { recurrence, booking });
          link = { ...link, enabled: true, excluded: false, recurrence, booking };
          checked(await db.from("taskspace_google_links").update({ calendar_id: link.calendar_id, event_id: link.event_id, enabled: true, excluded: false, recurrence, booking, local_snapshot: link.local_snapshot, remote_snapshot: link.remote_snapshot, last_attempt_at: "1970-01-01T00:00:00Z" }).eq("id", link.id));
          // Preserve conflict detection: editing recurrence must not overwrite concurrent Google changes.
          await syncLink(link, google);
        }
      } else throw new CalendarError("操作を確認してください。");
      return Response.json({ ok: true });
    });
  } catch (e) { return calendarResponseError(e); }
}
