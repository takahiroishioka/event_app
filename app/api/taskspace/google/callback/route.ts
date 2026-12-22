import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { calendarConfig, CalendarError, calendarUser, checked, connection, SCOPES, seal, secretEqual, serviceDB, tokenExchange, unseal } from "@/lib/google-calendar-server";
export const runtime = "nodejs";
export async function GET(request: Request) {
  const config = calendarConfig(), destination = new URL("/task-manager/calendar", config.origin);
  try {
    const user = await calendarUser(), url = new URL(request.url), cookie = (await cookies()).get("taskspace_google_oauth")?.value;
    if (!cookie || url.searchParams.has("error")) throw new CalendarError("接続を完了できませんでした。");
    const state = unseal<{ state: string; verifier: string; userId: string; expires: number }>(cookie);
    if (!secretEqual(state.state, url.searchParams.get("state") || "") || state.userId !== user.id || state.expires < Date.now() || !url.searchParams.get("code")) throw new CalendarError("接続を最初からやり直してください。");
    const tokens = await tokenExchange({ code: url.searchParams.get("code")!, grant_type: "authorization_code", redirect_uri: config.redirectUri, code_verifier: state.verifier });
    const scopes = (tokens.scope || "").split(" ");
    if (SCOPES.filter(scope => scope.startsWith("https://www.googleapis.com/auth/calendar")).some(scope => !scopes.includes(scope))) throw new CalendarError("カレンダーのアクセス許可が必要です。");
    const identityResponse = await fetch("https://openidconnect.googleapis.com/v1/userinfo", { headers: { Authorization: `Bearer ${tokens.access_token}` }, signal: AbortSignal.timeout(8000), cache: "no-store" });
    if (!identityResponse.ok) throw new CalendarError("Googleアカウントを確認できません。");
    const identity = await identityResponse.json() as { sub: string; email: string; email_verified: boolean };
    if (!identity.sub || !identity.email || !identity.email_verified) throw new CalendarError("Googleアカウントを確認できません。");
    const previous = await connection(user.id);
    if (previous && previous.google_sub !== identity.sub) throw new CalendarError("別のGoogleアカウントへ変更するには、先に接続を解除してください。");
    const oldRefresh = previous ? unseal<{ refresh_token: string }>(previous.credentials).refresh_token : "";
    if (!tokens.refresh_token && !oldRefresh) throw new CalendarError("Google側でアクセス許可を解除し、再接続してください。");
    checked(await serviceDB().from("taskspace_google_connections").upsert({ user_id: user.id, google_sub: identity.sub, email: identity.email, credentials: seal({ access_token: tokens.access_token, refresh_token: tokens.refresh_token || oldRefresh, expires_at: Date.now() + tokens.expires_in * 1000 }), last_error: "" }, { onConflict: "user_id" }));
    destination.searchParams.set("connected", "1");
  } catch (e) { destination.searchParams.set("error", e instanceof CalendarError ? e.message : "Googleとの接続を完了できませんでした。もう一度接続してください。"); }
  const response = NextResponse.redirect(destination);
  response.cookies.set("taskspace_google_oauth", "", { httpOnly: true, secure: config.origin.startsWith("https:"), sameSite: "lax", path: "/api/taskspace/google/callback", maxAge: 0 });
  response.headers.set("Referrer-Policy", "no-referrer"); response.headers.set("Cache-Control", "no-store"); return response;
}
