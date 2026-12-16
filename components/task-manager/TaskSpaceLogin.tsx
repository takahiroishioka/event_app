"use client";
import { useState, type FormEvent } from "react";
import { ListTodo } from "lucide-react";

export default function TaskSpaceLogin({ error = "" }: { error?: string }) {
  const [signup, setSignup] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(error);
  async function submit(action: "login" | "signup" | "google") {
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/taskspace/auth", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, email, password, name }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "ログインできませんでした。");
      if (data.url || data.redirect) { window.location.assign(data.url || data.redirect); return; }
      setMessage(data.message);
    } catch (error) { setMessage((error as Error).message || "通信できませんでした。再度お試しください。"); }
    setBusy(false);
  }
  const field = "mt-2 w-full rounded-xl border border-neutral-300 bg-white px-4 py-3 text-neutral-900";
  return <main className="flex min-h-screen items-center justify-center px-4 py-10"><div className="w-full max-w-md rounded-3xl border border-neutral-200 bg-white p-7 shadow-sm sm:p-9"><div className="mb-7"><div className="mb-5 flex items-center gap-3 text-2xl font-bold text-[#405b75]"><ListTodo size={30} />TaskSpace</div><h1 className="text-2xl font-bold text-neutral-900">{signup ? "TaskSpaceの利用登録" : "TaskSpaceにログイン"}</h1><p className="mt-3 text-sm leading-7 text-neutral-500">タスクと予定を、ひとつの場所で管理。初めての方は、このページからTaskSpaceの利用を開始できます。</p></div>
    <button type="button" disabled={busy} className="w-full rounded-xl border border-neutral-300 bg-white py-3 text-sm font-bold text-neutral-800 disabled:opacity-50" onClick={() => void submit("google")}>Googleでログイン・利用開始</button><p className="my-5 text-center text-xs text-neutral-400">またはメールアドレスで</p>
    <form onSubmit={(event: FormEvent) => { event.preventDefault(); void submit(signup ? "signup" : "login"); }}><fieldset disabled={busy} className="space-y-4">{signup && <label className="block text-sm text-neutral-700">お名前<input className={field} required autoComplete="name" maxLength={100} value={name} onChange={e => setName(e.target.value)} /></label>}<label className="block text-sm text-neutral-700">メールアドレス<input className={field} type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} /></label><label className="block text-sm text-neutral-700">パスワード<input className={field} type="password" required minLength={signup ? 8 : 1} autoComplete={signup ? "new-password" : "current-password"} value={password} onChange={e => setPassword(e.target.value)} /></label><button type="submit" className="w-full rounded-xl bg-[#527ca1] py-3 font-bold text-white disabled:opacity-50">{busy ? "処理中…" : signup ? "利用登録する" : "ログインしてTaskSpaceを使う"}</button></fieldset></form>
    {message && <p role="status" className="mt-5 rounded-xl bg-neutral-100 p-4 text-sm leading-6 text-neutral-700">{message}</p>}<button type="button" className="mt-6 w-full text-center text-sm text-[#527ca1] underline" disabled={busy} onClick={() => { setSignup(!signup); setMessage(""); }}>{signup ? "登録済みの方はこちらからログイン" : "初めての方：メールアドレスで利用登録"}</button><p className="mt-5 text-xs leading-6 text-neutral-400">以前のイベントサイトのアカウントをお持ちの方も、ここからログインして利用を開始してください。</p></div></main>;
}
