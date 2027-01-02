import {useState} from "react";
import type {Transaction} from "./csv";
import type {MatchGroup} from "./sameDayAmounts";

export default function AmountReview({groups,rows,omit,unavailable,toggle,busy}:{
  groups:MatchGroup[]; rows:Transaction[]; omit:Set<number>; unavailable:Set<number>;
  toggle:(i:number,checked:boolean)=>void; busy:boolean;
}){
  const [open,setOpen]=useState(false);
  const [filter,setFilter]=useState("all");
  const checked=(i:number)=>!omit.has(i)&&!unavailable.has(i);
  const active=groups.filter(g=>g.indexes.filter(checked).length+g.saved.length>1&&g.indexes.some(checked));
  const visible=filter==="selected"?active:filter==="saved"?groups.filter(g=>g.saved.length):groups;
  if(!groups.length)return <p className="text-slate-600">同日・同額の候補はありません。</p>;
  return <section className="rounded-xl border border-amber-300 bg-amber-50 p-3" aria-label="同日・同額チェック">
    <button type="button" className="w-full text-left font-bold text-amber-950" aria-expanded={open} onClick={()=>setOpen(!open)}>
      {open?"▼":"▶"} 同日・同額チェック　{groups.length}組（取込対象に重なるもの {active.length}組）
    </button>
    {open&&<>
      <p className="my-2">件名や収支区分が違っても比較します。重複する場合は「取込」のチェックを外してください。登録済みの明細は変更されません。</p>
      <div className="mb-2 flex flex-wrap gap-2">
        {[["all","すべて"],["saved","登録済みと一致"],["selected","取込対象に重なるもの"]].map(([id,title])=>
          <button key={id} type="button" aria-pressed={filter===id} onClick={()=>setFilter(id)}
            className="rounded-lg border border-amber-300 bg-white px-3 py-1 aria-pressed:bg-amber-900 aria-pressed:text-white">{title}</button>)}
      </div>
      <div className="max-h-[45vh] space-y-2 overflow-auto">
        {!visible.length&&<p>該当する組はありません。</p>}
        {visible.map(g=>{
          const first=rows[g.indexes[0]];
          return <div key={g.key} className="rounded-lg border border-amber-200 bg-white p-2">
            <h4 className="font-bold">{first.entry_date}　{first.amount.toLocaleString("ja-JP")}円</h4>
            {g.saved.map((t,j)=><p key={j} className="break-all bg-slate-100 p-2 text-slate-700">登録済み　{t.kind}　{t.scope}　{t.name}　{t.category}　{t.note}</p>)}
            {g.indexes.map(i=>{
              const t=rows[i];
              return <label key={i} className="flex items-center gap-2 border-t border-slate-100 p-2">
                <input type="checkbox" className="size-4 shrink-0" checked={checked(i)} disabled={busy||unavailable.has(i)} onChange={e=>toggle(i,e.target.checked)}/>
                <span className="break-all">取込 #{i+1}　{t.kind}　{t.scope}　{t.name}　{t.category}　{t.note}{unavailable.has(i)&&"（固定費重複）"}</span>
              </label>;
            })}
          </div>;
        })}
      </div>
    </>}
  </section>;
}
