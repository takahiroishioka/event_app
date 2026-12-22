import { calendarList, calendarResponseError, calendarUser, connection, googleClient, linksFor, CalendarError } from "@/lib/google-calendar-server";
import { googleDates, type CalendarOverlay, type GoogleEvent } from "@/lib/google-calendar";
import { addDays, validDate } from "@/lib/task-manager";
export const runtime = "nodejs";
export const maxDuration = 60;
export async function GET(request: Request) {
  try {
    const user = await calendarUser(), query = new URL(request.url).searchParams, start = query.get("start") || "", end = query.get("end") || "";
    if (!validDate(start) || !validDate(end) || end < start || (Date.parse(end) - Date.parse(start)) / 86400000 > 31) throw new CalendarError("表示期間は31日以内で指定してください。");
    const conn = await connection(user.id); if (!conn) return Response.json({ connected: false, events: [] });
    const google = await googleClient(conn), calendars = await calendarList(google), links = await linksFor(user.id);
    const events: CalendarOverlay[] = [];
    for (const id of conn.display_calendar_ids.slice(0, 8)) {
      const calendar = calendars.find(c => c.id === id); if (!calendar) continue;
      let pageToken = "", count = 0;
      do {
        const params = new URLSearchParams({ timeMin: `${start}T00:00:00+09:00`, timeMax: `${addDays(end, 1)}T00:00:00+09:00`, singleEvents: "true", orderBy: "startTime", maxResults: "250", timeZone: "Asia/Tokyo", ...(pageToken ? { pageToken } : {}) });
        const page = await google<{ items?: GoogleEvent[]; nextPageToken?: string }>(`calendars/${encodeURIComponent(id)}/events?${params}`);
        for (const event of page.items || []) {
          if (event.status === "cancelled") continue;
          let dates; try { dates = googleDates(event); } catch { continue; }
          const link = links.find(link => link.enabled && link.calendar_id === id && (link.event_id === event.id || link.event_id === event.recurringEventId));
          events.push({ id: `${id}:${event.id}`, title: event.summary || "（件名なし）", ...dates, url: event.htmlLink?.startsWith("https://www.google.com/calendar/") || event.htmlLink?.startsWith("https://calendar.google.com/") ? event.htmlLink : "https://calendar.google.com", calendar: calendar.summary, source_task_id: link?.task_id || null });
        }
        pageToken = page.nextPageToken || ""; count++;
        if (count >= 12 && pageToken) throw new CalendarError("予定が多いため表示できません。表示カレンダーを減らしてください。");
      } while (pageToken);
    }
    return Response.json({ connected: true, events }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) { return calendarResponseError(e); }
}
