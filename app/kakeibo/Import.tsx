"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { asFixed, prepareFixed, slot, type Cost, type Saved } from "./pdfFixed";
import type { Transaction } from "./csv";
import { useDuplicateDialog } from "./DuplicateDialog";

type Preview = { pdf?: boolean; fresh: Transaction[]; duplicates: Transaction[]; errors: string[] };

export default function Import({ owner, disabled, done, setImporting }: { owner: string; disabled: boolean; done: (month: string) => void; setImporting: (value: boolean) => void }) {
  const [preview, show] = useState<Preview | null>(null);
  const { modal, confirmDuplicates } = useDuplicateDialog();
  const [status, tell] = useState("");
  const [busy, lock] = useState(false);
  const [include, toggle] = useState(false);
  const [omit,exclude] = useState<Set<number>>(new Set());
  const [costs,setCosts]=useState<Cost[]>([]);
  const [fixed,setFixed]=useState<string[]>([]);
  const [occupied,setOccupied]=useState(new Map<string,number>());
  const used=new Set<string>();
  const unavailable=new Set<number>();
  const pdfRows:Saved[]=[];
  if(preview?.pdf) preview.fresh.forEach((t,i)=>{
    const c=costs.find(c=>c.id===fixed[i]);
    const key=slot(t,fixed[i]);
    if(c && (occupied.has(key)||used.has(key))){unavailable.add(i);return;}
    if(omit.has(i)) return;
    if(c) used.add(key);
    pdfRows.push(c?asFixed(t,c):t);
  });
  const selected = preview?.pdf ? pdfRows : preview ? include ? [...preview.fresh, ...preview.duplicates] : preview.fresh : [];
  const dates = selected.map(row => row.entry_date).sort();
  const total = (kind: string) => selected.reduce((sum, t) => sum + (t.kind === kind ? t.amount : 0), 0).toLocaleString("ja-JP");
  function update(index:number,patch:Partial<Transaction>) {
    show(old=>old && {...old,fresh:old.fresh.map((t,i)=>i===index?{...t,...patch}:t)});
  }
  async function load(file: File) {
    const pdf=/\.pdf$/i.test(file.name) || file.type==="application/pdf";
    setImporting(true); lock(true); show(null); toggle(false); tell("明細を照合中…");
    try {
      const { readSony, sonyKey } = await import("./sony");
      const { entries, errors } = pdf ? { entries:await readSony(file), errors:[] } :
        await (async()=>{
          const {parseLedger,decode}=await import("./csv");
          return parseLedger(decode(await file.arrayBuffer()));
        })();
      if (!entries.length || errors.length) {
        setImporting(false);
        show({ errors, fresh: [], duplicates: [] });
        tell(errors.length ? "エラーを修正してから、もう一度選択してください。" : "明細がありません。");
        return;
      }
      const allDates = entries.map(t => t.entry_date).sort();
      const saved: Saved[] = [];
      const first=pdf?allDates[0].slice(0,7)+"-01":allDates[0];
      const last=pdf?new Date(Date.UTC(+allDates.at(-1)!.slice(0,4),+allDates.at(-1)!.slice(5,7),0)).toISOString().slice(0,10):allDates.at(-1)!;
      for (;;) {
        const { data, error } = await createClient().from("household_entries").select("*")
          .eq("user_id",owner).gte("entry_date",first).lte("entry_date",last)
          .order("id").range(saved.length, saved.length + 499);
        if (error) throw Error("登録済み明細の照合に失敗しました。");
        saved.push(...data);
        if (data.length < 500) break;
      }
      if(pdf){
        const seen=new Set(saved.map(sonyKey).filter(Boolean));
        const fresh:Transaction[]=[], duplicates:Transaction[]=[];
        for(const row of entries){
          const id=sonyKey(row);
          (seen.has(id)?duplicates:fresh).push(row);
          seen.add(id);
        }
        const {data,error}=await createClient().from("household_fixed_costs").select("id,name,category,purpose,scope").eq("user_id",owner).order("name");
        if(error) throw Error("固定費一覧を取得できませんでした。再度お試しください。");
        const plan=prepareFixed(fresh,saved);
        setCosts(data);setFixed(plan.ids);setOccupied(plan.occupied);exclude(plan.omit);
        show({pdf,fresh,duplicates,errors});
      } else {
        const {compare}=await import("./csv");
        show({ ...compare(entries,saved), errors });
      }
      tell(file.name + "　全" + entries.length + "件");
    } catch (e) { setImporting(false); tell(e instanceof Error ? e.message : "ファイルを確認してください。"); }
    finally { lock(false); }
  }
  async function save() {
    if (!selected.length || busy) return;
    lock(true);

    let cancelled=false;
    let count = 0;
    try {
      if(!preview?.pdf) {
        const { repeatedEntries } = await import("./csv");
        const matches = repeatedEntries(selected, preview?.duplicates ?? []);
        if (!await confirmDuplicates(matches, "追加登録")) {cancelled=true;return;}
      }
      while (count < selected.length) {
        const batch = selected.slice(count, count + 500);
        tell(count + " / " + selected.length + "件を登録中…");
        const { error } = await createClient().from("household_entries").insert(batch.map(t => ({ ...t, user_id: owner })));
        if (error) throw error;
        count += batch.length;
      }
      tell(count + "件を取り込みました。");
    } catch {
      tell(count + "件まで登録を確認しました。ファイルを再選択して登録済みの明細を確認してください。");
    } finally {
      lock(false);
      if(!cancelled){show(null); setImporting(false); done(dates[dates.length - 1].slice(0,7));}
    }
  }
  return <details className="min-w-0 max-w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm open:order-last open:w-full">
    <summary onClick={e => { if (busy || preview) e.preventDefault(); }} className="cursor-pointer font-bold text-blue-700">CSV・PDF取込</summary>
    {modal}
    <p className="my-3 text-sm">ソニー銀行の「ご利用明細書」PDF または家計簿CSV（UTF-8・Shift_JIS）を選択してください。PDFは端末内で読み取ります。</p>
    <a className="text-sm text-blue-700 underline" download="家計簿.csv" href={"data:text/csv;charset=utf-8," + encodeURIComponent("\uFEFF年月日,年,月,日,名称,区分,小計_税込,勘定区分,用途区分,備考,家計/経費\r\n")}>ひな形をダウンロード</a>
    <input className="my-3 block w-full text-sm file:mr-3 file:rounded-xl file:bg-blue-50 file:p-3 file:text-blue-800" aria-label="家計簿CSV・ソニー銀行PDF" type="file" accept=".csv,.pdf,application/pdf" disabled={disabled || busy}
      onChange={e => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void load(file); }}/>
    <p role="status" className="break-all">{status}</p>
    {preview && <div className="mt-3 space-y-3 text-sm">
      {!!preview.errors.length ? <div className="max-h-52 overflow-auto text-red-700">{preview.errors.map(msg => <p key={msg}>{msg}</p>)}</div> : <>
        {!!preview.duplicates.length && <details><summary className="cursor-pointer">登録済みと一致する明細　{preview.duplicates.length}件（通常は除外）</summary>
          <div className="max-h-44 overflow-auto">{preview.duplicates.map((t,i) => <p key={i}>{t.entry_date}　{t.scope}　{t.name}　{t.amount}円</p>)}</div>
          {!preview.pdf && <label><input type="checkbox" checked={include} disabled={busy} onChange={e=>toggle(e.target.checked)}/> 一致した明細も追加する（二重登録に注意）</label>}</details>}
        {preview.pdf && !!preview.fresh.length && <fieldset disabled={busy} className="space-y-2">
          <p>取引日と円建てのご利用金額を使用します。未確定 {preview.fresh.filter(t=>t.note.includes("未確定")).length}件は初期選択から除外。返品・取消は返金収入として扱います。</p>
          <p>固定費に振り分ける場合は、各行の「通常明細」から項目を選択してください。同じ固定費は月に1件までです。</p>
          {unavailable.size>0 && <p className="rounded-lg bg-amber-50 p-3 text-amber-900" role="alert">
            固定費の重複候補 {unavailable.size}件を除外しています。別の請求なら「通常明細」か別の固定費を選択してください。
            <button type="button" className="ml-2 underline" onClick={e=>e.currentTarget.closest("fieldset")?.querySelector("[data-conflict=true]")?.scrollIntoView({block:"center"})}>該当行を見る</button>
          </p>}
          <div className="flex flex-wrap items-center gap-3">
            <strong>{selected.length}件選択中（固定費 {pdfRows.filter(t=>t.fixed_id).length}件）</strong>
            <button type="button" className="text-blue-700 underline" onClick={()=>exclude(new Set(preview.fresh.flatMap((t,i)=>t.note.includes("未確定")?[i]:[])))}>確定分を選択</button>
            <button type="button" className="text-blue-700 underline" onClick={()=>exclude(new Set(preview.fresh.map((_,i)=>i)))}>すべて解除</button>
            {["家計","経費"].map(scope=><button type="button" className="rounded-lg bg-blue-50 p-2 text-blue-800" key={scope} onClick={()=>show({...preview,fresh:preview.fresh.map((t,i)=>omit.has(i)||fixed[i]?t:{...t,scope})})}>通常明細を{scope}に</button>)}
          </div>
          <div className="max-h-[50vh] overflow-auto rounded-xl border border-slate-200">
            {preview.fresh.map((t,i)=>{
              const cost=costs.find(c=>c.id===fixed[i]);
              const amount=occupied.get(slot(t,fixed[i]));
              return <div key={i} data-conflict={unavailable.has(i)} className="flex flex-wrap items-center gap-2 border-b border-slate-200 p-2 data-[conflict=true]:bg-amber-50">
              <label className="flex min-w-0 flex-1 basis-80 items-center gap-2">
                <input type="checkbox" className="size-5 shrink-0" disabled={unavailable.has(i)} checked={!omit.has(i)&&!unavailable.has(i)} onChange={e=>{const next=new Set(omit);if(e.target.checked) next.delete(i);else next.add(i);exclude(next)}}/>
                <span>{t.entry_date}</span><span className="flex-1 break-all">{t.name}{t.note.includes("未確定")&&<b className="ml-1 text-amber-700">未確定</b>}</span>
                <strong>{t.kind==="収入"?"返金 ":""}{t.amount.toLocaleString("ja-JP")}円</strong>
              </label>
              {t.kind==="支出"&&<select className="max-w-52 rounded border p-1" aria-label={t.name+"の固定費"} value={fixed[i]} onChange={e=>{
                const id=e.target.value;
                setFixed(fixed.map((old,j)=>j===i?id:old));

              }}>
                <option value="">通常明細</option>
                {costs.map(c=><option key={c.id} value={c.id}>固定費 ／ {c.name}（{c.category}）</option>)}
              </select>}
              {cost ? <span className="text-blue-800">{cost.scope}・{cost.category}・{cost.purpose}
                {unavailable.has(i)&&<b className="ml-2 text-amber-800">{amount!=null?"計上済み "+amount.toLocaleString("ja-JP")+"円":"同月に選択済み"}（除外）</b>}
              </span> : <>
              <select className="rounded border p-1" aria-label="家計・経費" value={t.scope} onChange={e=>update(i,{scope:e.target.value})}><option>家計</option><option>経費</option></select>
              <input className="w-28 rounded border p-1" aria-label="勘定区分" list="categories" maxLength={60} value={t.category} onChange={e=>update(i,{category:e.target.value})}/>
              {t.kind==="支出"&&<select className="rounded border p-1" aria-label="用途区分" value={t.purpose} onChange={e=>update(i,{purpose:e.target.value})}><option>消費</option><option>浪費</option><option>投資</option></select>}
              </>}
            </div>})}
          </div>
        </fieldset>}
        {!!selected.length && <>
          <p>{dates[0]} 〜 {dates[dates.length-1]}　収入 {total("収入")}円 ／ 支出 {total("支出")}円</p>
          {!preview.pdf && <div className="max-h-52 overflow-auto rounded-xl bg-slate-50 p-3">{selected.map((t,i) => <p className="break-all border-b border-slate-200 py-2" key={i}>{[t.entry_date,t.scope,t.name,t.kind,t.amount.toLocaleString("ja-JP")+"円",t.category,t.purpose,t.note].filter(Boolean).join("　")}</p>)}</div>}
          {selected.some(t=>!t.category.trim()) && <p role="alert">勘定区分を入力してください。</p>}
          <button disabled={disabled || busy || selected.some(t=>!t.category.trim())} className="rounded-xl bg-blue-600 px-5 py-3 font-bold text-white disabled:opacity-50" onClick={save}>{selected.length}件を取り込む</button>
        </>}
      </>}
      <button disabled={busy} className="ml-3 underline" onClick={() => { show(null); tell(""); setImporting(false); }}>キャンセル</button>
    </div>}
  </details>;
}
