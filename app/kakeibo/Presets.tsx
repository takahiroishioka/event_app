"use client";

import Link from "next/link";
import { useState, useEffect } from "react";
import { createClient } from "@/lib/supabase/client";

type Preset = { scope: string; id: string; label: string; name: string; kind: string; category: string; purpose: string };

export function usePresets(owner: string, enabled = true) {
  const [items, setItems] = useState<Preset[]>([]);
  const [error, setError] = useState(false);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    createClient().from("household_presets").select("*").eq("user_id", owner).order("label")
      .then(({ data, error }) => {
        if (active) { setError(!!error); setItems(data ?? []); }
      });
    return () => { active = false; };
  }, [owner, version, enabled]);
  return { items, error, reload: () => setVersion(v => v + 1) };
}

export default function Presets({ owner }: { owner: string }) {
  const { items, error, reload } = usePresets(owner);
  const [editing, edit] = useState<Preset | null>(null);
  const [kind, setKind] = useState("支出");
  const [revision, reset] = useState(0);
  function start(item: Preset | null) {
    edit(item);
    setKind(item?.kind ?? "支出");
    reset(n => n + 1);
  }
  const [busy, setBusy] = useState(false);
  const [message, tell] = useState("");
  const field = "mt-1 block w-full rounded-xl border border-slate-300 p-3 font-normal";
  async function change(data?: FormData, remove?: Preset) {
    if (busy || (remove && !confirm(remove.label + "をプリセットから削除しますか？"))) return;
    const value = (key: string) => String(data?.get(key) ?? "").trim();
    const record = { user_id: owner, scope: value("scope"), label: value("label"), name: value("name"), kind: value("kind"),
      category: value("category"), purpose: value("kind") === "支出" ? value("purpose") : "" };
    const table = createClient().from("household_presets");
    setBusy(true);
    const query = remove ? table.delete().eq("id", remove.id).eq("user_id", owner)
      : editing ? table.update(record).eq("id", editing.id).eq("user_id", owner) : table.insert(record);
    const { error } = await query.select("id").single();
    setBusy(false);
    if (error) return tell(error.code === "23505" ? "同じボタン名が登録されています。" : "保存できませんでした。入力内容と接続を確認してください。");
    tell(remove ? "削除しました。" : "保存しました。");
    if (!remove) start(null);
    reload();
  }
  return <main className="mx-auto w-full max-w-2xl space-y-5 px-4 py-8 text-slate-900">
    <Link href="/kakeibo" className="text-blue-700">← 家計簿に戻る</Link>
    <h1 className="text-2xl font-bold">プリセット管理</h1>
    <p>追加したボタンは自分の家計簿だけに表示されます。過去の明細は変わりません。</p>
    {error && <p role="alert">プリセットを読み込めませんでした。<button onClick={reload} className="underline">再読み込み</button></p>}
    <form key={revision} className="rounded-3xl bg-white p-6 shadow-sm" onSubmit={e => {
      e.preventDefault();
      const form = e.currentTarget;
      void change(new FormData(form));
    }}>
      <fieldset disabled={busy || error} className="grid gap-4 font-bold sm:grid-cols-2">
        <label>ボタン名<input name="label" defaultValue={editing?.label} placeholder="カフェ" className={field} maxLength={30} required /></label>
        <label>明細の名称<input name="name" defaultValue={editing?.name} placeholder="スタバ" className={field} maxLength={150} required /></label>
        <label>家計／経費<select name="scope" defaultValue={editing?.scope ?? "家計"} className={field}><option>家計</option><option>経費</option></select></label>
        <label>区分<select name="kind" value={kind} className={field} onChange={e => setKind(e.target.value)}><option>支出</option><option>収入</option></select></label>
        <label>勘定区分<input name="category" defaultValue={editing?.category} placeholder="食費" className={field} maxLength={60} required /></label>
        <label>用途区分（支出のみ）<input name="purpose" disabled={kind === "収入"} defaultValue={editing?.purpose} placeholder="消費" className={field} maxLength={60} required /></label>
        <button className="self-end rounded-xl bg-blue-600 p-3 text-white">{editing ? "更新する" : "追加する"}</button>
        {editing && <button type="button" onClick={() => start(null)}>編集をやめる</button>}
      </fieldset>
    </form>
    <p role="status">{message}</p>
    {items.map(item => <div key={item.id} className="flex flex-wrap items-center gap-3 rounded-2xl bg-white p-5 shadow-sm">
      <div className="mr-auto break-all"><strong>{item.label}</strong><p className="text-sm">{[item.scope,item.name,item.kind,item.category,item.purpose].filter(Boolean).join(" ・ ")}</p></div>
      <button disabled={busy} onClick={() => { start(item); tell(""); window.scrollTo(0,0); }} className="text-blue-700">編集</button>
      <button disabled={busy || !!editing} onClick={() => void change(undefined,item)} className="text-red-700">削除</button>
    </div>)}
  </main>;
}
