"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { normalizeTaskTags } from "@/lib/task-manager";

type Member = { user_id: string; name: string; email: string; is_admin: boolean };
type Share = { owner_id: string; member_id: string; tags: string[]; edit_tags: string[]; hidden_tags: string[] };
type Overview = { users: Member[]; shares: Share[]; tags: { owner_id: string; tag: string }[] };
const SQL = "https://github.com/takahiroishioka/event_app/blob/main/supabase/migrations/20261216100000_taskspace_members_without_key.sql";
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
  return <main data-taskspace-admin className="min-h-screen bg-[#f6f7f3] px-4 py-8 text-neutral-800"><div className="mx-auto max-w-5xl">
    <nav className="flex flex-wrap gap-5 text-sm text-blue-700"><Link href="/task-manager">← TaskSpace</Link><Link href="/taskspace/login">TaskSpace専用ログイン</Link><Link href="/admin/masters">原料・仕入先マスタ</Link><Link href="/admin/negotiations">商談進捗</Link></nav>
    <header className="my-6 rounded-2xl border border-neutral-200 bg-white p-6"><p className="text-xs tracking-widest text-neutral-500">TASKSPACE ADMIN</p><h1 className="my-3 text-2xl font-bold">ユーザー・共有権限</h1><p className="text-sm leading-7 text-neutral-500">タグを選び、表示するアカウントにチェックして保存します。未チェックは閲覧不可です。各アカウントの「権限区分」で、閲覧不可・閲覧のみ・編集可を明示して選べます。複数タグでは閲覧不可を優先します。</p>
    {overview && <div className="mt-5 flex flex-wrap gap-4"><label className="flex flex-col gap-2 text-sm">共有するタスクの所有者<select className={field} value={owner} onChange={e => setOwner(e.target.value)}>{overview.users.map(user => <option key={user.user_id} value={user.user_id}>{user.name}（{user.email}）</option>)}</select></label><label className="flex flex-col gap-2 text-sm">ユーザー検索<input className={field} value={search} onChange={e => setSearch(e.target.value)} placeholder="名前・メールアドレス" /></label></div>}</header>
    {error && <div role="alert" className="mb-5 rounded-xl bg-red-50 p-4 text-sm text-red-700">{error}<p className="mt-2"><a className="underline" href={SQL} target="_blank" rel="noopener noreferrer">共有権限用SQLを開く</a> · <button className="underline" onClick={() => void load()}>再読み込み</button></p></div>}
    {!overview && !error && <p>ユーザーを読み込んでいます…</p>}
    {overview && <TagAccounts key={owner} owner={owner} overview={overview} search={search} onSaved={load} />}
    <p className="mt-6 text-xs leading-6 text-neutral-500">この一覧にはTaskSpace専用ログインから利用を開始したアカウントと管理者だけを表示します。所有者本人は常に自分のタスクを操作できます。タグ未設定のタスクや別タグの親・子タスクは自動共有しません。共有相手は作成・削除・タグ変更・階層変更・月次コピーをできません。</p>
  </div></main>;
}



