"use client";

import { useEffect, useRef, useState } from "react";
import { Bus, CarFront, ChevronLeft, ChevronRight, Fuel, Pencil, Store, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import Link from "next/link";
import Import from "./Import";
import Filters, { matchesFilter, type Filter } from "./Filters";
import { usePresets } from "./Presets";
import { sameEntry, useDuplicateDialog } from "./DuplicateDialog";

const presets = [
  ["コンビニ", "コンビニご飯", "食費", "浪費", Store],
  ["ガソリン", "ガソリン代", "車関係", "消費", Fuel],
  ["駐車場", "駐車場代", "交通費", "消費", CarFront],
  ["公共交通機関", "公共交通機関", "交通費", "消費", Bus],
] as const;
const blank = { day: "", name: "", amount: "", kind: "支出", category: "", purpose: "", note: "", scope: "家計" };
const tone = (scope: string) => scope === "経費"
  ? "border-violet-200 bg-violet-100 text-violet-900 hover:bg-violet-200"
  : "border-teal-200 bg-teal-100 text-teal-900 hover:bg-teal-200";
type Entry = Omit<typeof blank, "day" | "amount"> & { amount: number; id: string; entry_date: string; fixed_id?: string | null };
const yen = (n: number) => n.toLocaleString("ja-JP") + "円";
const panel = "min-w-0 rounded-3xl border border-slate-200 bg-white/95 p-5 shadow-sm lg:p-4 xl:p-5";
const field = "mt-1.5 block w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-base font-normal focus:outline-blue-600";

export default function Ledger({ owner, today, initialFilter }: { owner: string; today: string; initialFilter: string }) {
  const db = createClient();
  const custom = usePresets(owner);
  const [filter, setFilter] = useState(initialFilter);
  const [active, choose] = useState<Filter|null>(null);
  const { modal, confirmDuplicates } = useDuplicateDialog();
  const [importing, setImporting] = useState(false);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [draft, setDraft] = useState({ ...blank, scope: initialFilter === "経費" ? "経費" : "家計", day: String(Number(today.slice(-2))) });
  const [editing, setEditing] = useState("");
  const [rows, setRows] = useState<Entry[] | null>(null);
  const [revision, refresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const dayInput = useRef<HTMLInputElement>(null);

  function applyPreset(preset: Pick<typeof blank, "name" | "kind" | "category" | "purpose" | "scope">) {
    setDraft({ ...draft, ...preset });
    dayInput.current?.focus();
    dayInput.current?.select();
  }
  const [year, m] = month.split("-").map(Number);
  const days = new Date(year, m, 0).getDate();

  useEffect(() => {
    let active = true;
    async function load() {
      const list: Entry[] = [];
      while (active) {
        const { data, error } = await db.from("household_entries").select("*").eq("user_id", owner)
          .gte("entry_date", month + "-01").lte("entry_date", month + "-" + days)
          .order("entry_date", { ascending: false }).order("created_at", { ascending: false })
          .order("id").range(list.length, list.length + 499);
        if (!active) return;
        if (error) { setFailed(true); return; }
        list.push(...data);
        if (data.length < 500) { setRows(list); return; }
      }
    }
    void load();
    return () => { active = false; };
  }, [db, owner, month, days, revision]);

  function reload() {
    setRows(null);
    setFailed(false);
    refresh(n => n + 1);
  }
  function move(delta: number) {
    const date = new Date(year, m - 1 + delta, 1);
    if (date.getFullYear() < 1000 || date.getFullYear() > 9999) return;
    setMonth(date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0"));
    setDraft({ ...draft, day: "" });
    setMessage("");
    reload();
  }
  function bind(key: keyof typeof blank) {
    return { value: draft[key], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setDraft({ ...draft, [key]: e.target.value }) };
  }
  async function save(removeId?: string) {
    if (busy || !rows) return;
    if (removeId && !window.confirm("この明細を削除しますか？")) return;
    const { day, amount, name, category, purpose, kind, note } = draft;
    const record = { user_id: owner, scope: draft.scope, entry_date: month + "-" + String(Number(day)).padStart(2, "0"),
      amount: Number(amount), name: name.trim(), category: category.trim(), purpose: kind === "支出" ? purpose.trim() : "", kind, note };
    if (!removeId && (!record.name || !record.category || (kind === "支出" && !record.purpose))) {
      setMessage("名称と区分は空白以外で入力してください。"); return;
    }
    setBusy(true);
    setMessage("");
    try {
      const table = db.from("household_entries");
      if (!removeId) {
        const { data, error } = await db.from("household_entries").select("*")
          .match({ user_id: owner, entry_date: record.entry_date, amount: record.amount, kind });
        if (error) { setMessage("重複を確認できなかったため保存していません。もう一度お試しください。"); return; }
        const matches = data.filter(row => row.id !== editing && sameEntry(row, record));
        if (!await confirmDuplicates(matches, editing ? "更新" : "登録")) return;
      }
      const query = removeId ? table.delete().eq("id", removeId).eq("user_id", owner)
        : editing ? table.update(record).eq("id", editing).eq("user_id", owner) : table.insert(record);
      const { error } = await query.select("id").single();
      if (error) throw error;
      setMessage(removeId ? "削除しました。" : editing ? "更新しました。" : name + "を登録しました。");
      if (!removeId) {
        if (filter !== "すべて") setFilter(record.scope);
        setDraft({ ...blank, scope: record.scope });
        setEditing("");
      }
      reload();
    } catch { setMessage("変更を確認できませんでした。明細を再読み込みしてください。"); }
    finally { setBusy(false); }
  }
  let income = 0, expense = 0;
  const totals = new Map<string, number>();
  const visible = rows?.filter(row => (filter === "すべて" || (row.scope ?? "家計") === filter) && matchesFilter(row,active));
  for (const row of visible ?? []) {
    if (row.kind === "収入") income += row.amount;
    else {
      expense += row.amount;
      totals.set(row.purpose, (totals.get(row.purpose) ?? 0) + row.amount);
    }
  }
  return <main className="w-full space-y-5 px-4 py-7 text-slate-900 lg:px-6">
    {modal}
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-3xl font-black">家計簿</h1>
        <Link className="rounded-xl bg-slate-900 px-4 py-3 text-sm font-bold text-white"
          href={"/kakeibo/dashboard?month=" + month + (filter === "経費" ? "&scope=business" : filter === "家計" ? "&scope=home" : "")}>ダッシュボード</Link>
        <Link className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm font-bold text-blue-800" href="/kakeibo/recent">直近の一括編集</Link>
        <Link className="rounded-xl bg-blue-600 px-4 py-3 text-sm font-bold text-white" href={"/kakeibo/fixed?month=" + month}>固定費一覧</Link>
      </div>
      <fieldset disabled={busy || !!editing || importing} className="flex items-center gap-3 rounded-full bg-white px-2 font-bold shadow-sm">
        <button aria-label="前月" className="p-2" onClick={() => move(-1)}><ChevronLeft /></button>
        {year}年{m}月
        <button aria-label="翌月" className="p-2" onClick={() => move(1)}><ChevronRight /></button>
      </fieldset>
    </div>
    <section className="rounded-3xl bg-linear-to-br from-slate-950 to-blue-900 p-5 text-white sm:p-7">
      <div className="mb-4 flex gap-2">
        {["すべて","家計","経費"].map(scope => <button key={scope} aria-pressed={filter === scope}
          disabled={busy || importing} onClick={() => {
            setFilter(scope);
            if (!editing && scope !== "すべて") setDraft({ ...draft, scope });
          }} className={"rounded-full px-5 py-2 text-sm font-bold " + (filter === scope ? "bg-white text-blue-950" : "bg-white/15 text-white")}>{scope}</button>)}
      </div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        {([["収支", income - expense], ["収入", income], ["支出", expense]] as const).map(([label, value], i) =>
          <div key={label} className={i === 0 ? "col-span-2 sm:col-span-1" : ""}><div className="text-sm text-blue-100">{label}</div>
            <strong className="text-xl tabular-nums sm:text-3xl">{rows ? yen(value) : "—"}</strong></div>)}
      </div>
      {!!totals.size && <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2 border-t border-white/20 pt-4 text-sm">
        {Array.from(totals, ([label, value]) => <span className="break-all" key={label}>{label}　{yen(value)}</span>)}</div>}
    </section>
    <div className="flex flex-wrap items-center gap-2">
    <Import owner={owner} disabled={busy || !!editing} setImporting={setImporting} done={value => {
      setMonth(value); setDraft({ ...draft, day: "" }); setMessage(""); reload();
    }} />
    {rows && <Filters owner={owner} rows={rows} active={active} choose={choose}/>}
    </div>
    {failed && <p role="alert" className="rounded-xl bg-red-50 p-4 text-red-800">明細を読み込めませんでした。 <button onClick={reload} className="underline">再読み込み</button></p>}
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[clamp(11rem,16vw,16rem)_clamp(19rem,25vw,25rem)_minmax(0,1fr)]">
      <section className={panel}>
        <h2 className="mb-2 text-xl font-bold">プリセット</h2>
        <Link href="/kakeibo/presets" className="mb-3 inline-block text-sm font-bold text-blue-700 underline">プリセット管理</Link>
        {custom.error && <p className="mb-3 text-sm text-red-700">追加プリセットを読み込めませんでした。<button type="button" onClick={custom.reload}>再読み込み</button></p>}
        <fieldset disabled={busy || importing} className="grid min-w-0 grid-cols-2 gap-2 text-sm font-bold sm:grid-cols-4 lg:grid-cols-1">
            {presets.map(([label, name, category, purpose, Icon]) =>
              <button key={label} type="button" className={"flex flex-wrap items-center justify-center gap-1 rounded-xl border p-2 " + tone(draft.scope)}
                onClick={() => applyPreset({ name, kind: "支出", category, purpose, scope: draft.scope })}><Icon size={17}/>{label}<small>{draft.scope}</small></button>)}
            {custom.items.map(({ id, label, name, kind, category, purpose, scope = "家計" }) =>
              <button key={id} type="button" className={"break-all rounded-xl border p-2 " + tone(scope)}
                onClick={() => applyPreset({ name, kind, category, purpose, scope })}>{label} <small>{scope}</small></button>)}
        </fieldset>
      </section>
      <form ref={form} className={panel + " scroll-mt-24"} onSubmit={e => { e.preventDefault(); void save(); }}
        onKeyDown={e => {
          if (e.key !== "Enter" || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
          if (e.repeat) { e.preventDefault(); return; }
          if (!(e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement)) return;
          e.preventDefault();
          const fields = Array.from(e.currentTarget.querySelectorAll<HTMLElement>(
            'input:enabled, select:enabled, button[type="submit"]:enabled'
          ));
          const index = fields.indexOf(e.target);
          if (index >= 0) fields[index + (e.shiftKey ? -1 : 1)]?.focus();
        }}>
        <h2 className="mb-4 text-xl font-bold">{editing ? "明細を編集" : "収支を記録"}</h2>
        <fieldset disabled={busy || importing} className="grid min-w-0 grid-cols-2 gap-4 text-sm font-bold lg:gap-3">
          <label>{year}年{m}月の日付<input ref={dayInput} required type="number" inputMode="numeric" placeholder="日" min={1} max={days} className={field} {...bind("day")}/></label>
          <label>区分<select className={field} {...bind("kind")}><option>支出</option><option>収入</option></select></label>
          <div className="col-span-2 flex gap-2">{["家計","経費"].map(scope =>
            <button type="button" key={scope} aria-pressed={draft.scope === scope} onClick={() => setDraft({...draft,scope})}
              className={"flex-1 rounded-xl border py-2 " + (draft.scope === scope ? tone(scope) + " ring-2 ring-current" : "border-slate-200 text-slate-500")}>{scope}</button>)}</div>
          <label className="col-span-2">名称<input required maxLength={150} className={field} {...bind("name")}/></label>
          <label className="col-span-2">税込金額（円）<input type="number" inputMode="numeric" required min={1} max={999999999} className={field} {...bind("amount")}/></label>
          <label>勘定区分<input required list="categories" maxLength={60} className={field} {...bind("category")}/></label>
          <datalist id="categories">{["食費","車関係","交通費","日用品","給与"].map(v => <option key={v} value={v}/>)}</datalist>
          {draft.kind === "支出" && <label>用途区分<input required list="purposes" maxLength={60} className={field} {...bind("purpose")}/></label>}
          <datalist id="purposes"><option value="消費"/><option value="浪費"/><option value="投資"/></datalist>
          <label className="col-span-2">備考（任意）<input maxLength={1000} className={field} {...bind("note")}/></label>
          <button type="submit" disabled={!rows} className="col-span-2 rounded-xl bg-blue-600 py-3 text-base text-white disabled:opacity-50">{busy ? "処理中…" : editing ? "更新する" : "確定して追加"}</button>
          {editing && <button type="button" className="col-span-2" onClick={() => { setEditing(""); setDraft({...blank, scope: filter === "経費" ? "経費" : "家計"}); }}>編集をやめる</button>}
        </fieldset>
        <p role="status" className="mt-2 text-sm">{message}</p>
      </form>
      <section className={panel}>
        <h2 className="text-xl font-bold">{m}月の明細 {visible && <small className="text-slate-500">{filter}・{active && active.label+"・"}{visible.length}件</small>}</h2>
        {!rows && !failed && <p className="py-6">読み込み中…</p>}
        {visible?.length === 0 && <p className="py-8 text-center text-slate-500">該当する明細はありません。</p>}
        {visible?.map(row => <article key={row.id} className="mt-4 border-t border-slate-200 pt-4">
          <div className="flex items-start justify-between gap-3">
            <strong className="break-all">{Number(row.entry_date.slice(-2))}日　{row.name}</strong>
            <strong className={row.kind === "収入" ? "shrink-0 text-teal-700" : "shrink-0"}>{row.kind === "収入" ? "＋" : "−"}{yen(row.amount)}</strong>
          </div>
          <div className="flex items-center justify-between gap-2 text-sm text-slate-600">
            <span className="break-all"><b className={"mr-2 rounded-md px-2 py-1 text-xs " + tone(row.scope)}>{row.scope ?? "家計"}</b>{[row.kind, row.category, row.purpose].filter(Boolean).join(" ・ ")}</span>
            {row.fixed_id ? <Link className="shrink-0 py-3 font-bold text-blue-700" href={"/kakeibo/fixed?month=" + month}>固定費を編集</Link> :
            <fieldset disabled={busy || !!editing || importing} className="flex shrink-0 disabled:opacity-40">
              <button aria-label={row.name+"を編集"} className="p-3 text-blue-700" onClick={() => {
                setDraft({ ...row, day: String(Number(row.entry_date.slice(-2))), amount: String(row.amount) });
                setEditing(row.id); setMessage(""); form.current?.scrollIntoView();
              }}><Pencil size={17}/></button>
              <button aria-label={row.name+"を削除"} className="p-3" onClick={() => void save(row.id)}><Trash2 size={17}/></button>
            </fieldset>}
          </div>
          {row.note && <p className="break-all text-sm text-slate-600">{row.note}</p>}
        </article>)}
      </section>
    </div>
  </main>;
}
