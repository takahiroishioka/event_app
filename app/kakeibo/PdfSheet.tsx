"use client";

import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import AmountReview from "./AmountReview";
import type {SavedMatch} from "./sameDayAmounts";
import CategoryField from "./CategoryField";
import type { Transaction } from "./csv";
import {payType,skipByDefault,slot, type Cost} from "./pdfFixed";

type Column="name"|"note"|"category"|"scope"|"purpose";
const titles={name:"件名",note:"メモ",category:"勘定区分",scope:"家計・経費",purpose:"用途"};
const normal=(value:string)=>value.normalize("NFKC").toLowerCase().trim();
const btn="rounded-lg border border-slate-300 bg-white px-3 py-2 font-medium disabled:opacity-40";
type Props={
  review:Set<number>; setReview:(v:Set<number>)=>void;
  savedMatches:Map<number,SavedMatch>; ledgerCsv:boolean; categories:string[];
  newCost:(index:number)=>void; rows:Transaction[]; source:Transaction[]; change:(rows:Transaction[])=>void;
  fixed:string[]; setFixed:(v:string[])=>void; costs:Cost[]; unavailable:Set<number>;
  occupied:Map<string,number>; omit:Set<number>; exclude:Dispatch<SetStateAction<Set<number>>>;
};

export default function PdfSheet({review,setReview,ledgerCsv,savedMatches,categories,newCost,rows,source,change,fixed,setFixed,costs,unavailable,occupied,omit,exclude}:Props){
  const [query,search]=useState("");
  const [active,focus]=useState<{i:number;key:Column}|null>(null);
  const [drag,track]=useState<{from:number;to:number;key:Column}|null>(null);
  const viewport=useRef<HTMLDivElement>(null);
  const pointer=useRef<{id:number;start:number;y:number;to:number;timer?:number}|null>(null);
  function stopScroll(){
    window.clearInterval(pointer.current?.timer);
    pointer.current=null;
  }
  useEffect(()=>stopScroll,[]);
  function targetRow(scroll:boolean){
    const box=viewport.current, point=pointer.current;
    if(!box || !point)return;
    const rect=box.getBoundingClientRect();
    const top=Math.max(0,box.querySelector("thead")!.getBoundingClientRect().bottom)+1;
    const bottom=Math.min(window.innerHeight,rect.top+box.clientTop+box.clientHeight)-2;
    if(bottom<=top)return;
    const edge=Math.min(44,(bottom-top)/3);
    const distance=point.y>bottom-edge?point.y-bottom+edge:Math.min(0,point.y-top-edge);
    if(scroll && distance)box.scrollTop+=Math.sign(distance)*Math.min(24,Math.ceil(Math.abs(distance)/2));
    const x=(Math.max(rect.left,0)+Math.min(rect.right,window.innerWidth))/2;
    const row=document.elementFromPoint(x,Math.max(top,Math.min(bottom,point.y)))?.closest("tr[data-pos]");
    if(!row || !box.contains(row))return;
    const to=Number(row.getAttribute("data-pos"));
    if(to===point.to)return;
    point.to=to;
    track(current=>current && {...current,to});
  }
  const [undo,remember]=useState<Transaction[]|null>(null);
  const [error,tell]=useState("");
  const [matches,setMatches]=useState<number[]|null>(null);
  const [onlyReview,filterReview]=useState(false);
  const [onlyMatches,filterSaved]=useState(false);
  const visible=(matches??rows.map((_,i)=>i)).filter(i=>onlyReview?review.has(i):!onlyMatches||savedMatches.has(i));
  const locked=(i:number)=>!ledgerCsv && !!savedMatches.get(i)?.exact;
  const costAt=(i:number)=>costs.find(c=>c.id===fixed[i]);
  const checked=(i:number)=>!review.has(i)&&!omit.has(i)&&!unavailable.has(i);
  const rakuten=!ledgerCsv&&source[0]?.note.startsWith("楽天銀行 ");
  const pay=!ledgerCsv&&!!payType(source[0]);
  const pending=(i:number)=>!ledgerCsv&&source[i].note.includes("未確定");
  function editable(i:number,key:Column){
    return key==="name" || key==="note" || (!costAt(i) && (key!=="purpose" || rows[i].kind==="支出"));
  }
  function fill(i:number,key:Column,targets:number[]){
    const ids=new Set(targets.filter(j=>j!==i&&checked(j)&&editable(j,key)));
    if(!ids.size)return;
    remember(rows);
    change(rows.map((row,j)=>ids.has(j)?{...row,[key]:rows[i][key]}:row));
  }
  function selectVisible(on:boolean){
    const next=new Set(omit);
    for(const i of visible) if(!on)next.add(i);else if(!review.has(i)&&!savedMatches.has(i)&&(ledgerCsv||!skipByDefault(source[i]))&&!unavailable.has(i))next.delete(i);
    exclude(next);
  }
  async function download(){
    tell("");
    try{
      const {utils,writeFile}=await import("xlsx");
      const sheet=utils.aoa_to_sheet([["取込","取引日","元の件名","件名","区分","金額（円）","家計・経費","勘定区分","用途","メモ","固定費","状態"],
        ...visible.map(i=>{
          const t=rows[i],c=costAt(i);
          return [review.has(i)?"要確認":checked(i)?"○":"",t.entry_date,source[i].name,t.name,t.kind,t.amount,c?.scope??t.scope,c?.category??t.category,c?.purpose??t.purpose,t.note,c?.name??"",unavailable.has(i)?"固定費重複":payType(source[i])??(pending(i)?"未確定":"確定")];
        })]);
      sheet["!cols"]=[6,14,30,30,9,14,13,16,10,36,22,14].map(wch=>({wch}));
      sheet["!autofilter"]={ref:sheet["!ref"]!};
      const book=utils.book_new();
      utils.book_append_sheet(book,sheet,"取込前の明細");
      writeFile(book,"明細プレビュー.xlsx");
    }catch{tell("Excelの出力に失敗しました。")}
  }
  const activeRow=active?visible.indexOf(active.i):-1;
  const count=visible.filter(checked).length;
  return <div className="min-w-0 space-y-2">
    <div className="flex flex-wrap items-center gap-2">
      <input type="search" aria-label="件名で絞り込み" placeholder="件名・元の件名で絞り込み" className="w-64 max-w-full rounded-lg border border-slate-300 p-2"
        value={query} onChange={e=>{const value=e.target.value;search(value);focus(null);setMatches(normal(value)?rows.map((_,i)=>i).filter(i=>[source[i].name,rows[i].name].some(n=>normal(n).includes(normal(value)))):null)}}/>
      {(review.size>0||onlyReview)&&<button type="button" aria-pressed={onlyReview} className={btn+" aria-pressed:bg-amber-200"} onClick={()=>{filterReview(!onlyReview);filterSaved(false);focus(null)}}>要確認のみ（{review.size}件）</button>}
      {!!savedMatches.size&&<button type="button" aria-pressed={onlyMatches} className={btn+" aria-pressed:bg-amber-200"} onClick={()=>{filterSaved(!onlyMatches);filterReview(false);focus(null)}}>登録済みと一致のみ（{savedMatches.size}件）</button>}
      <span>{visible.length}件表示 ／ うち{count}件選択</span>
      <button type="button" className={btn} onClick={()=>selectVisible(true)}>{pay?"表示中の支払い・送受金を選択":"表示中の確定分を選択"}</button>
      <button type="button" className={btn} onClick={()=>selectVisible(false)}>表示分を解除</button>
      <button type="button" className={btn} disabled={!visible.length} onClick={download}>表示分をExcel出力</button>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={btn+" text-blue-800"} disabled={!active||activeRow<0||!editable(active.i,active.key)}
        onClick={()=>active&&fill(active.i,active.key,visible)}>表示中の選択行に{active?titles[active.key]:"値"}をフィル</button>
      <button type="button" className={btn} disabled={!undo} onClick={()=>{if(undo)change(undo);remember(null)}}>フィルを戻す</button>
      <span className="text-xs text-slate-600">セル右下の■を上下にドラッグして範囲指定。Enterで下へ移動。</span>
    </div>
    {error&&<p role="alert">{error}</p>}
    {!!savedMatches.size&&<p className="text-amber-900">登録済みと同日・同額の行は初期選択から除外しています。別の取引なら個別にチェックしてください。{!ledgerCsv&&!rakuten&&"取引番号・承認番号が一致する登録済みの行は再取込できません。"}</p>}
    {(query||onlyMatches||onlyReview)&&<p className="text-amber-800">登録対象には非表示の選択済み明細も含みます。フィルは表示中の選択行だけに反映します。</p>}
    <div ref={viewport} className="max-h-[58vh] overflow-auto rounded-lg border border-slate-300">
      <table className="w-full border-separate border-spacing-0 whitespace-nowrap text-left text-sm" aria-label={ledgerCsv?"家計簿明細の編集":rakuten?"楽天銀行明細の編集":pay?"PayPay明細の編集":"PDF明細の編集"}>
        <thead className="sticky top-0 z-10 bg-slate-800 text-white"><tr>
          {["取込","要確認","取引日","件名","金額（円）",...(savedMatches.size?["登録済み明細"]:[]),"メモ","家計・経費","勘定区分","用途",...(ledgerCsv?[]:["固定費"])].map(h=><th className="px-2 py-2" key={h}>{h}</th>)}
        </tr></thead>
        <tbody>{visible.map((i,pos)=>{
          const t=rows[i],c=costAt(i),amount=occupied.get(slot(t,fixed[i]));
          function cell(key:Column,width:string,options?:string[]){
            if(!editable(i,key))return <td className="border-b bg-slate-100 px-2" key={key}>{key==="category"||key==="purpose"||key==="scope"?c?.[key]||"—":""}</td>;
            const highlight=drag?.key===key && pos>=Math.min(drag.from,drag.to)&&pos<=Math.max(drag.from,drag.to)&&checked(i);
            const props={
              "aria-label":titles[key]+" "+(i+1),"data-col":key,value:t[key],
              className:width+" block border-0 bg-transparent px-2 py-2 focus:outline-2 focus:-outline-offset-2 focus:outline-blue-600",
              onFocus:()=>focus({i,key}),
              onChange:(e:React.ChangeEvent<HTMLInputElement|HTMLSelectElement>)=>{
                remember(null);
                change(rows.map((r,j)=>i===j?{...r,[key]:e.target.value}:r));
              },
              onKeyDown:(e:React.KeyboardEvent<HTMLElement>)=>{
                if(e.nativeEvent.isComposing||e.key!=="Enter")return;
                e.preventDefault();
                let next=pos;
                do{next+=e.shiftKey?-1:1}while(visible[next]!=null&&!editable(visible[next],key));
                e.currentTarget.closest("tbody")?.querySelector<HTMLElement>('[data-pos="'+next+'"] [data-col="'+key+'"]')?.focus();
              }
            };
            return <td key={key} className={"relative border-r border-b border-slate-200 "+(highlight?"bg-blue-100":"")}>
              {key==="category"?<CategoryField {...props} options={categories}/>:options?<select {...props}>{options.map(v=><option key={v}>{v}</option>)}</select>:
                <input {...props} maxLength={key==="note"?(ledgerCsv?1000:780):key==="name"?150:60}
                  title={key==="name"?"元の件名　"+source[i].name:undefined}/>}
              <span className="absolute right-0 bottom-0 grid size-4 touch-none cursor-crosshair place-items-end" title="上下にドラッグしてフィル"
                onPointerDown={e=>{
                  if(e.button!==0||!e.isPrimary||pointer.current)return;
                  e.preventDefault();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  pointer.current={id:e.pointerId,start:e.clientY,y:e.clientY,to:pos};
                  track({from:pos,to:pos,key});
                  focus({i,key});
                }}
                onPointerMove={e=>{
                  const point=pointer.current;
                  if(!point||point.id!==e.pointerId)return;
                  point.y=e.clientY;
                  if(point.timer===undefined){
                    if(Math.abs(point.start-point.y)<3)return;
                    point.timer=window.setInterval(()=>targetRow(true),32);
                  }
                  targetRow(false);
                }}
                onPointerUp={e=>{
                  const point=pointer.current;
                  if(!point||point.id!==e.pointerId)return;
                  if(point.timer!==undefined){point.y=e.clientY;targetRow(false)}
                  const to=point.to;
                  stopScroll();
                  fill(i,key,visible.slice(Math.min(pos,to),Math.max(pos,to)+1));
                  track(null);
                }}
                onLostPointerCapture={e=>{if(pointer.current?.id===e.pointerId){stopScroll();track(null)}}}>
                <span className="size-2 bg-blue-600"/>
              </span>
            </td>;
          }
          return <tr key={i} data-pos={pos} data-conflict={unavailable.has(i)} className={checked(i)?"even:bg-slate-50":"bg-amber-50"}>
            <td className="border-b border-slate-200 px-2 text-center"><input aria-label={"取込 "+(i+1)} className="size-4" type="checkbox" disabled={locked(i)||unavailable.has(i)} checked={checked(i)}
              onChange={e=>{const next=new Set(omit);if(e.target.checked){next.delete(i);const held=new Set(review);held.delete(i);setReview(held)}else next.add(i);exclude(next)}}/></td>
            <td className="border-b border-slate-200 px-2 text-center"><input aria-label={"要確認 "+(i+1)} className="size-4 accent-amber-600" type="checkbox" disabled={locked(i)} checked={review.has(i)}
              onChange={e=>{const next=new Set(review);if(e.target.checked){next.add(i);exclude(new Set(omit).add(i))}else next.delete(i);setReview(next)}}/></td>
            <td className="border-b border-slate-200 px-2">{t.entry_date}{rakuten&&<small className="block text-amber-900">{source[i].note.slice(5)}</small>}{pay&&<small className="ml-2 text-slate-600">{payType(source[i])}</small>}{pending(i)&&<b className="ml-1 text-amber-800">未確定</b>}</td>
            {cell("name","w-64")}
            <td className="border-b border-slate-200 px-2 text-right font-medium tabular-nums">{t.kind==="収入"?(rakuten||pay||ledgerCsv?"入金 ":"返金 "):""}{t.amount.toLocaleString("ja-JP")}</td>
            {!!savedMatches.size&&<AmountReview match={savedMatches.get(i)}/>}
            {cell("note","w-56")}{cell("scope","w-24",["家計","経費"])}{cell("category","w-32")}{cell("purpose","w-24",["消費","浪費","投資"])}
            {!ledgerCsv&&<td className="border-b border-slate-200 px-2">
              <select className="max-w-56 py-2" aria-label={source[i].name+"の固定費"} value={fixed[i]} onChange={e=>{setFixed(fixed.map((old,j)=>j===i?e.target.value:old));focus(null)}}>
                <option value="">通常明細</option>
                {costs.map(c=><option key={c.id} value={c.id}>固定費 ／ {c.name}（{c.category}）</option>)}
              </select>
              <button type="button" aria-label={source[i].name+"の固定費を新規追加"} className="ml-2 rounded border border-blue-200 px-2 py-1 font-medium text-blue-800 hover:bg-blue-50"
                onClick={()=>{focus(null);newCost(i)}}>＋ 新規追加</button>
              {unavailable.has(i)&&<b className="text-amber-800">{amount!=null?"計上済み "+amount.toLocaleString("ja-JP")+"円":"同月に選択済み"}（除外）</b>}
            </td>}
          </tr>;
        })}</tbody>
      </table>
      {!visible.length&&<p className="p-4">該当する明細はありません。</p>}
    </div>
  </div>;
}
