import "server-only";
import { createCipheriv, createDecipheriv, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { createClient as supabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { bookingEvent, eventSnapshot, googleDates, sameEvent, syncDirection, taskEvent, type CalendarChoice, type CalendarLink, type GoogleEvent, type EventBody } from "@/lib/google-calendar";
import type { ManagedTask } from "@/lib/task-manager";
import type { Negotiation } from "@/lib/negotiations";

export const SCOPES = ["openid", "email", "https://www.googleapis.com/auth/calendar.events", "https://www.googleapis.com/auth/calendar.calendarlist.readonly"];
export class CalendarError extends Error { status: number; constructor(message: string, status = 400) { super(message); this.status = status; } }
export function calendarConfig() {
  const origin = process.env.APP_URL?.replace(/\/$/, "");
  if (!origin || !/^https:\/\//.test(origin) && !/^http:\/\/localhost:\d+$/.test(origin) || !process.env.GOOGLE_CALENDAR_CLIENT_ID || !process.env.GOOGLE_CALENDAR_CLIENT_SECRET || !process.env.GOOGLE_CALENDAR_TOKEN_KEY || !process.env.SUPABASE_SERVICE_ROLE_KEY) throw new CalendarError("Google連携の環境変数が未設定です。管理者向けの設定手順を確認してください。", 503);
  const key = Buffer.from(process.env.GOOGLE_CALENDAR_TOKEN_KEY, "base64");
  if (key.length !== 32) throw new CalendarError("Google連携の暗号化キー設定を確認してください。", 503);
  return { origin, key, clientId: process.env.GOOGLE_CALENDAR_CLIENT_ID, clientSecret: process.env.GOOGLE_CALENDAR_CLIENT_SECRET, redirectUri: `${origin}/api/taskspace/google/callback` };
}
export function seal(value: unknown) {
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", calendarConfig().key, iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("base64url");
}
export function unseal<T>(value: string): T {
  const bytes = Buffer.from(value, "base64url"), decipher = createDecipheriv("aes-256-gcm", calendarConfig().key, bytes.subarray(0, 12));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString());
}
export function secretEqual(a: string, b: string) { const aa = Buffer.from(a), bb = Buffer.from(b); return aa.length === bb.length && timingSafeEqual(aa, bb); }
export function serviceDB() {
  calendarConfig();
  return supabaseClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
}
export async function calendarUser(request?: Request) {
  if (request && request.method !== "GET" && request.headers.get("origin") !== calendarConfig().origin) throw new CalendarError("同じサイトから操作してください。", 403);
  const db = await createClient(); const { data: { user } } = await db.auth.getUser();
  if (!user) throw new CalendarError("TaskSpaceへログインしてください。", 401);
  const { data: admin, error } = await db.rpc("is_global_admin");
  if (error) throw new CalendarError("権限を確認できません。", 403);
  if (!admin) { const { data: member } = await db.rpc("is_taskspace_member"); if (!member) throw new CalendarError("TaskSpaceの利用登録が必要です。", 403); }
  return { id: user.id, admin: Boolean(admin), db };
}
export function checked<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) throw new CalendarError("Google連携データを保存・取得できません。追加SQLと設定を確認してください。", 503);
  return result.data;
}
type Tokens = { access_token: string; refresh_token: string; expires_at: number };
export type Connection = { user_id: string; google_sub: string; email: string; credentials: string; calendar_id: string; display_calendar_ids: string[]; sync_mode: "selected" | "tags"; tags: string[]; tag_calendars: Record<string, string>; last_synced_at: string | null; last_error: string };
export async function connection(userId: string) { return checked(await serviceDB().from("taskspace_google_connections").select("*").eq("user_id", userId).maybeSingle()) as Connection | null; }
export async function tokenExchange(parameters: Record<string, string>) {
  const config = calendarConfig();
  const response = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, ...parameters }), signal: AbortSignal.timeout(10000), cache: "no-store" });
  if (!response.ok) throw new CalendarError("Google認証を更新できません。Googleアカウントを再接続してください。", 401);
  return await response.json() as { access_token: string; refresh_token?: string; expires_in: number; scope?: string };
}
export async function googleClient(conn: Connection) {
  let tokens = unseal<Tokens>(conn.credentials);
  if (!tokens.access_token || tokens.expires_at < Date.now() + 60000) {
    const fresh = await tokenExchange({ grant_type: "refresh_token", refresh_token: tokens.refresh_token });
    tokens = { access_token: fresh.access_token, refresh_token: fresh.refresh_token || tokens.refresh_token, expires_at: Date.now() + fresh.expires_in * 1000 };
    checked(await serviceDB().from("taskspace_google_connections").update({ credentials: seal(tokens) }).eq("user_id", conn.user_id));
  }
  return async <T>(path: string, options: { method?: string; body?: unknown; etag?: string } = {}): Promise<T> => {
    const response = await fetch(`https://www.googleapis.com/calendar/v3/${path}`, { method: options.method || "GET", headers: { Authorization: `Bearer ${tokens.access_token}`, "Content-Type": "application/json", ...(options.etag ? { "If-Match": options.etag } : {}) }, body: options.body === undefined ? undefined : JSON.stringify(options.body), signal: AbortSignal.timeout(8000), cache: "no-store" });
    if (!response.ok) throw new CalendarError(response.status === 412 ? "Google側で同時に変更されました。再同期してください。" : response.status === 404 || response.status === 410 ? "Google予定が削除されています。" : response.status === 403 ? "このカレンダーへのアクセス権限を確認してください。" : response.status === 401 ? "Googleアカウントを再接続してください。" : "Googleとの通信に失敗しました。時間をおいて再同期してください。", response.status);
    return response.status === 204 ? undefined as T : await response.json() as T;
  };
}
export type GoogleClient = Awaited<ReturnType<typeof googleClient>>;
export async function calendarList(google: GoogleClient) {
  const result: CalendarChoice[] = []; let pageToken = "";
  do { const page = await google<{ items?: CalendarChoice[]; nextPageToken?: string }>(`users/me/calendarList?maxResults=250${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`); result.push(...page.items || []); pageToken = page.nextPageToken || ""; } while (pageToken);
  return result;
}
export const writable = (calendar: CalendarChoice) => ["owner", "writer"].includes(calendar.accessRole);
export async function withLease<T>(userId: string, work: () => Promise<T>): Promise<T> {
  const db = serviceDB(), id = randomUUID();
  if (!checked(await db.rpc("taskspace_google_lease", { p_user_id: userId, p_lease: id }))) throw new CalendarError("同期・保存中です。少し待ってもう一度操作してください。", 409);
  try { return await work(); } finally { await db.rpc("taskspace_google_lease", { p_user_id: userId, p_lease: id, p_release: true }); }
}
export async function allTasks(userId: string) {
  const rows: ManagedTask[] = [], db = serviceDB();
  for (let offset = 0; ; offset += 500) { const page = checked(await db.from("task_manager_tasks").select("*").eq("owner_id", userId).order("id").range(offset, offset + 499)) as ManagedTask[]; rows.push(...page); if (page.length < 500) return rows; }
}
export async function linksFor(userId: string) {
  const rows: CalendarLink[] = [], db = serviceDB();
  for (let offset = 0; ; offset += 500) { const page = checked(await db.from("taskspace_google_links").select("*").eq("user_id", userId).order("id").range(offset, offset + 499)) as CalendarLink[]; rows.push(...page); if (page.length < 500) return rows; }
}
export async function createLink(userId: string, kind: "task" | "negotiation", id: string, calendarId: string, extra: Partial<CalendarLink> = {}) {
  return checked(await serviceDB().from("taskspace_google_links").insert({ user_id: userId, task_id: kind === "task" ? id : null, negotiation_id: kind === "negotiation" ? id : null, calendar_id: calendarId, event_id: `ts${randomUUID().replaceAll("-", "")}`, ...extra }).select().single()) as CalendarLink;
}
export async function sourceEvent(link: CalendarLink): Promise<{ body: EventBody | null; task?: ManagedTask }> {
  const db = serviceDB(), origin = calendarConfig().origin;
  if (link.task_id) {
    const task = checked(await db.from("task_manager_tasks").select("*").eq("id", link.task_id).eq("owner_id", link.user_id).maybeSingle()) as ManagedTask | null;
    if (!task) throw new CalendarError("同期元タスクが見つからないか、所有者が変更されています。", 403);
    return { task, body: taskEvent(task, link.recurrence, origin) };
  }
  const access = checked(await db.rpc("taskspace_google_access", { p_user_id: link.user_id }));
  if (!access?.admin) throw new CalendarError("商談を同期する管理者権限がありません。", 403);
  const record = checked(await db.from("taskspace_negotiations").select("*").eq("id", link.negotiation_id!).maybeSingle()) as Negotiation | null;
  if (!record || !link.booking) throw new CalendarError("商談予定の設定を確認してください。");
  return { body: bookingEvent(record.title, record.next_action, link.booking, link.recurrence, origin, record.id) };
}
async function updateLink(link: CalendarLink, patch: Partial<CalendarLink>) { checked(await serviceDB().from("taskspace_google_links").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", link.id).eq("user_id", link.user_id)); }

export async function syncLink(link: CalendarLink, google: GoogleClient, resolution?: "local" | "google") {
  const db = serviceDB(), { body: local, task } = await sourceEvent(link);
  const base = `calendars/${encodeURIComponent(link.calendar_id)}/events`, path = `${base}/${encodeURIComponent(link.event_id)}`;
  // Excluded or untimed tasks keep their original records. Remove only this app's exported event.
  if (!link.enabled || !local) {
    try { const event = await google<GoogleEvent>(path); if (event.status !== "cancelled") await google(path, { method: "DELETE", etag: event.etag }); }
    catch (e) { if (!(e instanceof CalendarError) || ![404, 410].includes(e.status)) throw e; }
    await updateLink(link, { event_id: `ts${randomUUID().replaceAll("-", "")}`, local_snapshot: null, remote_snapshot: null, error: "", conflict: false }); return;
  }
  let remote: GoogleEvent | null = null;
  try { remote = await google<GoogleEvent>(path); } catch (e) { if (!(e instanceof CalendarError) || ![404, 410].includes(e.status)) throw e; }
  if (remote?.status === "cancelled") remote = null;
  if (!remote) {
    if (resolution === "google") throw new CalendarError("Google側で削除されています。再登録するか、同期を停止してください。");
    if (link.remote_snapshot && resolution !== "local") { await updateLink(link, { conflict: true, error: "Google側で削除されました。再登録するか、同期を停止してください。" }); return; }
    // Tombstoned IDs cannot be reused. Persist the new ID before making a retryable insert.
    if (link.remote_snapshot || resolution === "local") { link = { ...link, event_id: `ts${randomUUID().replaceAll("-", "")}` }; await updateLink(link, { event_id: link.event_id, local_snapshot: null, remote_snapshot: null }); }
    try { remote = await google<GoogleEvent>(base, { method: "POST", body: { ...local, id: link.event_id } }); }
    catch (e) { if (!(e instanceof CalendarError) || e.status !== 409) throw e; remote = await google<GoogleEvent>(`${base}/${link.event_id}`); if (!sameEvent(remote, local)) throw new CalendarError("登録処理が競合しました。再同期してください。", 409); }
    await updateLink(link, { local_snapshot: local, remote_snapshot: eventSnapshot(remote), error: "", conflict: false }); return;
  }
  // Initial insert may have succeeded before the database checkpoint failed.
  const direction = resolution === "local" ? "push" : resolution === "google" ? "pull" : !link.remote_snapshot && sameEvent(local, remote) ? "none" : syncDirection(local, link.local_snapshot, remote, link.remote_snapshot);
  if (direction === "conflict") { await updateLink(link, { conflict: true, error: "TaskSpaceとGoogleの両方で変更されています。採用する側を選んでください。" }); return; }
  if (direction === "push") {
    remote = await google<GoogleEvent>(path, { method: "PATCH", body: local, etag: remote.etag });
    await updateLink(link, { local_snapshot: local, remote_snapshot: eventSnapshot(remote), conflict: false, error: "" }); return;
  }
  if (direction === "pull") {
    const dates = googleDates(remote);
    if (task) {
      if (dates.whole_day && dates.start_date === dates.end_date) throw new CalendarError("Google側で終日予定に変更されています。時間付きへ戻すか同期を停止してください。");
      if (!dates.whole_day && dates.start_time >= dates.end_time) throw new CalendarError("日をまたぐ時間帯はタスクへ反映できません。Google側で調整してください。");
      const { whole_day: _whole, ...patch } = dates; void _whole;
      // Pull only scheduling fields. Keep task names, notes, statuses and permissions in TaskSpace.
      const saved = checked(await db.from("task_manager_tasks").update({ ...patch, ...(dates.whole_day ? { start_time: task.start_time, end_time: task.end_time } : {}) }).eq("id", task.id).eq("owner_id", link.user_id).eq("updated_at", task.updated_at).select().maybeSingle()) as ManagedTask | null;
      if (!saved) throw new CalendarError("同期中にタスクが変更されました。再同期してください。", 409);
      await updateLink(link, { recurrence: remote.recurrence || [], local_snapshot: taskEvent(saved, remote.recurrence || [], originForEvent()), remote_snapshot: eventSnapshot(remote), error: "", conflict: false });
    } else {
      if (dates.whole_day || dates.start_date !== dates.end_date) throw new CalendarError("商談予定は同じ日の時間付き予定にしてください。");
      const booking = { date: dates.start_date, start: dates.start_time, end: dates.end_time };
      const nextLink = { ...link, booking, recurrence: remote.recurrence || [] };
      await updateLink(link, { booking, recurrence: nextLink.recurrence, local_snapshot: (await sourceEvent(nextLink)).body, remote_snapshot: eventSnapshot(remote), error: "", conflict: false });
    }
    return;
  }
  if (!link.remote_snapshot || link.error || link.conflict) await updateLink(link, { local_snapshot: local, remote_snapshot: eventSnapshot(remote), error: "", conflict: false });
}
function originForEvent() { return calendarConfig().origin; }

export async function syncUser(userId: string) {
  return withLease(userId, async () => {
    const started = Date.now(), conn = await connection(userId); if (!conn) throw new CalendarError("Googleアカウントを接続してください。");
    const db = serviceDB(), access = checked(await db.rpc("taskspace_google_access", { p_user_id: userId }));
    if (!access?.member && !access?.admin) throw new CalendarError("TaskSpaceの利用権限がありません。", 403);
    const google = await googleClient(conn), links = await linksFor(userId);
    if (conn.sync_mode === "tags" && conn.calendar_id) {
      const known = new Set(links.map(link => link.task_id));
      const eligible = (await allTasks(userId)).filter(task => !task.all_day && task.start_date && task.tags.some(tag => conn.tags.includes(tag)) && !known.has(task.id)).slice(0, 20);
      for (const task of eligible) { if (Date.now() - started > 15000) break; const tag = conn.tags.find(tag => task.tags.includes(tag)); links.push(await createLink(userId, "task", task.id, tag && conn.tag_calendars[tag] || conn.calendar_id)); }
    }
    let processed = 0; const errors: string[] = [];
    const queue = links.filter(link => !link.excluded || link.local_snapshot).sort((a, b) => a.last_attempt_at.localeCompare(b.last_attempt_at));
    for (const link of queue) {
      if (Date.now() - started > 35000 || processed >= 20) break;
      checked(await db.from("taskspace_google_links").update({ last_attempt_at: new Date().toISOString() }).eq("id", link.id));
      try { await syncLink(link, google); } catch (e) { const message = e instanceof CalendarError ? e.message : "同期に失敗しました。再試行してください。"; errors.push(message); await updateLink(link, { error: message, conflict: true }); }
      processed++;
    }
    checked(await db.from("taskspace_google_connections").update({ last_synced_at: new Date().toISOString(), last_error: errors.length ? `${errors.length}件の同期を確認してください。` : "" }).eq("user_id", userId));
    return { processed, pending: Math.max(0, queue.length - processed), errors: errors.length };
  });
}
export function calendarResponseError(error: unknown) { return Response.json({ error: error instanceof CalendarError ? error.message : "Google連携でエラーが発生しました。設定と接続を確認してください。" }, { status: error instanceof CalendarError ? error.status >= 400 && error.status <= 599 ? error.status : 400 : 500, headers: { "Cache-Control": "no-store" } }); }
