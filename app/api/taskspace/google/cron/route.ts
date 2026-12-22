import { calendarResponseError, checked, secretEqual, serviceDB, syncUser } from "@/lib/google-calendar-server";
export const runtime = "nodejs";
export const maxDuration = 60;
export async function GET(request: Request) {
  if (!process.env.CRON_SECRET || !secretEqual(request.headers.get("authorization") || "", `Bearer ${process.env.CRON_SECRET}`)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    // Oldest first keeps a fair queue when the scheduler calls this endpoint frequently.
    const users = checked(await serviceDB().from("taskspace_google_connections").select("user_id").order("last_synced_at", { nullsFirst: true }).limit(1));
    for (const user of users || []) { try { await syncUser(user.user_id); } catch { await serviceDB().from("taskspace_google_connections").update({ last_synced_at: new Date().toISOString(), last_error: "自動同期できませんでした。接続と各予定の設定を確認してください。" }).eq("user_id", user.user_id); } }
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) { return calendarResponseError(e); }
}
