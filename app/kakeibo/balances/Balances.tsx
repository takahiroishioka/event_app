"use client";

import StatementImport from "./StatementImport";
import Link from "next/link";
import {useEffect,useRef,useState,type FormEvent} from "react";
import {createClient} from "@/lib/supabase/client";
import {accounts,uses,dailyBalances,labels,parseBalance,type Account,type Entry,type Opening} from "./calculate";

const yen=(n:number|null)=>n===null?"—":n.toLocaleString("ja-JP")+"円";
const btn="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-bold disabled:opacity-50";
const empty:Opening={rakuten:null,sony:null,mizuho:null,paypay_bank:null};

export default function Balances({owner,initial}:{owner:string;initial:string}){
  const [month,setMonth]=useState(initial);
  const [data,setData]=useState<{opening:Opening;rows:Entry[]}|null>(null);
  const [error,setError]=useState("");
  const [notice,tell]=useState("");
  const [busy,lock]=useState(false);
  const [dirty,mark]=useState(false);
  const [retry,refresh]=useState(0);
  const dialog=useRef<HTMLDialogElement>(null);
  const [filter,select]=useState<{day?:string;account?:Account}>({});
  const [year,m]=month.split("-").map(Number);
  useEffect(()=>{
    let live=true;
    async function load(){
      const db=createClient();
      const {data:opening,error}=await db.from("household_opening_balances").select("rakuten,sony,mizuho,paypay_bank")
        .eq("user_id",owner).eq("month_start",month+"-01").maybeSingle();
      if(error)throw error;
      const result=await db.from("household_bank_statements").select("bank,entries").eq("user_id",owner).eq("month_start",month+"-01");
      if(result.error)throw result.error;
      const rows:Entry[]=result.data.flatMap(r=>r.entries.map((t:Entry)=>({...t,bank:r.bank})));
      if(live)setData({opening:opening??empty,rows});
    }
    void load().catch(()=>{if(live)setError("残高と明細を読み込めませんでした。")});
    return ()=>{live=false};
  },[month,year,m,owner,retry]);
  useEffect(()=>{
    if(!dirty)return;
    function warn(e:BeforeUnloadEvent){e.preventDefault();e.returnValue=true}
    window.addEventListener("beforeunload",warn);
    return ()=>window.removeEventListener("beforeunload",warn);
  },[dirty]);
  function move(delta:number){
    if(dirty&&!confirm("未保存の月初残高を破棄して移動しますか？"))return;
    const next=new Date(Date.UTC(year,m-1+delta,1));
    if(next.getUTCFullYear()<1000||next.getUTCFullYear()>9999)return;
    mark(false);setData(null);tell("");setError("");setMonth(next.toISOString().slice(0,7));
  }
  async function save(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(!data||busy)return;
    const fields=new FormData(e.currentTarget);
    const opening={...empty};
    for(const a of accounts){
      const amount=parseBalance(String(fields.get(a)??""));
      if(amount===undefined){tell(labels[a]+"は12桁以内の整数で入力してください。");return;}
      opening[a]=amount;
    }
    lock(true);
    try{
      const result=await createClient().from("household_opening_balances").upsert({user_id:owner,month_start:month+"-01",...opening},{onConflict:"user_id,month_start"});
      if(result.error)throw result.error;
      setData({...data,opening});mark(false);tell("月初残高を保存しました。");
    }catch{tell("月初残高を保存できませんでした。")}
    finally{lock(false);}
  }
  function open(day?:string,account?:Account){
    select({day,account});setError("");dialog.current?.showModal();
  }
  const days=data?dailyBalances(month,data.opening,data.rows):[];
  const details=data?.rows.filter(r=>(!filter.day||r.entry_date===filter.day)&&(!filter.account||r.bank===filter.account))??[];
  return <main className="flex h-dvh flex-col gap-3 overflow-auto bg-slate-50 p-3 text-slate-900 sm:p-5">
    <header className="flex flex-wrap items-center gap-3">
      <Link className="text-sm font-bold text-blue-700" href={"/kakeibo?month="+month} onClick={e=>{if(busy||(dirty&&!confirm("未保存の月初残高を破棄しますか？")))e.preventDefault()}}>← 家計簿</Link>
      <h1 className="mr-auto text-xl font-black">口座残高</h1>
      <button className={btn} disabled={busy} onClick={()=>move(-1)}>‹ 前月</button>
      <b>{year}年{m}月</b>
      <button className={btn} disabled={busy} onClick={()=>move(1)}>翌月 ›</button>
    </header>
    {!data?error?<p role="alert">{error}<button className={btn} onClick={()=>{setError("");refresh(v=>v+1)}}>再読み込み</button></p>:<p>読み込み中…</p>:<>
      <form onSubmit={save} onChange={()=>{mark(true);tell("")}} className="rounded-xl border border-slate-200 bg-white p-3">
        <h2 className="mb-2 font-bold">{m}月1日の取引前残高（円）</h2>
        <fieldset disabled={busy} className="grid grid-cols-2 items-end gap-2 text-sm lg:grid-cols-[repeat(4,minmax(0,1fr))_auto]">
          {accounts.map(a=><label key={a}>{labels[a]}・{uses[a]}<input className="mt-1 block w-full min-w-0 rounded-lg border border-slate-300 p-2 text-right text-base tabular-nums" name={a} inputMode="numeric" placeholder="未設定" defaultValue={data.opening[a]?.toLocaleString("ja-JP")??""}/></label>)}
          <button className="rounded-lg bg-blue-700 px-4 py-3 font-bold text-white">月初残高を保存</button>
        </fieldset>
        <p role="status" className="mt-2 text-xs text-blue-800">{notice||(dirty?"未保存です。保存すると表に反映します。":"空欄の口座は合計に含みません。残高ゼロの場合は 0 を入力してください。")}</p>
      </form>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <StatementImport owner={owner} month={month} rows={data.rows} done={(bank,entries)=>{
          setData({...data,rows:[...data.rows.filter(r=>r.bank!==bank),...entries]});
          tell(labels[bank]+"の明細を"+entries.length+"件登録しました。");
        }}/>
        <button className={btn} onClick={()=>open()}>全明細</button>
        <p className="text-xs text-slate-600">銀行明細の集計対象のみで計算します。ソニー銀行は口座CSVで入出金を確認できます。振替は各銀行の明細に従い、家計簿の収支には影響しません。差額は計算残高 − 銀行残高です。</p>
      </div>
      <div className="min-h-56 flex-1 overflow-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full min-w-[830px] border-separate border-spacing-0 text-right text-sm tabular-nums">
          <thead className="sticky top-0 z-20 bg-slate-900 text-white"><tr>
            <th className="sticky left-0 bg-slate-900 p-3">日付</th>
            {accounts.map(a=><th key={a} className="p-3">{labels[a]}<small className="block font-normal">{uses[a]}・{data.rows.filter(t=>t.bank===a).length}件</small></th>)}<th className="p-3">合計残高<small className="block font-normal">設定済み {accounts.filter(a=>data.opening[a]!==null).length}口座</small></th>
          </tr></thead>
          <tbody>{days.map(day=><tr key={day.date} className="hover:bg-blue-50">
            <th className="sticky left-0 bg-slate-100 px-2"><button className="py-3 text-blue-800" onClick={()=>open(day.date)}>{m}/{day.date.slice(-2)}</button></th>
            {accounts.map(a=>{
              const cell=day[a];
              return <td key={a} className="border-b border-slate-100">
                <button className="w-full px-3 py-2 text-right hover:bg-blue-100" onClick={()=>open(day.date,a)}>
                  <b>{yen(cell.balance)}</b>
                  {cell.reported!==null&&<small className="block">銀行 {yen(cell.reported)}</small>}
                  {cell.reported!==null&&cell.balance!==null&&cell.balance!==cell.reported&&<small className="block text-red-700">差額 {yen(cell.balance-cell.reported)}</small>}
                  {(cell.income>0||cell.expense>0)&&<small className="block">
                    {cell.income>0&&<span className="text-teal-700">＋{yen(cell.income)} </span>}
                    {cell.expense>0&&<span className="text-red-700">−{yen(cell.expense)}</span>}
                  </small>}
                </button>
              </td>;
            })}
            <td className="border-b border-blue-100 bg-blue-50 px-3 font-bold text-blue-950">{yen(day.total)}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <dialog ref={dialog} aria-label="口座別の明細" className="fixed inset-0 m-auto max-h-[85dvh] w-[94vw] max-w-3xl overflow-auto rounded-2xl bg-white p-4 backdrop:bg-black/40" onCancel={e=>{if(busy)e.preventDefault()}}>
        <div className="sticky -top-4 flex items-center justify-between bg-white py-2 font-bold">
          <h2>{filter.day??month}　{filter.account?labels[filter.account]:"全明細"}</h2>
          <button disabled={busy} className={btn} onClick={()=>dialog.current?.close()}>閉じる</button>
        </div>
        {!details.length&&<p>該当する明細はありません。</p>}
        {details.map((row,i)=><div key={i} className="flex flex-wrap items-center gap-2 border-t border-slate-200 py-2 text-sm">
          <span>{row.entry_date.slice(5)}</span><b className="min-w-24 flex-1 break-all">{row.bank==='sony'?(row.source==='pdf'?'【PDF】':'【口座】'):row.bank==='rakuten'&&(row.source==='debit'?'【デビット】':'【口座】')}{row.name}{row.excluded&&'（集計外）'}</b>
          <span>{row.kind==="支出"?"出金":"入金"} {yen(row.amount)}</span>
          <b>{labels[row.bank]}</b>
        </div>)}
      </dialog>
    </>}
  </main>;
}
