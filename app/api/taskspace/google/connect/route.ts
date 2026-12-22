import { randomBytes, createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { calendarConfig, calendarResponseError, calendarUser, SCOPES, seal } from "@/lib/google-calendar-server";
export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    const user = await calendarUser(request), config = calendarConfig();
    const state = randomBytes(32).toString("base64url"), verifier = randomBytes(48).toString("base64url");
    const query = new URLSearchParams({ client_id: config.clientId, redirect_uri: config.redirectUri, response_type: "code", scope: SCOPES.join(" "), access_type: "offline", prompt: "consent", state, code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256" });
    const response = NextResponse.json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${query}` });
    response.cookies.set("taskspace_google_oauth", seal({ state, verifier, userId: user.id, expires: Date.now() + 600000 }), { httpOnly: true, secure: config.origin.startsWith("https:"), sameSite: "lax", path: "/api/taskspace/google/callback", maxAge: 600 });
    return response;
  } catch (e) { return calendarResponseError(e); }
}
