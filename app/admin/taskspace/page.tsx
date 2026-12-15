"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { normalizeTaskTags } from "@/lib/task-manager";

type Member = { user_id: string; name: string; email: string; is_admin: boolean };
type Share = { owner_id: string; member_id: string; tags: string[]; edit_tags: string[]; hidden_tags: string[] };
type Overview = { users: Member[]; shares: Share[]; tags: { owner_id: string; tag: string }[] };
const SQL = "https://github.com/takahiroishioka/event_app/blob/main/supabase/migrations/20261215120000_taskspace_sharing.sql";
const field = "rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm disabled:bg-neutral-100";

export default function TaskSpaceAdmin() {
  const router = useRouter();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [owner, setOwner] = useState("");
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    const db = createClient();
    const { data: { user } } = await db.auth.getUser();
    if (!user) { router.replace("/login?redirect=/admin/taskspace"); return; }
    const { data: admin, error: adminError } = await db.rpc("is_global_admin");
    if (adminError || !admin) { router.replace("/task-manager"); return; }
    const { data, error } = await db.rpc("get_taskspace_admin_overview");
    if (error) { setError(`権限設定を取得できませんでした：${error.message}`); return; }
    setError(""); setOverview(data as Overview); setOwner(value => value || user.id);
  }, [router]);
  useEffect(() => { const timer = setTimeout(() => void load(), 0); return () => clearTimeout(timer); }, [load]);
  return <main className="min-h-screen bg-[#f6f7f3] px-4 py-8 text-neutral-800"><div className="mx-auto max-w-5xl">
    <nav className="flex flex-wrap gap-5 text-sm text-blue-700"><Link href="/task-manager">← TaskSpace</Link><Link href="/admin/users">既存のユーザー管理</Link></nav>
    <header className="my-6 rounded-2xl border border-neutral-200 bg-white p-6"><p className="text-xs tracking-widest text-neutral-500">TASKSPACE ADMIN</p><h1 className="my-3 text-2xl font-bold">ユーザー・共有権限</h1><p className="text-sm leading-7 text-neutral-500">タグごとに「閲覧不可・閲覧のみ・編集可」を設定します。例えば「TS」を許可すれば、TSタグのタスクだけを共有できます。複数タグでは閲覧不可を優先します。タグ未設定のタスクや別タグの親・子タスクは自動共有されません。</p>
    {overview && <div className="mt-5 flex flex-wrap gap-4"><label className="flex flex-col gap-2 text-sm">共有するタスクの所有者<select className={field} value={owner} onChange={e => setOwner(e.target.value)}>{overview.users.map(user => <option key={user.user_id} value={user.user_id}>{user.name}（{user.email}）</option>)}</select></label><label className="flex flex-col gap-2 text-sm">ユーザー検索<input className={field} value={search} onChange={e => setSearch(e.target.value)} placeholder="名前・メールアドレス" /></label></div>}</header>
    {error && <div role="alert" className="mb-5 rounded-xl bg-red-50 p-4 text-sm text-red-700">{error}<p className="mt-2"><a className="underline" href={SQL} target="_blank" rel="noopener noreferrer">共有権限用SQLを開く</a> · <button className="underline" onClick={() => void load()}>再読み込み</button></p></div>}
    {!overview && !error && <p>ユーザーを読み込んでいます…</p>}
    <div className="space-y-4">{overview?.users.filter(user => `${user.name} ${user.email}`.toLowerCase().includes(search.trim().toLowerCase())).map(user => <MemberEditor key={`${owner}:${user.user_id}`} user={user} owner={owner} share={overview.shares.find(share => share.owner_id === owner && share.member_id === user.user_id)} tags={overview.tags.filter(tag => tag.owner_id === owner).map(tag => tag.tag)} onSaved={load} />)}</div>
    <p className="mt-6 text-xs leading-6 text-neutral-500">新しいメンバーは先に既存のログイン画面からアカウント登録してください。すべて未設定に戻して保存すると、その所有者からの共有を解除します。編集可でも作成・削除・タグ変更・階層変更・月次コピーは所有者のみです。「未設定」はそのタグから権限を与えません。他のタグによる許可は有効です。「閲覧不可」は他のタグの許可も打ち消します。</p>
  </div></main>;
}


type Level = "unset" | "hidden" | "view" | "edit";
function MemberEditor({ user, owner, share, tags, onSaved }: { user: Member; owner: string; share?: Share; tags: string[]; onSaved: () => Promise<void> }) {
  const [rules, setRules] = useState<Record<string, Level>>(() => Object.fromEntries([
    ...(share?.tags || []).map(tag => [tag, share?.edit_tags.includes(tag) ? "edit" : "view"]),
    ...(share?.hidden_tags || []).map(tag => [tag, "hidden"])
  ]));
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const choices = [...new Set(["TS", ...tags, ...Object.keys(rules)])].sort();
  const self = owner === user.user_id;
  async function save() {
    setBusy(true); setMessage("");
    try {
      const entries = Object.entries(rules);
      const { error } = await createClient().rpc("set_taskspace_user_access", {
        p_user_id: user.user_id, p_owner_id: owner,
        p_tags: entries.filter(([, level]) => level === "view" || level === "edit").map(([tag]) => tag),
        p_edit_tags: entries.filter(([, level]) => level === "edit").map(([tag]) => tag),
        p_hidden_tags: entries.filter(([, level]) => level === "hidden").map(([tag]) => tag)
      });
      if (error) throw error;
      await onSaved(); setMessage("保存しました");
    } catch (error) { setMessage((error as Error).message || "保存できませんでした"); }
    finally { setBusy(false); }
  }
  return <article className="rounded-2xl border border-neutral-200 bg-white p-5"><h2 className="font-bold">{user.name} {user.is_admin && <span className="text-xs text-blue-700">管理者</span>}</h2><p className="mt-1 break-all text-sm text-neutral-500">{user.email}</p>
    {self ? <p className="mt-4 text-sm text-neutral-500">所有者本人はすべての自分のタスクを操作できます。</p> : <fieldset disabled={busy} className="mt-4 space-y-4"><div className="grid max-h-72 gap-3 overflow-auto sm:grid-cols-2">{choices.map(tag => <label key={tag} className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-neutral-200 px-3 py-2 text-sm"><span className="break-all">{tag}</span><select className={field} aria-label={user.email + "の" + tag + "の権限"} value={rules[tag] || "unset"} onChange={e => setRules({ ...rules, [tag]: e.target.value as Level })}><option value="unset">未設定</option><option value="hidden">閲覧不可</option><option value="view">閲覧のみ</option><option value="edit">編集可</option></select></label>)}</div>
    <div className="flex gap-2"><input aria-label={user.email + "に設定する新しいタグ"} className={field + " min-w-0"} value={custom} maxLength={60} onChange={e => setCustom(e.target.value)} placeholder="タグ名を追加" /><button type="button" className={field} onClick={() => { try { const [tag] = normalizeTaskTags([custom]); if (tag) setRules({ ...rules, [tag]: rules[tag] || "unset" }); setCustom(""); setMessage(""); } catch (error) { setMessage((error as Error).message); } }}>追加</button></div>
    <button className="rounded-lg bg-[#527ca1] px-5 py-2 text-sm text-white" onClick={() => void save()}>{busy ? "保存中…" : "権限を保存"}</button></fieldset>}{message && <p role="status" className="mt-3 text-sm">{message}</p>}
  </article>;
}
