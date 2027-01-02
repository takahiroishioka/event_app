"use client";
import {useRef,useState} from "react";
import {createClient} from "@/lib/supabase/client";
import {accounts,labels,uses,type Account,type Entry} from "./calculate";
import {detect,parseRows,columns} from "./statement";

export default function StatementImport({owner,month,rows,done}:{owner:string;month:string;rows:Entry[];done:(bank:Account,entries:Entry[])=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [bank,choose]=useState<Account>("rakuten");
 const [csv,setCsv]=useState<string[][]>([]);
 const [start,setStart]=useState(1);
 const [map,setMap]=useState(detect([]));
 const [reverse,flip]=useState(false);
 const [busy,lock]=useState(false);
 const [error,tell]=useState("");
 async function read(file:File){
   lock(true);tell("");setCsv([]);
   try{
     const {decode}=await import("../csv");
     const {read,utils}=await import("xlsx");
     const text=decode(await file.arrayBuffer()).replace(/^\uFEFF/,"");
     const book=read(text,{type:"string",raw:true,FS:",",cellFormula:false});
     const input=utils.sheet_to_json<string[]>(book.Sheets[book.SheetNames[0]],{header:1,raw:true,defval:"",blankrows:true}).map(r=>r.map(String));
     if(!input.length)throw Error();
     if(input.some(r=>r.includes("取引方法")&&r.includes("取引番号")&&r.includes("支払い区分")))return tell("PayPayアプリの履歴です。銀行口座の入出金CSVを選択してください。");
     const index=input.findIndex(r=>detect(r).date>=0);
     setCsv(input);setStart(index+1);setMap(detect(input[Math.max(0,index)]));flip(false);
   }catch{tell("CSVを読み込めませんでした。")}
   finally{lock(false);}
 }
 let parsed:ReturnType<typeof parseRows>|undefined;
 let problem="";
 if(csv.length)try{parsed=parseRows(csv,start,map,bank,month,reverse)}catch(e){problem=e instanceof Error?e.message:"列指定を確認してください。"}
 const count=rows.filter(t=>t.bank===bank).length;
 async function save(entries:Entry[]){
   if(count&&!confirm(labels[bank]+" "+month+" の登録済み"+count+"件を、今回の"+entries.length+"件に置き換えますか？"))return;
   lock(true);tell("");
   try{
     const {error}=await createClient().from("household_bank_statements").upsert({user_id:owner,month_start:month+"-01",bank,entries},{onConflict:"user_id,month_start,bank"});
     if(error)throw error;
     done(bank,entries);dialog.current?.close();setCsv([]);
   }catch{tell("保存できませんでした。")}
   finally{lock(false);}
 }
 return <>
  <button className="rounded-lg bg-blue-700 px-3 py-2 font-bold text-white" onClick={()=>dialog.current?.showModal()}>銀行CSVを全件登録</button>
  <dialog ref={dialog} aria-label="銀行CSV取込" onCancel={e=>{if(busy)e.preventDefault()}} className="fixed inset-0 m-auto max-h-[90dvh] w-[94vw] max-w-3xl overflow-auto rounded-xl bg-white p-5 backdrop:bg-black/40">
   <fieldset disabled={busy} className="space-y-3 [&_select]:block [&_select]:w-full [&_select]:rounded [&_select]:border [&_select]:p-2">
    <div className="flex justify-between font-bold"><h2>{month} 銀行明細の登録</h2><button onClick={()=>{dialog.current?.close();setCsv([]);tell("")}}>閉じる</button></div>
    <p>振替・ATM出金を含む1か月分の入出金CSVを選択してください。再登録すると、その銀行の対象月の明細を全件置き換えます。</p>
    <select aria-label="銀行" value={bank} onChange={e=>choose(e.target.value as Account)}>{accounts.map(a=><option key={a} value={a}>{labels[a]}（{uses[a]}）</option>)}</select>
    <input type="file" accept=".csv,text/csv" className="w-full file:rounded file:bg-blue-50 file:p-2" onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)void read(file)}}/>
    {!!csv.length&&<>
     <label>明細開始行 <input className="w-20 rounded border p-2" type="number" min="1" max={csv.length} value={start+1} onChange={e=>{const n=Number(e.target.value)-1;if(Number.isInteger(n)&&n>=0&&n<csv.length){setStart(n);setMap(detect(csv[Math.max(0,n-1)]))}}}/></label>
     <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
       {(Object.keys(columns) as (keyof typeof columns)[]).map(k=><label key={k}>{columns[k]}
         <select disabled={map.net>=0&&(k==="debit"||k==="credit")} value={map[k]} onChange={e=>setMap({...map,[k]:Number(e.target.value)})}>
           <option value={-1}>指定なし</option>
           {csv[start]?.map((v,j)=><option key={j} value={j}>{j+1}：{csv[start-1]?.[j]} {v.slice(0,28)}</option>)}
         </select>
       </label>)}
     </div>
     <label><input type="checkbox" checked={reverse} onChange={e=>flip(e.target.checked)}/> 同日の取引が新しい順に並んでいる</label>
     {problem&&<p role="alert">{problem}</p>}
     {parsed&&<>
       <p>対象月 {parsed.entries.length}件 ／ 対象月外 {parsed.outside}件（登録しません）</p>
       <div className="max-h-52 overflow-auto">{parsed.entries.map((t,i)=><div className="flex gap-2 border-b py-1" key={i}>{t.entry_date}<span className="flex-1 break-all">{t.name}</span>{t.kind==="支出"?"出金":"入金"} {t.amount.toLocaleString()}円</div>)}</div>
       <button className="rounded-lg bg-blue-700 p-3 font-bold text-white" onClick={()=>void save(parsed!.entries)}>{labels[bank]}の{parsed.entries.length}件を{count?"置換":"登録"}</button>
     </>}
    </>}
    {error&&<p role="alert">{error}</p>}
   </fieldset>
  </dialog>
 </>;
}
