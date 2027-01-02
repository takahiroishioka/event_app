"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { paymentDate, parseAmount } from "./amount";
import { moveVisible, parseTags } from "./ordering";
import { sameEntry, useDuplicateDialog } from "../DuplicateDialog";

type Cost = { is_hidden?: boolean; scope: string; id: string; name: string; category: string; purpose: string; payment_day: number; tags?: string[]; sort_order?: number | null; memo?: string };

const chip = (on: boolean) => "rounded-full border px-3 py-1 text-sm break-all " +
  (on ? "border-blue-700 bg-blue-700 text-white" : "border-slate-200 bg-white text-slate-700");
const toggle = (list: string[], tag: string) => list.includes(tag) ? list.filter(t => t !== tag) : [...list, tag];
type Amounts = Record<string, number>;
const yen = (value: number) => value.toLocaleString("ja-JP") + "円";
const field = "mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2.5 font-normal";
const action = "rounded-xl bg-blue-600 px-4 py-3 font-bold text-white disabled:opacity-50";

function Cell({ cost, month, value, save, mark }: {
  cost: Cost; month: string; value?: number;
  save: (value: number) => Promise<boolean | null>; mark: (dirty: boolean) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const busy = status === "保存中";
  function reset() { setDraft(null); mark(false); setStatus(""); }
  async function commit() {
    if (draft === null || busy) return;
    const next = parseAmount(draft);
    if (next === null) { setStatus("整数で入力"); return; }
    if (next === (value ?? 0)) return reset();
    if (!next && !confirm(month + " の「" + cost.name + "」を明細から削除しますか？")) return reset();
    setStatus("保存中");
    const result = await save(next);
    if (result) reset();
    else setStatus(result === null ? "未保存" : "保存失敗");
  }
  return <td className="border-b border-r border-slate-200 p-1">
    <input aria-label={cost.name + " " + month + "の金額"} inputMode="numeric" disabled={busy}
      className="w-full min-w-0 rounded-md px-1 py-2 text-right text-xs 2xl:text-sm tabular-nums placeholder:text-slate-300 focus:bg-white focus:outline-2 focus:outline-blue-600"
      placeholder="—" value={draft ?? value?.toLocaleString("ja-JP") ?? ""}
      onFocus={e => e.target.select()}
      onChange={e => { setDraft(e.target.value); mark(true); setStatus(""); }}
      onBlur={commit} onKeyDown={e => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") reset();
      }}/>
    {status && <div role="status" className="text-center text-xs text-red-700">{status}
      {!busy && <button className="ml-1 underline" onClick={reset}>戻す</button>}</div>}
  </td>;
}

