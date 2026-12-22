import { calendarResponseError, calendarUser, syncUser } from "@/lib/google-calendar-server";
export const runtime = "nodejs";
export const maxDuration = 60;
export async function POST(request: Request) {
  try { const user = await calendarUser(request); return Response.json(await syncUser(user.id), { headers: { "Cache-Control": "no-store" } }); }
  catch (e) { return calendarResponseError(e); }
}
