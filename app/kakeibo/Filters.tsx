"use client";

import { useRef, useState } from "react";
import { SlidersHorizontal } from "lucide-react";

type Values = { name: string; note: string; category: string; purpose: string; kind: string; fixed_id?: string | null };
export type Filter = { id: string; label: string; keyword: string; category: string; purpose: string; kind: string; source: string };
const clean = (s: string) => s.normalize("NFKC").trim().toLowerCase();
export function matchesFilter(row: Values, filter: Filter | null) {
  if (!filter) return true;
  return (!filter.kind || filter.kind === row.kind)
    && (!filter.source || (filter.source === "固定費") === !!row.fixed_id)
    && (!filter.category || clean(filter.category) === clean(row.category))
    && (!filter.purpose || clean(filter.purpose) === clean(row.purpose))
    && [row.name,row.note].some(v => clean(v).includes(clean(filter.keyword)));
}

const button = "rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-700 shadow-sm hover:border-blue-400";
const input = "mt-1 w-full rounded-lg border border-slate-300 p-2.5 text-base font-normal";
const initial = ["食費","交通費","固定費"].map((label,i) => ({
  id:String(i), label, keyword:"", kind:"", category:i===2?"":label, purpose:"", source:i===2?label:"",
}));

export default function Filters({owner, active, choose, rows}: {
  owner:string; active:Filter|null; choose:(item:Filter|null)=>void; rows:Values[];
}) {
  const key = "kakeibo.filters.v1."+owner;
  const [items,setItems] = useState<Filter[]>(() => {
    try { return JSON.parse(localStorage.getItem(key) ?? "null") ?? initial; }
    catch { return initial; }
  });
  const [editing,setEditing] = useState<Filter|null>(null);
  const [error,tell] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  function open(item:Filter|null) {
    setEditing(item); tell(""); dialog.current?.showModal();
  }
  function store(next:Filter[], selected:Filter|null) {
    try { localStorage.setItem(key,JSON.stringify(next)); }
    catch { tell("ブラウザーに保存できませんでした。保存設定を確認してください。"); return; }
    setItems(next); choose(selected); dialog.current?.close();
  }
  return <>
    <button className={button} onClick={()=>open(null)}><SlidersHorizontal className="mr-1 inline" size={16}/>フィルター追加</button>
    {items.map(item=><button key={item.id} aria-pressed={active?.id===item.id}
      className={active?.id===item.id?"rounded-xl bg-blue-700 px-3 py-2 text-sm font-bold text-white":button}
      onClick={()=>choose(active?.id===item.id?null:item)}>{item.label}</button>)}
    {active && <>
      <button className={button} onClick={()=>open(active)}>「{active.label}」を編集</button>
      <button className={button} onClick={()=>choose(null)}>解除</button>
    </>}
    <dialog ref={dialog} onClose={e=>e.currentTarget.querySelector("form")?.reset()} aria-label="フィルター設定" className="fixed inset-0 m-auto max-h-[90dvh] w-[94vw] max-w-lg rounded-3xl bg-[#fff] p-6 text-slate-900 backdrop:bg-black/50">
      <form key={editing?.id ?? "new"} onSubmit={e=>{
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const get = (name:string)=>String(form.get(name)??"").trim();
        const item = { id:editing?.id??crypto.randomUUID(), label:get("label"), keyword:get("keyword"),
          category:get("category"), purpose:get("purpose"), kind:get("kind"), source:get("source") };
        if (!item.label || items.some(v=>v.id!==item.id && clean(v.label)===clean(item.label))) return tell("重複しないボタン名を入力してください。");
        if (!(item.keyword || item.category || item.purpose || item.kind || item.source)) return tell("条件を1つ以上指定してください。");
        store(editing?items.map(v=>v.id===item.id?item:v):[...items,item],item);
      }}>
        <h2 className="text-xl font-bold">フィルターを{editing?"編集":"追加"}</h2>
        <p className="my-3 text-sm text-slate-600">指定した条件すべてに合う明細を集計します。設定はこのブラウザーに保存されます。</p>
        <div className="grid grid-cols-2 gap-3 text-sm font-bold">
          <label className="col-span-2">ボタン名<input required name="label" maxLength={20} defaultValue={editing?.label} className={input}/></label>
          <label className="col-span-2">名称・備考に含む文字<input name="keyword" defaultValue={editing?.keyword} className={input}/></label>
          {(["category","purpose"] as const).map(k=><label key={k}>{k==="category"?"勘定区分":"用途区分"}
            <input name={k} list={"filter-"+k} defaultValue={editing?.[k]} className={input}/>
            <datalist id={"filter-"+k}>{Array.from(new Set(rows.map(r=>r[k]).filter(Boolean))).map(v=><option key={v} value={v}/>)}</datalist>
          </label>)}
          <label>収支<select name="kind" defaultValue={editing?.kind} className={input}><option value="">すべて</option><option>収入</option><option>支出</option></select></label>
          <label>明細の種類<select name="source" defaultValue={editing?.source} className={input}><option value="">すべて</option><option>固定費</option><option>固定費以外</option></select></label>
        </div>
        <p role="alert" className="my-2 text-sm text-red-700">{error}</p>
        <div className="flex flex-wrap justify-end gap-2">
          {editing && <button type="button" className="mr-auto text-red-700" onClick={()=>{
            if (confirm("このフィルターを削除しますか？")) store(items.filter(v=>v.id!==editing.id),null);
          }}>削除</button>}
          <button type="button" className={button} onClick={()=>dialog.current?.close()}>キャンセル</button>
          <button className="rounded-xl bg-blue-600 px-4 py-2 font-bold text-white">保存して適用</button>
        </div>
      </form>
    </dialog>
  </>;
}