export default function FixedCosts({ owner, month }: { owner: string; month: string }) {
  const db = createClient();
  const { modal, confirmDuplicates } = useDuplicateDialog();
  const [year, setYear] = useState(Number(month.slice(0,4)));
  const [items, setItems] = useState<Cost[]>([]);
  const [values, setValues] = useState<Amounts>({});
  const [pending, setPending] = useState(new Set<string>());
  const [state, setState] = useState("loading");
  const [message, tell] = useState("");
  const editor=useRef<HTMLDialogElement>(null);
  const [editing, edit] = useState<Cost | null>(null);
  const [writing, setWriting] = useState(false);
  const [revision, refresh] = useState(0);
  const locked = pending.size > 0 || writing;
  const months = Array.from({ length: 12 }, (_, i) => year + "-" + String(i+1).padStart(2,"0"));
  const [tagText, setTagText] = useState("");
  const [category, setCategory] = useState("");
  const [filters, setFilters] = useState<string[]>([]);
  const [drag, setDrag] = useState<{from: number; to: number} | null>(null);
  const tags = [...new Set(items.flatMap(item => item.tags ?? []))];
  const draft = parseTags(tagText);
  const [showHidden,setShowHidden]=useState(false);
  const hiddenCount=items.filter(item=>item.is_hidden).length;
  const filtered = items.filter(item => (!category || category === item.category) &&
    filters.every(tag => item.tags?.includes(tag)));
  const visible = filtered.filter(item=>showHidden||!item.is_hidden);
  const totals = months.map(m => filtered.reduce((sum, item) => sum + (values[item.id + m] ?? 0), 0));

  async function toggleVisibility(cost:Cost){
    if(locked||drag)return;
    setWriting(true);
    try{
      const hidden=!cost.is_hidden;
      const {error}=await db.from("household_fixed_costs").update({is_hidden:hidden})
        .eq("user_id",owner).eq("id",cost.id).select("id").single();
      if(error)throw error;
      setItems(old=>old.map(item=>item.id===cost.id?{...item,is_hidden:hidden}:item));
      if(!hidden&&hiddenCount===1)setShowHidden(false);
      tell(cost.name+(hidden?"を非表示にしました。登録済みの支出は残ります。":"を再表示しました。"));
    }catch{tell("表示設定を保存できませんでした。");}
    finally{setWriting(false);}
  }

  async function move(from: number, to: number) {
    const ordered = moveVisible(items, visible, from, to);
    if (locked || ordered === items) return;
    setWriting(true);
    try {
      const { error } = await db.rpc("reorder_household_fixed_costs", { ids: ordered.map(item => item.id) });
      if (error) throw error;
      setItems(ordered);
      tell("並び順を保存しました。");
    } catch {
      tell("並び順を保存できませんでした。固定費のタグ・並び順用SQLと通信状況をご確認ください。");
    } finally {
      setWriting(false);
    }
  }

  useEffect(() => {
    let active = true;
    async function load() {
      const costs: Cost[] = [];
      const amounts: Amounts = {};
      for (let offset = 0; active; offset += 500) {
        const { data, error } = await db.from("household_fixed_costs").select("*").eq("user_id",owner)
          .order("created_at").order("id").range(offset,offset+499);
        if (error) throw error;
        costs.push(...data);
        if (data.length < 500) break;
      }
      for (let offset = 0; active; offset += 500) {
        const { data, error } = await db.from("household_entries").select("fixed_id,fixed_month,amount")
          .eq("user_id",owner).gte("fixed_month",year+"-01-01").lte("fixed_month",year+"-12-01")
          .order("id").range(offset,offset+499);
        if (error) throw error;
        for (const row of data) amounts[row.fixed_id + row.fixed_month.slice(0,7)] = row.amount;
        if (data.length < 500) break;
      }
      costs.sort((a,b) => (a.sort_order ?? Infinity) - (b.sort_order ?? Infinity));
      if (active) { setItems(costs); setValues(amounts); setState("ready"); }
    }
    void load().catch(() => { if (active) setState("error"); });
    return () => { active = false; };
  }, [db, owner, year, revision]);

  useEffect(() => {
    if (!locked) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = true; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [locked]);

  function changeYear(next: number) {
    setState("loading"); setYear(next); refresh(n => n + 1); tell("");
  }
  async function saveAmount(cost: Cost, m: string, amount: number) {
    const key = cost.id + m;
    const table = db.from("household_entries");
    const match = { user_id: owner, fixed_id: cost.id, fixed_month: m + "-01" };
    if (amount) {
      const { data, error } = await db.from("household_entries").select("*").eq("user_id",owner)
        .gte("entry_date",m+"-01").lte("entry_date",paymentDate(m,31)).eq("kind","支出")
        .in("amount", [amount, values[key] ?? amount]);
      if (error) return false;
      const current = data.find(row => row.fixed_id === cost.id);
      const candidate = current ? { ...current, amount } : {
        entry_date: paymentDate(m,cost.payment_day), name: cost.name, category: cost.category,
        scope: cost.scope, purpose: cost.purpose, kind: "支出", amount, note: "",
      };
      const matches = data.filter(row => row.fixed_id !== cost.id && sameEntry(row,candidate));
      if (!await confirmDuplicates(matches, current ? "更新" : "登録")) return null;
    }
    const query = !amount ? table.delete().match(match).eq("amount",values[key])
      : values[key] ? table.update({ amount }).match(match).eq("amount",values[key])
      : table.insert({ ...match, amount, name: cost.name, entry_date: paymentDate(m,cost.payment_day),
        scope: cost.scope, category: cost.category, purpose: cost.purpose, kind: "支出" });
    const { error } = await query.select("id").single();
    if (error) { tell("保存できませんでした。入力を控えてから再読み込みし、金額を確認してください。"); return false; }
    setValues(old => {
      const next = { ...old };
      if (amount) next[key] = amount; else delete next[key];
      return next;
    });
    tell(m + "　" + cost.name + (amount ? "　" + yen(amount) + "を保存しました。" : "を削除しました。"));
    return true;
  }

  function startEditing(cost: Cost | null, focusMemo = false) {
    tell("");
    if (editing?.id !== cost?.id) {
      edit(cost);
      setTagText((cost?.tags ?? []).join("、"));
    }
    requestAnimationFrame(()=>{
      const dialog=editor.current;
      if(!dialog)return;
      if(!dialog.open)dialog.showModal();
      dialog.querySelector<HTMLElement>(focusMemo?"#fixed-memo":"input[name=name]")?.focus();
    });

  }

  async function saveItem(form: HTMLFormElement) {
    const data = new FormData(form);
    const text = (key: string) => String(data.get(key) ?? "").trim();
    const record = { user_id: owner, scope: text("scope"), name: text("name"), category: text("category"),
        ...(draft.length || editing?.tags ? { tags: draft } : {}),
        ...(text("memo") || editing?.memo ? { memo: text("memo") } : {}),
        purpose: text("purpose"), payment_day: Number(text("day")) };
    setWriting(true);
    const table = db.from("household_fixed_costs");
    const query = editing ? table.update(record).eq("id",editing.id).eq("user_id",owner) : table.insert(record);
    const { data: result, error } = await query.select("*").single();
    setWriting(false);
    if (error) {
      if (error.code === "PGRST204" && error.message.includes("memo")) {
        tell("固定費メモ用のSQLを適用してから保存してください。");
      } else tell(error.code === "23505" ? "同じ勘定区分と名称の項目があります。非表示の項目もご確認ください。" : "項目を保存できませんでした。");
      return;
    }
    setItems(old => editing ? old.map(item => item.id === editing.id ? result : item) : [...old,result]);
    setTagText("");
    form.reset(); editor.current?.close(); edit(null); tell(record.name + "を保存しました。");
  }

  return <main className="flex h-dvh w-full min-w-0 flex-col gap-2 overflow-auto bg-slate-50 p-2 text-slate-900 lg:p-3">
    {modal}
    <div className="flex flex-wrap items-center gap-2 text-sm sm:gap-4">
      <Link className="font-bold text-blue-700" onClick={e => { if (locked) e.preventDefault(); }} href={"/kakeibo?month=" + year + month.slice(4)}>← 家計簿に戻る</Link>
      <h1 className="mr-auto text-lg font-black">固定費一覧</h1>
      {state!=="loading"&&state!=="error"&&<button disabled={locked} className="rounded-lg bg-blue-700 px-3 py-2 font-bold text-white disabled:opacity-50" onClick={()=>startEditing(null)}>＋ 項目を追加</button>}
      <fieldset disabled={locked} className="flex items-center gap-4 rounded-full bg-white px-4 py-2 font-bold shadow-sm">
        <button disabled={year <= 1000} onClick={() => changeYear(year-1)}>‹ 前年</button>
        <span>{year}年</span><button disabled={year >= 9999} onClick={() => changeYear(year+1)}>翌年 ›</button>
      </fieldset>
    </div>
    {state === "loading" ? <p>読み込み中…</p> : state === "error" ?
      <p role="alert">固定費を読み込めませんでした。<button className="underline" onClick={() => changeYear(year)}>再読み込み</button></p> : <>
      <dialog ref={editor} aria-label={editing?"固定費を編集":"固定費を追加"} onCancel={e=>{if(writing)e.preventDefault()}}
        onClose={()=>{edit(null);setTagText("");editor.current?.querySelector("form")?.reset()}}
        className="fixed inset-0 m-auto max-h-[90dvh] w-[94vw] max-w-5xl overflow-auto rounded-2xl bg-white text-slate-900 backdrop:bg-slate-950/50">
      <form key={editing?.id ?? "new"} className="rounded-2xl bg-white p-5 shadow-sm" onSubmit={e => { e.preventDefault(); void saveItem(e.currentTarget); }}>
        <h2 className="mb-3 text-lg font-bold">{editing ? "項目を編集（登録済みの明細は変更されません）" : "固定費の項目を追加"}</h2>
        <fieldset disabled={locked} className="grid items-end gap-3 text-sm font-bold sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr_1fr_auto]">
          <label>名称<input className={field} name="name" required maxLength={150} defaultValue={editing?.name} placeholder="家賃、電気代など"/></label>
          <label>家計／経費<select className={field} name="scope" defaultValue={editing?.scope ?? "家計"}><option>家計</option><option>経費</option></select></label>
          <label>勘定区分<input className={field} name="category" required maxLength={60} defaultValue={editing?.category ?? "インフラ"}/></label>
          <label>用途区分<input className={field} name="purpose" required maxLength={60} defaultValue={editing?.purpose ?? "消費"}/></label>
          <label className="lg:col-span-2">支払日<select className={field} name="day" defaultValue={editing?.payment_day ?? 31}>
            {Array.from({ length: 31 }, (_,i) => <option key={i} value={i+1}>{i === 30 ? "月末" : (i+1)+"日"}</option>)}
          </select></label>
          <div className="col-span-full flex flex-wrap items-center gap-2">
            <label className="flex flex-wrap items-center gap-2">タグ
              <input className={field + " max-w-80"} value={tagText} placeholder="例：サブスク、月次"
                onChange={e => setTagText(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); setTagText(draft.join("、") + "、"); } }}/>
            </label>
            {[...new Set(["月次","隔月","年次",...tags,...draft])].map(tag =>
              <button type="button" key={tag} className={chip(draft.includes(tag))} aria-pressed={draft.includes(tag)}
                onClick={() => setTagText(toggle(draft,tag).join("、"))}>{tag}</button>)}
            <span className="text-xs font-normal text-slate-600">複数のタグは「、」で区切ります</span>
          </div>
          <label className="col-span-full lg:col-span-5">メモ（任意・全月共通）
            <textarea id="fixed-memo" name="memo" rows={editing ? 5 : 2} defaultValue={editing?.memo ?? ""}
              className={field + " resize-y"} placeholder="契約内容、更新日、料金変更の履歴など"/>
          </label>
          <div className="flex flex-wrap items-center gap-3 lg:flex-col">
            <button className={action}>{editing ? "更新する" : "＋ 項目を追加"}</button>
            <button type="button" onClick={()=>{editor.current?.close();tell("")}}>キャンセル</button>
          </div>
        </fieldset>
        {message&&<p role="alert" className="mt-2 text-red-700">{message}</p>}
      </form>
      </dialog>
      <section className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
        <fieldset disabled={locked || !!drag} className="flex shrink-0 items-center gap-2 overflow-x-auto whitespace-nowrap text-sm [&>*]:shrink-0">
          {hiddenCount>0&&<button type="button" className={chip(showHidden)} aria-pressed={showHidden}
            onClick={()=>setShowHidden(!showHidden)}>非表示も表示（{hiddenCount}件）</button>}
          <select aria-label="種別（勘定区分）" value={category} onChange={e => setCategory(e.target.value)} className="rounded-lg border border-slate-300 p-2">
            <option value="">すべての種別</option>
            {[...new Set([...items.map(item => item.category), category])].filter(Boolean).map(c => <option key={c}>{c}</option>)}
          </select>
          {[...new Set([...tags,...filters])].map(tag => <button key={tag} className={chip(filters.includes(tag))}
            aria-pressed={filters.includes(tag)} onClick={() => setFilters(toggle(filters,tag))}>{tag}</button>)}
          {(category || filters.length > 0) && <button className="text-blue-700 underline" onClick={() => { setFilters([]); setCategory(""); }}>絞り込み解除</button>}
          <span>{visible.length} / {items.length}件{filters.length > 1 && "（選択したタグすべてに一致）"}</span>
          <span className="ml-auto text-xs text-slate-600">⠿ をドラッグして並べ替え（上下キーでも移動）</span>
        </fieldset>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold">{category || filters.length ? "絞り込み後の" : ""}年間合計　{yen(totals.reduce((a,b) => a+b,0))}{filtered.length>visible.length&&<small className="ml-2 font-normal">月別・年間とも非表示分を含む</small>}</h2>
          <p role="status" className="text-sm text-blue-800">{pending.size ? "未保存の金額があります" : message}</p>
        </div>
        <p className="hidden text-xs text-slate-600 lg:block">金額は円単位です。Enterまたはセル移動で明細に自動保存します。空欄・0円は支出なし。月名から明細を開けます。</p>
        <div className="min-h-32 flex-1 scroll-pt-12 scroll-pb-12 scroll-pl-40 sm:scroll-pl-48 overflow-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[1250px] table-fixed border-separate border-spacing-0 text-sm">
            <thead className="sticky top-0 z-20 bg-slate-900 text-white"><tr>
              <th className="sticky left-0 z-10 w-40 sm:w-48 bg-slate-900 p-2 text-left">固定費・支払日</th>
              {months.map((m,i) => <th key={m} className={m === month ? "bg-blue-600" : "bg-slate-900"}>
                <Link className="block p-3 underline underline-offset-4" onClick={e => { if (locked) e.preventDefault(); }} href={"/kakeibo?month="+m}>{i+1}月</Link>
              </th>)}
            </tr></thead>
            <tbody>{visible.map((cost,index) => <tr key={cost.id} data-cost-row={index}
              className={drag?.to === index ? "outline-2 -outline-offset-2 outline-blue-500 bg-blue-100" : "hover:bg-blue-50/50 has-[input:focus]:bg-blue-100 has-[input:focus]:[&>th]:bg-blue-200"}>
              <th className="sticky left-0 z-10 border-b border-r border-slate-200 bg-white p-2 text-left">
                <button disabled={locked} aria-label={cost.name+"を並べ替え"} className="float-left mr-2 cursor-grab touch-none select-none rounded bg-slate-100 px-2 py-1 text-xl text-slate-600 active:cursor-grabbing"
                  onKeyDown={e => {
                    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                      e.preventDefault(); void move(index,index + (e.key === "ArrowUp" ? -1 : 1));
                    }
                  }}
                  onPointerDown={e => {
                    if (!e.isPrimary || e.button !== 0) return;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    setDrag({from:index,to:index});
                  }}
                  onPointerMove={e => {
                    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                    const panel = e.currentTarget.closest(".overflow-auto");
                    if (panel) {
                      const rect = panel.getBoundingClientRect();
                      if (e.clientY < rect.top + 60) panel.scrollTop -= 15;
                      if (e.clientY > rect.bottom - 60) panel.scrollTop += 15;
                    }
                    const row = document.elementFromPoint(e.clientX,e.clientY)?.closest<HTMLElement>("[data-cost-row]");
                    if (row) setDrag({from:index,to:Number(row.dataset.costRow)});
                  }}
                  onLostPointerCapture={() => setDrag(null)}
                  onPointerUp={e => {
                    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                    const row = document.elementFromPoint(e.clientX,e.clientY)?.closest<HTMLElement>("[data-cost-row]");
                    setDrag(null);
                    if (row) void move(index,Number(row.dataset.costRow));
                  }}>⠿</button>
                <button disabled={locked} className="break-all text-blue-800 underline" onClick={() => startEditing(cost)}>{cost.name}</button>
                <button disabled={locked} onClick={() => startEditing(cost,true)}
                  aria-label={cost.name + (cost.memo ? "のメモを確認・編集" : "にメモを追加")}
                  className={cost.memo ? "ml-1 rounded bg-amber-100 px-1.5 py-1 text-xs text-amber-900" : "ml-1 px-1 py-1 text-xs font-normal text-slate-600"}>
                  {cost.memo ? "メモあり" : "＋メモ"}
                </button>
                <button type="button" disabled={locked||!!drag} onClick={()=>void toggleVisibility(cost)}
                  aria-label={cost.name+(cost.is_hidden?"を再表示":"を非表示")}
                  className="ml-1 rounded bg-slate-100 px-1.5 py-1 text-xs font-normal text-slate-700 hover:bg-blue-100 disabled:opacity-50">
                  {cost.is_hidden?"再表示":"非表示"}
                </button>
                {cost.is_hidden&&<small className="ml-1 text-amber-800">非表示中</small>}
                {!!cost.tags?.length && <div className="break-all text-xs text-blue-700">{cost.tags.map(t => "#"+t).join(" ")}</div>}
                <div className="break-all text-xs font-normal text-slate-500">{cost.scope}・{cost.category}・{cost.purpose} ／ {cost.payment_day === 31 ? "月末" : cost.payment_day+"日"}</div>
              </th>
              {months.map(m => <Cell key={m} month={m} cost={cost} value={values[cost.id+m]}
                save={amount => saveAmount(cost,m,amount)} mark={dirty => setPending(old => {
                  const next = new Set(old);
                  if (dirty) next.add(cost.id+m); else next.delete(cost.id+m);
                  return next;
                })}/>)}
            </tr>)}</tbody>
            <tfoot className="sticky bottom-0 z-10 bg-blue-50 text-right font-bold"><tr>
              <th className="sticky left-0 bg-blue-50 p-3 text-left">月別合計</th>
              {totals.map((n,i) => <td key={i} className="whitespace-nowrap bg-blue-50 px-1 py-3 text-xs tabular-nums">{yen(n)}</td>)}
            </tr></tfoot>
          </table>
        </div>
        {!!items.length && !visible.length && <p className="py-6 text-center">条件に一致する固定費がありません。</p>}
        {!items.length && <p className="py-6 text-center">「＋ 項目を追加」で固定費を登録すると、月ごとに金額を入力できます。</p>}
      </section>
    </>}
  </main>;
}
