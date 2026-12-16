import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { registerTaskSpaceMember } from "@/lib/taskspace-membership";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const scheme = request.headers.get("x-forwarded-proto")?.split(",")[0].trim() || url.protocol.replace(":", "");
  const origin = `${scheme}://${request.headers.get("host") || url.host}`;
  const code = url.searchParams.get("code");
  const failure = () => NextResponse.redirect(new URL("/taskspace/login?error=auth_failed", origin));
  if (!code) return failure();
  const db = await createClient();
  const { error } = await db.auth.exchangeCodeForSession(code);
  if (error) return failure();
  const registrationError = await registerTaskSpaceMember(db);
  if (registrationError) return NextResponse.redirect(new URL("/taskspace/login?error=registration_failed", origin));
  return NextResponse.redirect(new URL("/task-manager", origin));
}
