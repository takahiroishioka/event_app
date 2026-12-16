import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { registerTaskSpaceMember } from "@/lib/taskspace-membership";

export async function POST(request: Request) {
  const scheme = request.headers.get("x-forwarded-proto")?.split(",")[0].trim() || new URL(request.url).protocol.replace(":", "");
  const expectedOrigin = `${scheme}://${request.headers.get("host") || new URL(request.url).host}`;
  if (request.headers.get("origin") !== expectedOrigin) return NextResponse.json({ error: "リクエストを確認できませんでした。" }, { status: 403 });
  let body: { action?: string; email?: string; password?: string; name?: string };
  try {
    body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid request");
  } catch { return NextResponse.json({ error: "入力内容を確認してください。" }, { status: 400 }); }
  const db = await createClient();
  const callback = new URL("/taskspace/auth/callback", expectedOrigin).href;
  if (body.action === "google") {
    const { data, error } = await db.auth.signInWithOAuth({ provider: "google", options: { redirectTo: callback, skipBrowserRedirect: true } });
    if (error || !data.url) return NextResponse.json({ error: "Googleログインを開始できませんでした。" }, { status: 400 });
    return NextResponse.json({ url: data.url });
  }
  if (body.action !== "login" && body.action !== "signup") return NextResponse.json({ error: "操作を選択してください。" }, { status: 400 });
  if (typeof body.email !== "string" || typeof body.password !== "string" || !body.email.trim() || !body.password || body.email.length > 254 || body.password.length > 1024) return NextResponse.json({ error: "メールアドレスとパスワードを入力してください。" }, { status: 400 });
  if (body.action === "signup") {
    if (!process.env.TASKSPACE_REGISTRATION_KEY) return NextResponse.json({ error: "TaskSpaceの利用開始設定が完了していません。管理者に連絡してください。" }, { status: 503 });
    if (typeof body.name !== "string" || !body.name.trim() || body.name.length > 100 || body.password.length < 8) return NextResponse.json({ error: "お名前と8文字以上のパスワードを入力してください。" }, { status: 400 });
    const { data, error } = await db.auth.signUp({ email: body.email.trim(), password: body.password, options: { data: { name: body.name.trim() }, emailRedirectTo: callback } });
    if (error) return NextResponse.json({ error: "登録できませんでした。入力内容を確認してください。" }, { status: 400 });
    if (!data.session) return NextResponse.json({ message: "確認メールを送信しました。メール内のリンクからTaskSpaceの登録を完了してください。" });
  } else {
    const { error } = await db.auth.signInWithPassword({ email: body.email.trim(), password: body.password });
    if (error) return NextResponse.json({ error: "メールアドレスまたはパスワードを確認してください。" }, { status: 401 });
  }
  const error = await registerTaskSpaceMember(db);
  if (error) return NextResponse.json({ error }, { status: 503 });
  return NextResponse.json({ redirect: "/task-manager" });
}
