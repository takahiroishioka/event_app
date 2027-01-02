"use client";
import {useState} from "react";
import ShareMode from "../ShareMode";
import Link from "next/link";
import type {Item} from "../dashboard/summary";
export type Entry=Item;
const yen=(n:number)=>n.toLocaleString("ja-JP")+"円";
const scopes={all:"すべて",home:"家計",business:"経費"};
const tab="rounded-lg px-3 py-2 text-sm font-bold ";
function totals(rows:Entry[]){
 let income=0,expense=0;
 for(const r of rows)if(r.kind==="収入")income+=r.amount;else expense+=r.amount;
 return {income,expense,balance:income-expense};
}
function Summary({rows}:{rows:Entry[]}){
 const t=totals(rows);
 return <dl className="grid grid-cols-3 gap-1 py-3 text-xs">
 {(["収入","支出","収支"]).map((label,i)=><div key={label}><dt>{label}</dt><dd className="break-all text-sm font-bold sm:text-base">{yen([t.income,t.expense,t.balance][i])}</dd></div>)}
 </dl>;
}
export default function MonthDay({month,days,selected,scope,rows,seed,today}:{
 month:string;days:number;selected:number;scope:keyof typeof scopes;rows:Entry[];seed:string;today:string
}){
 const [day,selectDay]=useState(selected);
 const suffix=seed?"&preview="+seed:"";
 const share="/kakeibo/calendar?month="+month+"&scope="+scope+"&day=";
 function setDay(next:number){
  selectDay(next);
  window.history.replaceState(null,"",share+next+suffix);
 }
 const [year,m]=month.split("-").map(Number);
 const offset=new Date(Date.UTC(year,m-1,1)).getUTCDay();
 const visible=rows.filter(r=>scope==="all"||r.scope===scopes[scope]);
 const daily=Array.from({length:days},()=>[] as Entry[]);
 for(const r of visible)daily[Number(r.entry_date.slice(-2))-1]?.push(r);
 const list=daily[day-1];
 const url=(target:string,filter:string,d:number)=>"/kakeibo/calendar?month="+target+"&scope="+filter+"&day="+d+suffix;
 const move=(delta:number)=>url(new Date(Date.UTC(year,m-1+delta,1)).toISOString().slice(0,7),scope,Math.min(day,new Date(Date.UTC(year,m+delta,0)).getUTCDate()));
 const week="日月火水木金土";
 return <>
 <nav className="flex flex-wrap items-center gap-2 rounded-2xl bg-white p-3 shadow-sm">
  {month!=="2000-01"&&<Link className={tab} href={move(-1)}>‹ 前月</Link>}
  <strong>{year}年{m}月</strong>
  {month!=="2100-12"&&<Link className={tab} href={move(1)}>翌月 ›</Link>}
  <Link className={tab+"bg-blue-50 text-blue-800"} onClick={()=>{if(today.startsWith(month))setDay(Number(today.slice(-2)))}} href={url(today.slice(0,7),scope,Number(today.slice(-2)))}>今日</Link>
  <ShareMode base={share+day} seed={seed}/>
  <div className="ml-auto flex gap-1">{Object.entries(scopes).map(([key,label])=><Link key={key} href={url(month,key,day)} className={tab+(scope===key?"bg-blue-700 text-white":"bg-slate-100")}>{label}</Link>)}</div>
 </nav>
 <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.8fr)_minmax(360px,1fr)]">
  <section className="min-w-0 overflow-hidden rounded-2xl bg-white shadow-sm">
   <div className="bg-slate-950 px-4 pt-4 text-white"><h2 className="font-bold">月間収支</h2><Summary rows={visible}/></div>
   <div className="grid grid-cols-7 gap-px bg-slate-200">
    {[...week].map(w=><span key={w} className="bg-slate-50 py-2 text-center text-xs font-bold">{w}</span>)}
    {Array.from({length:offset},(_,i)=><div key={"pad"+i} className="bg-slate-50"/>)}
    {daily.map((items,i)=>{
     const n=i+1,t=totals(items);
     const active=n===day;
     return <button key={n} aria-pressed={active} aria-label={n+"日 収入"+yen(t.income)+" 支出"+yen(t.expense)}
      onClick={()=>setDay(n)} className={"flex min-h-16 min-w-0 flex-col items-center gap-1 px-0.5 py-2 text-[10px] sm:min-h-24 sm:text-sm "+(active?"bg-blue-700 text-white":"bg-white hover:bg-blue-50")}>
      <strong className="text-sm">{n}</strong>
      {!!t.income&&<span className={"break-all "+(active?"text-teal-100":"text-teal-700")}>+{t.income.toLocaleString("ja-JP")}</span>}
      {!!t.expense&&<span className={"break-all "+(active?"text-white":"text-rose-700")}>−{t.expense.toLocaleString("ja-JP")}</span>}
     </button>;
    })}
   </div>
  </section>
  <section aria-live="polite" className="min-w-0 rounded-2xl bg-white p-4 shadow-sm">
   <div className="flex items-center justify-between">
    <button className={tab} disabled={day===1} onClick={()=>setDay(day-1)}>‹ 前日</button>
    <h2 className="text-lg font-black">{m}月{day}日（{week[(offset+day-1)%7]}）</h2>
    <button className={tab} disabled={day===days} onClick={()=>setDay(day+1)}>翌日 ›</button>
   </div>
   <Summary rows={list}/>
   <h3 className="border-b border-slate-200 pb-2 text-sm font-bold">明細 {list.length}件</h3>
   {!list.length&&<p className="py-8 text-center text-sm text-slate-500">この日の明細はありません。</p>}
   {list.map((r,i)=><div key={i} className="flex items-center justify-between gap-3 border-b border-slate-100 py-3 text-sm">
    <div className="min-w-0 break-words"><strong>{r.name||r.category}</strong><p className="text-xs text-slate-500">{[r.scope,r.category,r.purpose,r.fixed_id&&"固定費"].filter(Boolean).join(" · ")}</p></div>
    <strong className={"shrink-0 "+(r.kind==="収入"?"text-teal-700":"text-rose-700")}>{r.kind==="収入"?"+":"−"}{yen(r.amount)}</strong>
   </div>)}
  </section>
 </div></>;
}