function TagAccounts({ owner, overview, search, onSaved }: { owner: string; overview: Overview; search: string; onSaved: () => Promise<void> }) {
  const [tag, setTag] = useState("TS");
  const [custom, setCustom] = useState("");
  const [extraTags, setExtraTags] = useState<string[]>([]);
  const [tagError, setTagError] = useState("");
  const tags = [...new Set(["TS", ...overview.tags.filter(item => item.owner_id === owner).map(item => item.tag), ...overview.shares.filter(item => item.owner_id === owner).flatMap(item => [...item.tags, ...item.hidden_tags]), ...extraTags])].sort();
  return <section className="rounded-2xl border border-neutral-200 bg-white p-5 sm:p-6"><h2 className="text-lg font-bold">タグごとの表示アカウント</h2><div className="my-4 flex flex-wrap items-end gap-3"><label className="flex flex-col gap-2 text-sm">設定するタグ<select className={field} aria-label="設定するタグ" value={tag} onChange={e => setTag(e.target.value)}>{tags.map(name => <option key={name}>{name}</option>)}</select></label><label className="flex min-w-0 flex-col gap-2 text-sm">タグを追加<input className={field} value={custom} maxLength={60} onChange={e => setCustom(e.target.value)} /></label><button type="button" className={field} onClick={() => { try { const [name] = normalizeTaskTags([custom]); if (name) { setExtraTags([...new Set([...extraTags, name])]); setTag(name); setCustom(""); setTagError(""); } } catch (error) { setTagError((error as Error).message); } }}>追加</button></div>
  {tagError && <p role="alert" className="mb-3 text-sm text-red-700">{tagError}</p>}
  <TagAccountEditor key={tag} tag={tag} owner={owner} overview={overview} search={search} onSaved={onSaved} />
  </section>;
}
function TagAccountEditor({ tag, owner, overview, search, onSaved }: { tag: string; owner: string; overview: Overview; search: string; onSaved: () => Promise<void> }) {
  const members = overview.users.filter(user => user.user_id !== owner);
  const [visible, setVisible] = useState(() => new Set(overview.shares.filter(share => share.owner_id === owner && share.tags.includes(tag) && !share.hidden_tags.includes(tag)).map(share => share.member_id)));
  const [editable, setEditable] = useState(() => new Set(overview.shares.filter(share => share.owner_id === owner && share.edit_tags.includes(tag) && !share.hidden_tags.includes(tag)).map(share => share.member_id)));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const shown = overview.users.filter(user => (user.name + " " + user.email).toLowerCase().includes(search.trim().toLowerCase()));
  const change = (id: string, checked: boolean, editing = false) => {
    const setter = editing ? setEditable : setVisible;
    setter(previous => { const next = new Set(previous); if (checked) next.add(id); else next.delete(id); return next; });
    if (!editing && !checked) setEditable(previous => { const next = new Set(previous); next.delete(id); return next; });
    setMessage("");
  };
  async function save() {
    setBusy(true); setMessage("");
    try {
      const { error } = await createClient().rpc("set_taskspace_tag_accounts", { p_owner_id: owner, p_tag: tag, p_member_ids: members.map(user => user.user_id), p_visible_ids: [...visible], p_edit_ids: [...editable].filter(id => visible.has(id)) });
      if (error) throw error;
      await onSaved(); setMessage("保存しました");
    } catch (error) { setMessage((error as Error).message || "保存できませんでした"); }
    finally { setBusy(false); }
  }
  return <fieldset disabled={busy}><div className="mb-3 flex flex-wrap items-center gap-3 text-sm"><strong>{tag} を表示：{visible.size}アカウント</strong><button type="button" className={field} onClick={() => { setVisible(new Set(members.map(user => user.user_id))); setMessage(""); }}>全員にチェック</button><button type="button" className={field} onClick={() => { setVisible(new Set()); setEditable(new Set()); setMessage(""); }}>すべて外す</button></div>
    <div className="max-h-[60vh] divide-y divide-neutral-200 overflow-auto rounded-xl border border-neutral-200">{shown.map(user => { const self = user.user_id === owner; return <div key={user.user_id} className="flex flex-wrap items-center gap-3 p-4"><label className="flex w-full min-w-0 cursor-pointer items-center gap-3 sm:w-auto sm:flex-1"><input type="checkbox" className="h-5 w-5 shrink-0" aria-label={user.email + "に" + tag + "を表示"} checked={self || visible.has(user.user_id)} disabled={self} onChange={e => change(user.user_id, e.target.checked)} /><span className="min-w-0"><span className="block text-sm font-bold">{user.name}{self ? "（所有者）" : ""}</span><span className="block break-all text-xs text-neutral-500">{user.email}</span></span></label><fieldset className="flex flex-wrap gap-3 rounded-lg bg-neutral-50 px-3 py-2" disabled={self} aria-label={user.email + "の" + tag + "の権限区分"}><legend className="px-1 text-xs text-neutral-500">権限区分</legend>{([["hidden", "閲覧不可"], ["view", "閲覧のみ"], ["edit", "編集可"]] as const).map(([level, label]) => <label key={level} className="flex cursor-pointer items-center gap-1.5 text-xs"><input type="radio" name={owner + ":" + tag + ":" + user.user_id} aria-label={user.email + "の" + tag + "を" + label} checked={self ? level === "edit" : level === "hidden" ? !visible.has(user.user_id) : level === "edit" ? editable.has(user.user_id) : visible.has(user.user_id) && !editable.has(user.user_id)} onChange={() => { change(user.user_id, level !== "hidden"); change(user.user_id, level === "edit", true); }} />{label}</label>)}</fieldset></div>; })}{shown.length === 0 && <p className="p-4 text-sm">該当するアカウントがありません。</p>}</div>
    <p className="my-3 text-xs leading-6 text-neutral-500">検索中も、一覧に出ていないアカウントを含めて保存します。「閲覧不可」は表示なし、「閲覧のみ」は表示のみ、「編集可」は表示・編集を許可します。左のチェックとも連動します。ほかのタグの設定は保持します。</p><button type="button" className="rounded-lg bg-[#527ca1] px-5 py-3 text-sm text-white" onClick={() => void save()}>{busy ? "保存中…" : "表示アカウントを保存"}</button>{message && <p role="status" className="mt-3 text-sm">{message}</p>}
  </fieldset>;
}
