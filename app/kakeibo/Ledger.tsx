"use client";

import { useEffect, useRef, useState } from "react";
import CategoryField, {categoryOptions,useCategoryHistory} from "./CategoryField";
import ShareMode from "./ShareMode";
import { exampleMonth } from "./exampleMonth";
import TaskSpaceLink from "./TaskSpaceLink";
import SpendingCharts from "./SpendingCharts";
import { CalendarDays, ChartColumn, ChevronDown, Bus, CarFront, ChevronLeft, ChevronRight, Fuel, Pencil, Store, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import Link from "next/link";
import NewFixedCost from "./NewFixedCost";
import type {Cost} from "./pdfFixed";
import ReviewList from "./ReviewList";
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
type Entry = Omit<typeof blank, "day" | "amount"> & { amount: number; id: string; entry_date: string; created_at: string; fixed_id?: string | null };
const inputTime = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo", dateStyle: "short", timeStyle: "medium",
});
const yen = (n: number) => n.toLocaleString("ja-JP") + "円";
const panel = "min-w-0 rounded-3xl border border-slate-200 bg-white/95 p-5 shadow-sm lg:p-4 xl:p-5";
const field = "mt-1.5 block w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-base font-normal focus:outline-blue-600";

export default function Ledger({ owner, today, initialFilter, seed }: { seed: string; owner: string; today: string; initialFilter: string }) {
  const db = createClient();
  const custom = usePresets(owner, !seed);
  const [filter, setFilter] = useState(initialFilter);
  const [order, setOrder] = useState("date-desc");
  const [active, choose] = useState<Filter|null>(null);
  const { modal, confirmDuplicates } = useDuplicateDialog();
  const [importing, setImporting] = useState(false);
  const [dayIndex, setDayIndex] = useState<number | null>(null);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [draft, setDraft] = useState({ ...blank, scope: initialFilter === "経費" ? "経費" : "家計", day: String(Number(today.slice(-2))) });
  const [editing, setEditing] = useState("");
  const [costs,setCosts]=useState<Cost[]>([]);
  const [fixed,setFixed]=useState<Cost|null>(null);
  const [addingCost,setAddingCost]=useState(false);
  const [costState,setCostState]=useState("loading");
  const [retryCosts,setRetryCosts]=useState(0);
  useEffect(()=>{
    if(!editing||seed)return;
    let live=true;
    async function loadCosts(){
      const list:Cost[]=[];
      while(live){
        const {data,error}=await db.from("household_fixed_costs").select("*")
          .eq("user_id",owner).order("name").order("id").range(list.length,list.length+499);
        if(!live)return;
        if(error){setCostState("error");return;}
        list.push(...data.filter(item=>!item.is_hidden));
        if(data.length<500){setCosts(list);setCostState("ready");return;}
      }
    }
    void loadCosts();
    return ()=>{live=false};
  },[db,owner,editing,seed,retryCosts]);
  const selectedCost=editing&&draft.kind==="支出"?fixed:null;
  const [storedRows, setRows] = useState<Entry[] | null>(null);
  const rows = seed ? exampleMonth(month, seed) : storedRows;
  const history=useCategoryHistory(owner,!seed);
  const choices=categoryOptions([...history,...custom.items.map(t=>t.category),...(rows??[]).map(t=>t.category)]);
  const scopeKey = filter === "経費" ? "business" : filter === "家計" ? "home" : "all";
  const query = "?month=" + month + "&scope=" + scopeKey;
  const [revision, refresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const dayInput = useRef<HTMLInputElement>(null);

  function applyPreset(preset: Pick<typeof blank, "name" | "kind" | "category" | "purpose" | "scope">) {
    setFixed(null);
    setDraft({ ...draft, ...preset });
    dayInput.current?.focus();
    dayInput.current?.select();
  }
  const [year, m] = month.split("-").map(Number);
  const days = new Date(year, m, 0).getDate();

  useEffect(() => {
    if (seed) return;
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
  }, [db, owner, month, days, revision, seed]);

  function reload() {
    setRows(null);
    setFailed(false);
    refresh(n => n + 1);
  }
  function move(delta: number) {
    const date = new Date(year, m - 1 + delta, 1);
    if (date.getFullYear() < 1000 || date.getFullYear() > 9999) return;
    setDayIndex(null);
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
    if (seed || busy || !rows) return;
    if (removeId && !window.confirm("この明細を削除しますか？")) return;
    const { day, amount, name, category, purpose, kind, note } = draft;
    const conversion:Partial<Pick<Cost,'scope'|'category'|'purpose'> & {fixed_id:string;fixed_month:string}>=selectedCost?{fixed_id:selectedCost.id,fixed_month:month+"-01",scope:selectedCost.scope,category:selectedCost.category,purpose:selectedCost.purpose}:{};
    const record = { user_id: owner, scope: draft.scope, entry_date: month + "-" + String(Number(day)).padStart(2, "0"),
      amount: Number(amount), name: name.trim(), category: category.trim(), purpose: kind === "支出" ? purpose.trim() : "", kind, note, ...conversion };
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
        : editing ? table.update(record).eq("id", editing).eq("user_id", owner).is("fixed_id",null) : table.insert(record);
      const { error } = await query.select("id").single();
      if(error?.code==="23505"&&selectedCost){setMessage("この月の固定費はすでに登録されています。明細は変更していません。");return;}
      if (error) throw error;
      setMessage(selectedCost?selectedCost.name+" の固定費に変更しました。":removeId ? "削除しました。" : editing ? "更新しました。" : name + "を登録しました。");
      if (!removeId) {
        if (filter !== "すべて") setFilter(record.scope);
        setDraft({ ...blank, scope: record.scope });
        setFixed(null);
        setEditing("");
      }
      reload();
    } catch { setMessage("変更を確認できませんでした。明細を再読み込みしてください。"); }
    finally { setBusy(false); }
  }
  const [analyzing, setAnalyzing] = useState(false);
  let income = 0, expense = 0;
  const daily = Array<number>(days).fill(0);
  const totals = new Map<string, number>();
  const visible = rows?.filter(row => (filter === "すべて" || (row.scope ?? "家計") === filter) && matchesFilter(row,active));
  const byInput = order.startsWith("input");
  const direction = order.endsWith("asc") ? 1 : -1;
  visible?.sort((a, b) => {
    const date = byInput ? 0 : a.entry_date.localeCompare(b.entry_date);
    return direction * (date || Date.parse(a.created_at) - Date.parse(b.created_at));
  });
  const details = dayIndex === null ? visible : visible?.filter(row =>
    row.kind === "支出" && !row.fixed_id && Number(row.entry_date.slice(-2)) === dayIndex + 1);
  for (const row of visible ?? []) {
    if (row.kind === "収入") income += row.amount;
    else {
      expense += row.amount;
      if (!row.fixed_id) daily[Number(row.entry_date.slice(-2))-1] += row.amount;
      totals.set(row.purpose, (totals.get(row.purpose) ?? 0) + row.amount);
    }
  }
  const convenience = (visible ?? []).filter(row => row.kind === "支出" && row.name === "コンビニご飯");
  const convenienceTotal = convenience.reduce((sum, row) => sum + row.amount, 0);
  const spending = analyzing ? (visible ?? []).filter(row => row.kind !== "収入").sort((a,b) => b.amount-a.amount) : [];
  const categories = new Map<string, number>();
  for (const row of spending) {
    const category = row.category || "未分類";
    categories.set(category, (categories.get(category) ?? 0) + row.amount);
  }
  return <main className="w-full space-y-5 px-4 py-7 text-slate-900 lg:px-6">
    {modal}
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-3xl font-black">家計簿</h1>
        <Link className="rounded-xl bg-slate-900 px-4 py-3 text-sm font-bold text-white"
          href={"/kakeibo/dashboard" + query + (seed ? "&preview=" + seed : "")}>ダッシュボード</Link>
        {!seed && <>
        <TaskSpaceLink month={month} separate={busy||!!editing||importing}/>
        <Link className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm font-bold text-blue-800" href="/kakeibo/recent">直近の一括編集</Link>
        <Link className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm font-bold text-blue-800" href={"/kakeibo/balances?month="+month}>口座残高</Link>
        <Link className="rounded-xl bg-blue-600 px-4 py-3 text-sm font-bold text-white" href={"/kakeibo/fixed?month=" + month}>固定費一覧</Link></>}
        <ShareMode base={"/kakeibo"+query} seed={seed} disabled={busy || importing}/>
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
      <div className="grid items-center gap-5 xl:grid-cols-[auto_minmax(0,1fr)]">
        <dl className="grid w-fit max-w-full grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-6 gap-y-2 tabular-nums">
          {([["収支", income - expense], ["収入", income], ["支出", expense]] as const).map(([label, value]) =>
            <div key={label} className="contents">
              <dt className="text-sm font-medium text-blue-100">{label}</dt>
              <dd className="break-all text-right text-xl font-bold sm:text-2xl">{rows ? yen(value) : "—"}</dd>
            </div>)}
        </dl>
        {visible && <SpendingCharts key={month + filter + (active?.id ?? "")} totals={totals} expense={expense} daily={daily} selected={dayIndex} select={setDayIndex}/>}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-white/20 pt-3 text-sm">
        {Array.from(totals, ([label, value]) => !["消費","浪費","投資"].includes(label) && <span className="break-all" key={label}>{label}　{yen(value)}</span>)}
        {visible && <span className="inline-flex items-center gap-2 font-bold text-amber-200"><Store size={16} aria-hidden/>コンビニご飯　{yen(convenienceTotal)}</span>}
        <button type="button" aria-expanded={analyzing} aria-controls="monthly-analysis"
          onClick={() => setAnalyzing(open => !open)}
          className="ml-auto inline-flex min-h-11 items-center gap-2 rounded-full border border-white/40 bg-white/10 px-4 font-bold hover:bg-white/20">
          <ChartColumn size={17} aria-hidden/>{analyzing ? "分析を閉じる" : "詳しく分析"}
          <ChevronDown size={16} aria-hidden className={analyzing ? "rotate-180" : ""}/>
        </button>
      </div>
      <div id="monthly-analysis" hidden={!analyzing}>
        {analyzing && <div className="mt-4 rounded-2xl bg-white p-4 text-slate-900 tabular-nums sm:p-6">
          <h2 className="font-bold">{year}年{m}月の支出分析 ・ {filter}</h2>
          {!visible ? <p>明細の読み込み待ちです。</p> : !spending.length ? <p className="mt-3">対象の支出はありません。</p> :
            <>
              <p className="mt-1 text-sm text-slate-600">表示中の支出 {spending.length}件 ・ 1件平均 {yen(Math.round(expense / spending.length))}</p>
              <section className="mt-4 rounded-xl border border-blue-200 bg-blue-50 p-4">
                <h3 className="flex items-center gap-2 font-bold text-blue-900"><Store size={18} aria-hidden/>コンビニご飯</h3>
                <div className="mt-2 flex flex-wrap items-baseline gap-x-5 gap-y-1">
                  <strong className="text-2xl text-blue-950">{yen(convenienceTotal)}</strong>
                  <span className="text-sm">支出の{(expense ? convenienceTotal / expense * 100 : 0).toFixed(1)}%</span>
                  <span className="text-sm">{convenience.length}件{convenience.length > 0 && " ・ 1件平均 " + yen(Math.round(convenienceTotal / convenience.length))}</span>
                </div>
                <p className="mt-2 text-xs text-slate-600">明細名が「コンビニご飯」の支出のみ集計</p>
                {convenience.length > 0 && <details className="mt-3 text-sm">
                  <summary className="cursor-pointer font-bold text-blue-800">対象の明細を見る</summary>
                  <ul className="mt-2 max-h-60 divide-y divide-blue-100 overflow-auto">
                    {convenience.map(row => <li key={row.id} className="flex gap-3 py-2">
                      <span className="shrink-0">{Number(row.entry_date.slice(-2))}日</span>
                      <span className="break-all">{row.name}</span>
                      <strong className="ml-auto shrink-0">{yen(row.amount)}</strong>
                    </li>)}
                  </ul>
                </details>}
              </section>
              <div className="mt-5 grid gap-6 text-sm md:grid-cols-2">
                <section>
                  <h3 className="mb-3 font-bold">勘定区分別の内訳</h3>
                  <div className="max-h-72 space-y-3 overflow-auto">
                    {Array.from(categories).sort((a,b) => b[1]-a[1]).map(([name,value]) => {
                      const share = expense ? value / expense * 100 : 0;
                      return <div key={name}>
                        <div className="flex justify-between gap-2"><span className="break-all">{name}</span>
                          <strong className="shrink-0">{yen(value)} <span className="inline-block w-16 text-right text-blue-700">{share.toFixed(1)}%</span></strong></div>
                        <div className="mt-1 h-2 rounded-full bg-slate-100"><div className="h-full rounded-full bg-blue-600" style={{width:share+"%"}}/></div>
                      </div>;
                    })}
                  </div>
                </section>
                <section>
                  <h3 className="mb-1 font-bold">高額な支出 上位5件</h3>
                  <ol className="divide-y divide-slate-100">
                    {spending.slice(0,5).map(row => <li key={row.id} className="flex items-baseline gap-3 py-2">
                      <span className="shrink-0 text-slate-500">{Number(row.entry_date.slice(-2))}日</span>
                      <span className="break-all">{row.name}</span><strong className="ml-auto shrink-0">{yen(row.amount)}</strong>
                    </li>)}
                  </ol>
                </section>
              </div>
            </>}
        </div>}
      </div>
    </section>
    {!seed && <div className="flex flex-wrap items-center gap-2">
    <ReviewList owner={owner} choices={choices} revision={revision} disabled={busy||importing||!!editing} done={value=>{setDayIndex(null);setMonth(value);reload()}}/>
    <Import choices={choices} owner={owner} disabled={busy || !!editing} setImporting={setImporting} done={value => {
      setDayIndex(null); setMonth(value); setDraft({ ...draft, day: "" }); setMessage(""); reload();
    }} />
    {rows && <Filters owner={owner} rows={rows} active={active} choose={choose}/>}
    </div>}
    {failed && <p role="alert" className="rounded-xl bg-red-50 p-4 text-red-800">明細を読み込めませんでした。 <button onClick={reload} className="underline">再読み込み</button></p>}
    <div className={seed ? "" : "grid grid-cols-1 items-start gap-4 lg:grid-cols-[clamp(11rem,16vw,16rem)_clamp(19rem,25vw,25rem)_minmax(0,1fr)]"}>
      {!seed && <>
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
      {addingCost&&<NewFixedCost editingEntry owner={owner} categories={choices} costs={costs}
        row={{...draft,amount:Number(draft.amount),entry_date:month+"-"+draft.day.padStart(2,"0")}}
        close={()=>setAddingCost(false)} created={cost=>{setCosts(old=>[...old,cost]);setFixed(cost);setAddingCost(false)}}/>}
      <form ref={form} className={panel + " scroll-mt-24"} onSubmit={e => { e.preventDefault(); void save(); }}
        onKeyDown={e => {
          if (e.target instanceof HTMLInputElement && e.target.type === "date") return;
          if(e.target instanceof HTMLSelectElement && e.target.hasAttribute("data-category-picker"))return;
          if (e.key !== "Enter" || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
          if (e.repeat) { e.preventDefault(); return; }
          if (!(e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement)) return;
          e.preventDefault();
          const fields = Array.from(e.currentTarget.querySelectorAll<HTMLElement>(
            'input:enabled:not([type=date]), select:enabled:not([data-category-picker]), button[type="submit"]:enabled'
          ));
          const index = fields.indexOf(e.target);
          if (index >= 0) fields[index + (e.shiftKey ? -1 : 1)]?.focus();
        }}>
        <h2 className="mb-4 text-xl font-bold">{editing ? "明細を編集" : "収支を記録"}</h2>
        <fieldset disabled={busy || importing} className="grid min-w-0 grid-cols-2 gap-4 text-sm font-bold lg:gap-3">
          <div>
            <label htmlFor="ledger-day">{year}年{m}月の日付</label>
            <div className="relative">
              <input id="ledger-day" ref={dayInput} required type="number" inputMode="numeric" placeholder="日" min={1} max={days}
                className={field + " pr-11"} {...bind("day")}
                onKeyDown={e => {
                  if (e.key === "Enter" && !e.shiftKey && !e.currentTarget.checkValidity()) {
                    e.preventDefault(); e.stopPropagation(); e.currentTarget.reportValidity(); e.currentTarget.select();
                  }
                }}/>
              <label className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-xl text-blue-700 focus-within:ring-2">
                <CalendarDays size={20} aria-hidden="true"/>
                <input type="date" aria-label="カレンダーから日付を選択" min={month+"-01"} max={month+"-"+days}
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  value={Number(draft.day)>=1 && Number(draft.day)<=days && Number.isInteger(Number(draft.day)) ? month+"-"+String(Number(draft.day)).padStart(2,"0") : ""}
                  onClick={e=>{try { e.currentTarget.showPicker?.(); } catch { /* Native input remains available. */ }}}
                  onChange={e=>{
                    if (!e.currentTarget.validity.valid || !e.target.value.startsWith(month+"-")) return;
                    setDraft({...draft,day:String(Number(e.target.value.slice(-2)))});
                  }}/>
              </label>
            </div>
          </div>
          <label>区分<select className={field} value={draft.kind} onChange={e=>{setFixed(null);setDraft({...draft,kind:e.target.value})}}><option>支出</option><option>収入</option></select></label>
          {editing&&draft.kind==="支出"&&<div className="col-span-2 rounded-xl bg-blue-50 p-3">
            <label>固定費
              <select className={field} disabled={costState!=="ready"} value={selectedCost?.id??""} onChange={e=>setFixed(costs.find(c=>c.id===e.target.value)??null)}>
                <option value="">{costState==="loading"?"読み込み中…":"通常の支出"}</option>
                {costs.map(cost=>{
                  const used=rows?.some(r=>r.fixed_id===cost.id);
                  return <option key={cost.id} value={cost.id} disabled={used}>{cost.name}（{cost.scope}・{cost.category}）{used?" 今月登録済み":""}</option>;
                })}
              </select>
            </label>
            {costState==="error"?<button type="button" className="mt-2 underline" onClick={()=>{setCostState("loading");setRetryCosts(n=>n+1)}}>固定費の読み込みに失敗しました。再試行</button>:
              <button type="button" disabled={costState!=="ready"} className="mt-2 py-1 text-blue-700" onClick={()=>{
                if(!dayInput.current?.reportValidity())return;
                setAddingCost(true);
              }}>＋ 固定費を新規追加</button>}
            {selectedCost&&<p className="mt-1 break-all text-sm font-normal">{selectedCost.scope}・{selectedCost.category}・{selectedCost.purpose} として{m}月の固定費に反映します。</p>}
          </div>}
          {!selectedCost&&<div className="col-span-2 flex gap-2">{["家計","経費"].map(scope =>
            <button type="button" key={scope} aria-pressed={draft.scope === scope} onClick={() => setDraft({...draft,scope})}
              className={"flex-1 rounded-xl border py-2 " + (draft.scope === scope ? tone(scope) + " ring-2 ring-current" : "border-slate-200 text-slate-500")}>{scope}</button>)}</div>}
          <label className="col-span-2">名称<input required maxLength={150} className={field} {...bind("name")}/></label>
          <label className="col-span-2">税込金額（円）<input type="number" inputMode="numeric" required min={1} max={999999999} className={field} {...bind("amount")}/></label>
          {!selectedCost&&<div>勘定区分<CategoryField aria-label="勘定区分" required options={choices} className={field} {...bind("category")}/></div>}
          {!selectedCost&&draft.kind === "支出" && <label>用途区分<input required list="purposes" maxLength={60} className={field} {...bind("purpose")}/></label>}
          <datalist id="purposes"><option value="消費"/><option value="浪費"/><option value="投資"/></datalist>
          <label className="col-span-2">備考（任意）<input maxLength={1000} className={field} {...bind("note")}/></label>
          <button type="submit" disabled={!rows} className="col-span-2 rounded-xl bg-blue-600 py-3 text-base text-white disabled:opacity-50">{busy ? "処理中…" : selectedCost?"固定費に変更する":editing ? "更新する" : "確定して追加"}</button>
          {editing && <button type="button" className="col-span-2" onClick={() => { setEditing(""); setFixed(null); setDraft({...blank, scope: filter === "経費" ? "経費" : "家計"}); }}>編集をやめる</button>}
        </fieldset>
        <p role="status" className="mt-2 text-sm">{message}</p>
      </form></>}
      <section className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-bold">{m}月{dayIndex !== null && (dayIndex+1)+"日"}の明細 {details && <small className="text-slate-500">{filter}・{active && active.label+"・"}{details.length}件</small>}</h2>
          {dayIndex !== null && <button type="button" className="rounded-full bg-blue-50 px-3 py-2 text-sm font-bold text-blue-800" onClick={() => setDayIndex(null)}>固定費を除く支出 {yen(daily[dayIndex])}　月全体に戻す ×</button>}
          <select aria-label="明細の並び順" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            value={order} onChange={e => setOrder(e.target.value)}>
            <option value="date-desc">日付 ↓ 降順</option>
            <option value="date-asc">日付 ↑ 昇順</option>
            <option value="input-desc">入力日時 ↓ 降順</option>
            <option value="input-asc">入力日時 ↑ 昇順</option>
          </select>
        </div>
        {!rows && !failed && <p className="py-6">読み込み中…</p>}
        {details?.length === 0 && <p className="py-8 text-center text-slate-500">該当する明細はありません。</p>}
        {details?.map(row => <article key={row.id} className="mt-4 border-t border-slate-200 pt-4">
          <div className="flex items-start justify-between gap-3">
            <strong className="break-all">{Number(row.entry_date.slice(-2))}日　{row.name}</strong>
            <strong className={row.kind === "収入" ? "shrink-0 text-teal-700" : "shrink-0"}>{row.kind === "収入" ? "＋" : "−"}{yen(row.amount)}</strong>
          </div>
          <div className="flex items-center justify-between gap-2 text-sm text-slate-600">
            <span className="break-all"><b className={"mr-2 rounded-md px-2 py-1 text-xs " + tone(row.scope)}>{row.scope ?? "家計"}</b>{[row.kind, row.category, row.purpose].filter(Boolean).join(" ・ ")}</span>
            {!seed && (row.fixed_id ? <Link className="shrink-0 py-3 font-bold text-blue-700" href={"/kakeibo/fixed?month=" + month}>固定費を編集</Link> :
            <fieldset disabled={busy || !!editing || importing} className="flex shrink-0 disabled:opacity-40">
              <button aria-label={row.name+"を編集"} className="p-3 text-blue-700" onClick={() => {
                setDraft({ ...row, day: String(Number(row.entry_date.slice(-2))), amount: String(row.amount) });
                setCostState("loading"); setFixed(null); setEditing(row.id); setMessage(""); form.current?.scrollIntoView();
              }}><Pencil size={17}/></button>
              <button aria-label={row.name+"を削除"} className="p-3" onClick={() => void save(row.id)}><Trash2 size={17}/></button>
            </fieldset>)}
          </div>
          {byInput && <time dateTime={row.created_at} className="block text-xs text-slate-500">入力日時　{inputTime.format(new Date(row.created_at))}</time>}
          {row.note && <p className="break-all text-sm text-slate-600">{row.note}</p>}
        </article>)}
      </section>
    </div>
  </main>;
}
