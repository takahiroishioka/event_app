"use client";
import {useRef,useState} from "react";
import {createClient} from "@/lib/supabase/client";
import {combineStatements,isDebit,overlaps,matchKey,accounts,labels,uses,type Account,type Entry} from "./calculate";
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

 const [draft,setDraft]=useState<Entry[]|null>(null);
 const dual=bank==="sony"||bank==="rakuten";
 const saved=rows.filter(t=>t.bank===bank);
 const current=draft??saved;
 const matches=overlaps(current);
 const [manual,setManual]=useState(false);
 const [names,setNames]=useState(["",""]);
 const [pending,setPending]=useState("");
 function reset(){setManual(false);setNames(["",""]);setPending("");setDraft(null);setCsv([]);tell("")}
 function stage(entries:Entry[],debit:boolean,name:string){
   const n=current.filter(r=>isDebit(r)===debit).length;
   if(n&&!confirm((debit?"デビット":"口座")+"の"+n+"件を置き換えますか？ 同じ種類の集計チェックも初期化されます。"))return;
   setNames(debit?[names[0],name]:[name,names[1]]);
   setDraft(combineStatements(current,entries,debit));if(!debit)setCsv([]);tell("");
 }
 async function read(file:File,debit=false){
   lock(true);tell("");if(!debit)setCsv([]);
   try{

     function convert(items:import("../csv").Transaction[]){
       const entries=items.filter(r=>r.entry_date.startsWith(month+"-")).map(({entry_date,amount,kind,name}):Entry=>{
         if(kind!=="支出"&&kind!=="収入")throw Error("入出金区分を確認してください。");
         return {entry_date,amount,kind,name,bank,reported:null,source:debit?"debit":"pdf"};
       });
       if(!entries.length)throw Error(month+" の明細がありません。");
       return entries;
     }
     if(bank==="sony"&&debit){
       const {readSony}=await import("../sony");
       stage(convert(await readSony(file)),true,file.name);return;
     }
     const {decode}=await import("../csv");
     const {read,utils}=await import("xlsx");
     const text=decode(await file.arrayBuffer()).replace(/^\uFEFF/,"");
     if(bank==="rakuten"){
       const result=(await import("../rakuten")).parseRakuten(text);
       if(debit){
         if(!result||result.bank)return tell("楽天デビットの利用明細CSVを選んでください。");
         if(result.errors.length)return tell(result.errors[0]);
         stage(convert(result.entries),true,file.name);return;
       }
       if(result&&!result.bank)return tell("デビットCSVは「デビット」の欄から選んでください。");
     }
     const book=read(text,{type:"string",raw:true,FS:",",cellFormula:false});
     const input=utils.sheet_to_json<string[]>(book.Sheets[book.SheetNames[0]],{header:1,raw:true,defval:"",blankrows:true}).map(r=>r.map(String));
     if(!input.length)throw Error();
     if(input.some(r=>r.includes("取引方法")&&r.includes("取引番号")&&r.includes("支払い区分")))return tell("PayPayアプリの履歴です。銀行口座の入出金CSVを選択してください。");
     const index=input.findIndex(r=>detect(r).date>=0);
     const mapping=detect(input[Math.max(0,index)]);
     if(dual&&!manual&&index>=0&&mapping.name>=0&&mapping.balance>=0){
       let result;
       try{result=parseRows(input,index+1,mapping,bank,month,false)}catch{/* 手動で列を指定 */}
       if(result){
         const {entries,outside}=result;
         stage(entries,false,file.name+"（"+entries.length+"件"+(outside?"・対象月外 "+outside+"件を除外":"")+"）");
         return;
       }
     }
     setPending(file.name);setCsv(input);setStart(index+1);setMap(mapping);flip(false);
   }catch(e){tell(e instanceof Error?e.message:"明細を読み込めませんでした。")}
   finally{lock(false);}
 }
 let parsed:ReturnType<typeof parseRows>|undefined;
 let problem="";
 if(csv.length)try{parsed=parseRows(csv,start,map,bank,month,reverse)}catch(e){problem=e instanceof Error?e.message:"列指定を確認してください。"}
 const count=rows.filter(t=>t.bank===bank).length;
 async function save(entries:Entry[]){
   if(!dual&&count&&!confirm(labels[bank]+" "+month+" の登録済み"+count+"件を、今回の"+entries.length+"件に置き換えますか？"))return;
   lock(true);tell("");
   try{
     const {error}=await createClient().from("household_bank_statements").upsert({user_id:owner,month_start:month+"-01",bank,entries},{onConflict:"user_id,month_start,bank"});
     if(error)throw error;
     done(bank,entries);dialog.current?.close();reset();
   }catch{tell("保存できませんでした。")}
   finally{lock(false);}
 }
 return <>
  <button className="rounded-lg bg-blue-700 px-3 py-2 font-bold text-white" onClick={()=>dialog.current?.showModal()}>銀行明細の登録・照合</button>
  <dialog ref={dialog} aria-label="銀行明細取込" onClose={reset} onCancel={e=>{if(busy)e.preventDefault()}} style={{backgroundColor:"#fff"}} className="fixed inset-0 m-auto max-h-[90dvh] w-[94vw] max-w-3xl overflow-auto rounded-xl bg-white p-5 backdrop:bg-black/40">
   <fieldset disabled={busy} className="space-y-3 [&_select]:block [&_select]:w-full [&_select]:rounded [&_select]:border [&_select]:p-2">
    <div className="flex justify-between font-bold"><h2>{month} 銀行明細の登録</h2><button onClick={()=>{dialog.current?.close();setCsv([]);tell("")}}>閉じる</button></div>
    <select aria-label="銀行" value={bank} onChange={e=>{if(draft&&!confirm("未保存の変更を破棄しますか？"))return;reset();choose(e.target.value as Account)}}>{accounts.map(a=><option key={a} value={a}>{labels[a]}（{uses[a]}）</option>)}</select>
    <p>{dual?"口座とデビットはどちらからでも選べます。明細を確認して最後にまとめて保存してください。":"振替・ATM出金を含む1か月分のCSVを登録します。"} 再登録は対象月の同じ種類のみ置き換えます。</p>
    <div className={dual?"grid gap-3 sm:grid-cols-2":""}>
    <label className="min-w-0 cursor-pointer rounded-lg border p-3 font-bold focus-within:ring-2">口座CSV
    <input className="sr-only" type="file" accept=".csv,text/csv" onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)void read(file)}}/> <span className="inline-block rounded bg-blue-50 px-2 py-1 text-blue-900">ファイルを選択</span><span className="block break-all text-blue-800">{csv.length?pending:names[0]}</span></label>
    {dual&&<label className="min-w-0 cursor-pointer rounded-lg border p-3 font-bold focus-within:ring-2">デビット{bank==="sony"?"PDF":"CSV"}
      <input className="sr-only" type="file" accept={bank==="sony"?".pdf,application/pdf":".csv,text/csv"} onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)void read(f,true)}}/> <span className="inline-block rounded bg-blue-50 px-2 py-1 text-blue-900">ファイルを選択</span>
    <span className="block break-all text-blue-800">{names[1]}</span></label>}
    </div>
    {dual&&<label className="block text-sm"><input type="checkbox" checked={manual} onChange={e=>setManual(e.target.checked)}/> 次の口座CSVで列・取引順を手動指定する</label>}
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
       {dual?<button className="rounded bg-blue-700 p-3 text-white" onClick={()=>stage(parsed!.entries,false,pending)}>口座明細を下の表に追加</button>:<button className="rounded-lg bg-blue-700 p-3 font-bold text-white" onClick={()=>void save(parsed!.entries)}>{labels[bank]}の{parsed.entries.length}件を{count?"置換":"登録"}</button>}
     </>}
    </>}
    {!!csv.length&&<button onClick={()=>{setCsv([]);tell("")}}>CSVの読込を取り消す</button>}
    {!csv.length&&current.length>0&&(bank==="rakuten"||bank==="sony")&&<>
      {dual&&<p>口座 {current.filter(r=>!isDebit(r)).length}件 ／ デビット {current.filter(isDebit).length}件。黄色は同日・同額・同じ入出金区分の候補です。重複分はチェックを外してください。両方にチェックすると二重計上されます。</p>}
      <p>入出金の集計に含める {current.filter(r=>!r.excluded).length} / {current.length}件　{draft?"未保存":"登録済み"}</p>
      <div className="max-h-[40vh] overflow-auto">
       {current.map((r,i)=>({r,i})).sort((a,b)=>a.r.entry_date.localeCompare(b.r.entry_date)||a.r.amount-b.r.amount).map(({r,i})=><label key={i} className={"flex items-center gap-2 border-b py-2 "+(matches.has(matchKey(r))?"bg-amber-100":"")}>
         <input type="checkbox" checked={!r.excluded} onChange={()=>setDraft(current.map((t,j)=>i===j?{...t,excluded:!t.excluded}:t))}/>
         {r.entry_date.slice(5)} {r.source==="debit"?"デビット":r.source==="pdf"?"PDF":"口座"}<span className="flex-1 break-all">{r.name}</span>{r.kind==="支出"?"−":"＋"}{r.amount.toLocaleString()}円
       </label>)}
      </div>
      {draft&&<button className="rounded bg-blue-700 p-3 font-bold text-white" onClick={()=>void save(draft)}>明細と集計チェックを保存</button>}
    </>}
    {busy&&<p role="status">処理中…</p>}
    {error&&<p role="alert">{error}</p>}
   </fieldset>
  </dialog>
 </>;
}
