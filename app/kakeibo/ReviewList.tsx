import {useEffect,useState} from "react";
import {createClient} from "@/lib/supabase/client";
import type {Transaction} from "./csv";

type Review={id:string;original_name:string;entry:Transaction};
export default function ReviewList({owner,revision,disabled,done,choices}:{owner:string;revision:number;disabled:boolean;done:(month:string)=>void;choices:string[]}){
  const [rows,setRows]=useState<Review[]>([]);
  const [error,setError]=useState("");
  const [busy,lock]=useState(false);
  const [retry,refresh]=useState(0);
  useEffect(()=>{
    let live=true;
    async function load(){
      const all:Review[]=[];
      for(;;){
        const {data,error}=await createClient().from("household_reviews").select("id,original_name,entry").eq("user_id",owner).order("id").range(all.length,all.length+499);
        if(!live)return;
        if(error){setError("要確認一覧を読み込めませんでした。");return;}
        all.push(...data);
        if(data.length<500)break;
      }
      setError("");setRows(all.sort((a,b)=>a.entry.entry_date.localeCompare(b.entry.entry_date)));
    }
    void load();
    return ()=>{live=false};
  },[owner,revision,retry]);
  async function act(row:Review,action:"save"|"approve"|"delete"){
    if(busy||disabled)return;
    if(action==="delete"&&!confirm(row.entry.name+" を要確認一覧から削除しますか？"))return;
    lock(true);setError("");
    try{
      const db=createClient();
      const result=action==="approve"?await db.rpc("approve_household_review",{review_id:row.id,edited:row.entry}):
        await (action==="delete"?db.from("household_reviews").delete():db.from("household_reviews").update({entry:row.entry})).eq("user_id",owner).eq("id",row.id).select("id").single();
      if(result.error)throw result.error;
      if(action!=="save")setRows(prev=>prev.filter(r=>r.id!==row.id));
      if(action==="approve")done(row.entry.entry_date.slice(0,7));
    }catch{setError("処理できませんでした。登録済みの明細や固定費との重複を確認してください。");}
    finally{lock(false);}
  }
  if(!rows.length&&!error)return null;
  return <details className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 open:w-full">
    <summary className="cursor-pointer font-bold">⚠ 要確認 {rows.length}件 ／ {rows.reduce((n,r)=>n+r.entry.amount,0).toLocaleString()}円（全期間）</summary>
    <p className="my-2">正式登録するまで収支に含まれません。二重登録を防ぐため、利用明細を後から取り込んだ場合は登録済みか確認してください。</p>
    {error&&<p role="alert">{error}<button onClick={()=>refresh(n=>n+1)}>再読み込み</button></p>}
    <datalist id="review-categories">{choices.map(c=><option key={c} value={c}/>)}</datalist>
    {rows.map(row=><fieldset key={row.id} disabled={busy||disabled} className="my-2 flex flex-wrap items-end gap-2 rounded-lg bg-white p-3">
      <strong className="w-full">{row.entry.entry_date}　{row.original_name}　{row.entry.kind} {row.entry.amount.toLocaleString()}円</strong>
      {(["name","category","note"] as const).map(k=><label key={k} className="min-w-0 flex-1 basis-40">{({name:"件名",category:"勘定区分",note:"メモ"})[k]}
        <input className="block w-full rounded border p-2" maxLength={k==="name"?150:k==="category"?60:1000} list={k==="category"?"review-categories":undefined} value={row.entry[k]}
          onChange={e=>{const v=e.target.value;setRows(prev=>prev.map(r=>r.id===row.id?{...r,entry:{...r.entry,[k]:v}}:r))}}/>
      </label>)}
      <button className="rounded border p-2" onClick={()=>act(row,"save")}>変更を保存</button>
      <button disabled={!row.entry.name.trim()||!row.entry.category.trim()} className="rounded bg-blue-700 p-2 text-white disabled:opacity-40" onClick={()=>act(row,"approve")}>正式登録</button>
      <button className="p-2 text-red-700" onClick={()=>act(row,"delete")}>削除</button>
    </fieldset>)}
  </details>;
}
