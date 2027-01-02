"use client";

import {useEffect,useRef,useState,type FormEvent} from "react";
import CategoryField from "./CategoryField";
import {createClient} from "@/lib/supabase/client";
import type {Transaction} from "./csv";
import type {Cost} from "./pdfFixed";

const field="block w-full rounded-lg border border-slate-300 bg-white p-2 text-base";
export default function NewFixedCost({editingEntry=false,categories,row,owner,costs,close,created}:{
  editingEntry?:boolean; categories:string[]; row:Transaction; owner:string; costs:Cost[]; close:()=>void; created:(cost:Cost)=>void;
}){
  const [category,setCategory]=useState(row.category);
  const dialog=useRef<HTMLDialogElement>(null);
  const [error,tell]=useState("");
  const [saving,lock]=useState(false);
  useEffect(()=>{dialog.current?.showModal()},[]);
  async function save(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(saving)return;
    const data=new FormData(e.currentTarget);
    const value=(key:string)=>String(data.get(key)??"").trim();
    const item={name:value("name"),category:value("category"),scope:value("scope"),
      purpose:value("purpose"),payment_day:Number(value("day")),user_id:owner};
    if(!item.name||!item.category||!item.purpose)return tell("名称・勘定区分・用途区分を入力してください。");
    const match=costs.find(c=>c.name===item.name&&c.category===item.category);
    if(match)return tell("同じ名称と勘定区分の固定費があります。一覧から選択してください。");
    lock(true);
    tell("");
    try{
      const {data:cost,error}=await createClient().from("household_fixed_costs")
        .insert(item).select("id,name,scope,category,purpose").single();
      if(error?.code==="23505")return tell("同じ固定費が登録済みです。固定費一覧で非表示の項目もご確認ください。");
      if(error||!cost)throw Error();
      created(cost);
    }catch{tell("固定費を追加できませんでした。通信状態をご確認ください。")}
    finally{lock(false)}
  }
  return <dialog ref={dialog} aria-label="固定費を新規追加" onCancel={e=>{e.preventDefault();if(!saving)close()}}
    className="m-auto max-h-[90dvh] w-[min(92vw,30rem)] rounded-2xl bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-950/45">
    <h2 className="mb-2 text-lg font-bold">固定費を新規追加</h2>
    <p className="mb-4 text-sm">{row.entry_date}　{row.amount.toLocaleString("ja-JP")}円</p>
    <form onSubmit={save}>
      <fieldset disabled={saving} className="grid grid-cols-2 gap-3">
        <label className="col-span-2">固定費名<input className={field} name="name" required maxLength={150} defaultValue={row.name}/></label>
        <label>家計／経費<select className={field} name="scope" defaultValue={row.scope}><option>家計</option><option>経費</option></select></label>
        <label>支払日<select className={field} name="day" defaultValue={Number(row.entry_date.slice(-2))}>
          {Array.from({length:31},(_,i)=><option key={i} value={i+1}>{i===30?"月末":(i+1)+"日"}</option>)}
        </select></label>
        <div>勘定区分<CategoryField aria-label="勘定区分" options={categories} name="category" required className={field} value={category} onChange={e=>setCategory(e.target.value)}/></div>
        <label>用途区分<input className={field} name="purpose" required maxLength={60} defaultValue={row.purpose} list="purposes"/></label>
        <p className="col-span-2 text-sm text-slate-600">{editingEntry?"固定費一覧に項目を追加します。明細は「固定費に変更する」を押すと反映されます。":"固定費一覧に追加し、この行に設定します。金額は明細の取込時に登録されます。"}</p>
        {error&&<p className="col-span-2 text-red-700" role="alert">{error}</p>}
        <div className="col-span-2 flex justify-end gap-3">
          <button type="button" className="p-2" onClick={close}>キャンセル</button>
          <button type="submit" className="rounded-lg bg-blue-700 p-3 font-bold text-white">{saving?"追加中…":"追加して選択"}</button>
        </div>
      </fieldset>
    </form>
  </dialog>;
}
