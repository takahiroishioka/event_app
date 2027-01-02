"use client";

import {reviewKeys,unmatchedDebits} from "./review";
import {categoryOptions} from "./CategoryField";
import {sameDayAmounts,type SavedMatch} from "./sameDayAmounts";
import NewFixedCost from "./NewFixedCost";
import PdfSheet from "./PdfSheet";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { asFixed, prepareFixed, slot, type Cost, type Saved } from "./pdfFixed";
import type { Transaction } from "./csv";

type Preview = { matches:Map<number,SavedMatch>; format?: "sony"|"paypay"|"csv"|"rakuten"; source?: Transaction[]; fresh: Transaction[]; errors: string[] };

type Draft={format:NonNullable<Preview["format"]>;source:Transaction[];fresh:Transaction[];fixed:string[];omit:number[];review?:number[];matched:number[]};
const drafts=()=>createClient().from("household_import_drafts");

export default function Import({ choices=[], owner, disabled, done, setImporting }: { choices?:string[]; owner: string; disabled: boolean; done: (month: string) => void; setImporting: (value: boolean) => void }) {
  const [revision,setRevision]=useState<string|null>(null);
  const [preview, show] = useState<Preview | null>(null);
  const [status, tell] = useState("");
  const [busy, lock] = useState(false);
  const [review,setReview]=useState(new Set<number>());
  const [omit,exclude] = useState<Set<number>>(new Set());
  const [adding,setAdding]=useState<number|null>(null);
  const [costs,setCosts]=useState<Cost[]>([]);
  const [fixed,setFixed]=useState<string[]>([]);
  const [occupied,setOccupied]=useState(new Map<string,number>());
  const categories=categoryOptions([...choices,...costs.map(c=>c.category)]);
  const used=new Set<string>();
  const unavailable=new Set<number>();
  const held:{user_id:string;source_key:string;original_name:string;entry:Saved}[]=[];
  const keys=preview?.source?reviewKeys(preview.source,preview.format!):[];
  const sheetRows:Saved[]=[];
  if(preview?.format) preview.fresh.forEach((t,i)=>{
    if(preview.matches.get(i)?.exact && preview.format!=="csv")return;
    const c=costs.find(c=>c.id===fixed[i]);
    const key=slot(t,fixed[i]);
    const original=preview.source![i];
    const entry={...t,name:t.name.trim(),category:t.category.trim(),note:preview.format==="csv"?t.note:[original.note,t.note.trim()].filter(Boolean).join(" ／ ")};
    const current=c?{...asFixed(entry,c),name:entry.name}:entry;
    if(review.has(i)){
      held.push({user_id:owner,source_key:keys[i],original_name:original.name,entry:current});
      return;
    }
    if(c && (occupied.has(key)||used.has(key))){unavailable.add(i);return;}
    if(omit.has(i))return;
    if(c)used.add(key);
    sheetRows.push(current);
  });
  const selected=sheetRows;
  const dates = (selected.length?selected:held.map(r=>r.entry)).map(row => row.entry_date).sort();
  const total = (kind: string) => selected.reduce((sum, t) => sum + (t.kind === kind ? t.amount : 0), 0).toLocaleString("ja-JP");
  async function load(file: File, rakuten?:File[]) {
    setRevision(null);setAdding(null);
    const pdf=/\.pdf$/i.test(file.name) || file.type==="application/pdf";
    setImporting(true); lock(true); show(null); tell("明細を照合中…");
    try {
      if(rakuten){
        if(rakuten.length>2)throw Error("口座とデビットのCSVを各1件選択してください。");
        const {parseRakuten,reconcileRakuten}=await import("./rakuten");
        const {decode}=await import("./csv");
        const types=new Set<boolean>();
        const rows:Transaction[]=[];
        for(const f of rakuten){
          const result=parseRakuten(decode(await f.arrayBuffer()));
          if(!result)throw Error(f.name+" の列名を認識できません。楽天銀行の見出し付きCSVを選択してください。");
          if(types.has(result.bank))throw Error("同じ種類のCSVが2件あります。口座とデビットを各1件選択してください。");
          if(result.errors.length||!result.entries.length)throw Error(f.name+" "+(result.errors[0]??"明細がありません。"));
          types.add(result.bank);
          rows.push(...result.entries);
        }
        await prepare(reconcileRakuten(rows),"rakuten",rakuten.map(f=>f.name).join(" ＋ "));
        return;
      }
      const {readSony}=await import("./sony");
      const csv=pdf?null:await import("./csv");
      const text=csv?csv.decode(await file.arrayBuffer()):"";
      const pay=csv?await import("./paypay"):null;
      const parsed=pay?.parsePayPay(text);
      const format=pdf?"sony":parsed?"paypay":"csv";
      const {entries,errors}=pdf?{entries:await readSony(file),errors:[]}:parsed??csv!.parseLedger(text);
      if (!entries.length || errors.length) {
        setImporting(false);
        show({ errors, fresh: [], matches:new Map() });
        tell(errors.length ? "エラーを修正してから、もう一度選択してください。" : "明細がありません。");
        return;
      }
      await prepare(entries,format,file.name);
    } catch (e) { setImporting(false); tell(e instanceof Error ? e.message : "ファイルを確認してください。"); }
    finally { lock(false); }
  }

  async function prepare(entries:Transaction[],format:Draft["format"],label:string,draft?:Draft){
      const identity=format==="rakuten"?()=>"":format==="paypay"?(await import("./paypay")).payKey:format==="sony"?(await import("./sony")).sonyKey:(await import("./csv")).keyOf;
      const allDates = entries.map(t => t.entry_date).sort();
      const saved: Saved[] = [];
      const first=format?allDates[0].slice(0,7)+"-01":allDates[0];
      const last=format?new Date(Date.UTC(+allDates.at(-1)!.slice(0,4),+allDates.at(-1)!.slice(5,7),0)).toISOString().slice(0,10):allDates.at(-1)!;
      for (;;) {
        const { data, error } = await createClient().from("household_entries").select("*")
          .eq("user_id",owner).gte("entry_date",first).lte("entry_date",last)
          .order("id").range(saved.length, saved.length + 499);
        if (error) throw Error("登録済み明細の照合に失敗しました。");
        saved.push(...data);
        if (data.length < 500) break;
      }
      const matches=sameDayAmounts(entries,saved,identity);
      const {data:allCosts,error}=format==="csv"?{data:[],error:null}:await createClient().from("household_fixed_costs").select("*").eq("user_id",owner).order("name");
      if(error) throw Error("固定費一覧を取得できませんでした。再度お試しください。");
      const data=allCosts.filter(item=>!item.is_hidden);
      const plan=prepareFixed(entries,saved);
      if(format==="csv")plan.omit.clear();
      const ignored=draft?new Set(draft.omit):plan.omit;
      const previous=new Set(draft?.matched);
      for(const i of matches.keys())if(!previous.has(i))ignored.add(i);
      const ids=draft?.fixed.map((id,i)=>{
        if(!id||data.some(c=>c.id===id))return id;
        ignored.add(i);
        return "";
      })??plan.ids;
      const pending=draft?.review?new Set(draft.review):format==="rakuten"?unmatchedDebits(entries,saved):new Set<number>();
      for(const i of pending){
        if(!entries[i]||(matches.get(i)?.exact&&format!=="csv"))pending.delete(i);
        else ignored.add(i);
      }
      setReview(pending);
      setCosts(data);setFixed(ids);setOccupied(plan.occupied);exclude(ignored);
      show({matches,format,source:entries,fresh:draft?.fresh??(format==="csv"?entries:entries.map(t=>({...t,note:""}))),errors:[]});
      tell(label+"　全"+entries.length+"件"+(draft?.fixed.some((id,i)=>id!==ids[i])?"　非表示または削除された固定費の行は選択を外しました。":""));
  }

  async function resume(){
    lock(true);setImporting(true);tell("下書きを照合中…");
    try{
      const {data,error}=await drafts().select("revision,payload").eq("user_id",owner).maybeSingle();
      if(error)throw error;
      if(!data){tell("保存された下書きはありません。");setImporting(false);return;}
      const draft:Draft=data.payload;
      await prepare(draft.source,draft.format,"下書きを再開しました",draft);
      setRevision(data.revision);
    }catch{setImporting(false);tell("下書きの読み込みに失敗しました。");}
    finally{lock(false);}
  }

  async function storeDraft(){
    if(!preview?.format||!preview.source)return;
    lock(true);
    try{
      const payload:Draft={source:preview.source,fresh:preview.fresh,format:preview.format,fixed,omit:[...omit],review:[...review],matched:[...preview.matches.keys()]};
      const next=crypto.randomUUID();
      const result=revision
        ?await drafts().update({payload,revision:next}).eq("user_id",owner).eq("revision",revision).select("revision")
        :await drafts().insert({user_id:owner,payload,revision:next}).select("revision");
      if(result.error?.code==="23505"||(!result.error&&!result.data?.length)){
        tell("別の下書きがあるか、他の端末で変更されました。保存していません。既存の下書きを再開してください。");return;
      }
      if(result.error)throw result.error;
      setRevision(next);tell("下書きを保存しました。同じアカウントのPCで「下書きを再開」を押してください。");
    }catch{tell("下書きを保存できませんでした。画面を閉じずに再度お試しください。");}
    finally{lock(false);}
  }

  async function removeDraft(version=revision){
    if(!revision)return;
    const {error,data}=await drafts().delete().eq("user_id",owner).eq("revision",version).select("revision");
    if(error||!data.length)throw Error();
    setRevision(null);
  }

  async function discard(){
    if(!confirm("保存済みの下書きを削除しますか？"))return;
    lock(true);
    try{await removeDraft();show(null);setImporting(false);tell("下書きを削除しました。");}
    catch{tell("削除できませんでした。下書きを再読み込みしてください。");}
    finally{lock(false);}
  }

  async function save() {
    if ((!selected.length&&!held.length) || busy) return;
    lock(true);

    let version=revision;
    if(revision){
      try{
        version=crypto.randomUUID();
        const {data,error}=await drafts().update({revision:version}).eq("user_id",owner).eq("revision",revision).select("revision");
        if(error||!data.length)throw Error();
        setRevision(version);
      }catch{
        tell("最新の下書きを確認できないため、取り込みを中止しました。下書きを再読み込みしてください。");
        lock(false);return;
      }
    }
    if(held.length){
      try{
        const {error}=await createClient().from("household_reviews").upsert(held,{onConflict:"user_id,source_key",ignoreDuplicates:true});
        if(error)throw error;
      }catch{
        tell("要確認を保存できなかったため、通常の取り込みも中止しました。");lock(false);return;
      }
    }
    let count = 0;
    try {
      while (count < selected.length) {
        const batch = selected.slice(count, count + 500);
        tell(count + " / " + selected.length + "件を登録中…");
        const { error } = await createClient().from("household_entries").insert(batch.map(t => ({ ...t, user_id: owner })));
        if (error) throw error;
        count += batch.length;
      }
      try{await removeDraft(version);tell(count + "件を取り込みました。"+(held.length?" 要確認 "+held.length+"件（保存済みを含む）":""));}
      catch{tell(count+"件を取り込みましたが、下書きが残っています。再取込にご注意ください。");}
    } catch {
      tell(count + "件まで登録を確認しました。ファイルを再選択して登録済みの明細を確認してください。");
    } finally {
      lock(false);
      show(null); setImporting(false); done(dates[dates.length - 1].slice(0,7));
    }
  }
  return <details className="min-w-0 max-w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm open:order-last open:w-full">
    <summary onClick={e => { if (busy || preview) e.preventDefault(); }} className="cursor-pointer font-bold text-blue-700">CSV・PDF取込</summary>
    <p className="my-3 text-sm">PayPayの取引履歴CSV、ソニー銀行の「ご利用明細書」PDF または家計簿CSV（UTF-8・Shift_JIS）を選択してください。ファイルは端末内で読み取ります。</p>
    <a className="text-sm text-blue-700 underline" download="家計簿.csv" href={"data:text/csv;charset=utf-8," + encodeURIComponent("\uFEFF年月日,年,月,日,名称,区分,小計_税込,勘定区分,用途区分,備考,家計/経費\r\n")}>ひな形をダウンロード</a>
    <input className="my-3 block w-full text-sm file:mr-3 file:rounded-xl file:bg-blue-50 file:p-3 file:text-blue-800" aria-label="家計簿CSV・PayPay CSV・ソニー銀行PDF" type="file" accept=".csv,.pdf,application/pdf" disabled={disabled || busy || !!preview?.format}
      onChange={e => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void load(file); }}/>
    <label className="my-3 block font-bold">楽天銀行（口座・デビット）
      <span className="block font-normal">入出金明細とデビット利用明細のCSVを各1件、同時に選択できます。片方だけでも取り込めます。</span>
      <input type="file" multiple accept=".csv,text/csv" className="my-2 block w-full file:mr-3 file:rounded-xl file:bg-blue-50 file:p-3 file:text-blue-800"
        disabled={disabled||busy||!!preview?.format} onChange={e=>{const files=Array.from(e.target.files??[]);e.target.value="";if(files.length)void load(files[0],files)}}/>
    </label>
    {!preview?.format&&<button type="button" className="mb-2 rounded-lg bg-blue-50 p-3 font-bold text-blue-800" disabled={busy||disabled} onClick={resume}>下書きを再開</button>}
    <p role="status" className="break-all">{status}</p>
    {preview && <div className="mt-3 space-y-3 text-sm">
      {!!preview.errors.length ? <div className="max-h-52 overflow-auto text-red-700">{preview.errors.map(msg => <p key={msg}>{msg}</p>)}</div> : <>
        {preview.format && !!preview.fresh.length && <fieldset disabled={busy} className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" disabled={adding!==null} className="rounded-lg bg-blue-700 p-3 font-bold text-white disabled:opacity-50" onClick={storeDraft}>下書きを保存</button>
            {revision&&<button type="button" className="text-red-700 underline" onClick={discard}>下書きを削除</button>}
            <span>編集内容をアカウントに1件保存し、別の端末で再開できます。元ファイルは送信しません。</span>
          </div>
          {preview.format==="rakuten"&&<p className="bg-amber-50 p-2">楽天銀行の照合候補 {preview.source!.filter(t=>t.note.includes("照合候補")).length}件を初期選択から除外。口座にデビットの記載があり、同日・同額・同じ入出金区分なら、確定したデビットと上から1件ずつ照合し、店名のあるデビットを優先します。未照合のデビット引き落としは自動で要確認にします。日付がずれた取引は手動で確認してください。</p>}
          {preview.format==="paypay"?<p>支払いと送金は支出、受け取りは収入として初期選択しています。チャージ・ポイント付与は必要な行だけ選択してください。</p>:
          preview.format==="sony"&&<p>取引日と円建てのご利用金額を使用します。未確定 {preview.source!.filter(t=>t.note.includes("未確定")).length}件は初期選択から除外。返品・取消は返金収入として扱います。</p>}
          {preview.format!=="csv"&&<p>固定費に振り分ける場合は、各行の「通常明細」から項目を選択してください。同じ固定費は月に1件までです。</p>}
          {unavailable.size>0 && <p className="rounded-lg bg-amber-50 p-3 text-amber-900" role="alert">
            固定費の重複候補 {unavailable.size}件を除外しています。別の請求なら「通常明細」か別の固定費を選択してください。
            <button type="button" className="ml-2 underline" onClick={e=>e.currentTarget.closest("fieldset")?.querySelector("[data-conflict=true]")?.scrollIntoView({block:"center"})}>該当行を見る</button>
          </p>}
          <strong>{selected.length}件選択中（固定費 {sheetRows.filter(t=>t.fixed_id).length}件）</strong>
          {adding!==null&&<NewFixedCost categories={categories} row={preview.fresh[adding]} owner={owner} costs={costs}
            close={()=>setAdding(null)} created={cost=>{
              setCosts(old=>[...old,cost].sort((a,b)=>a.name.localeCompare(b.name,"ja")));
              setFixed(old=>old.map((id,i)=>i===adding?cost.id:id));
              setAdding(null);
            }}/>}
          <p className="font-bold text-amber-900">要確認 {held.length}件 ／ {held.reduce((sum,r)=>sum+r.entry.amount,0).toLocaleString()}円　要確認は収支に含めず、一覧に保存します。</p>
          <PdfSheet review={review} setReview={setReview} savedMatches={preview.matches} ledgerCsv={preview.format==="csv"} categories={categories} newCost={setAdding} rows={preview.fresh} source={preview.source!} change={fresh=>show({...preview,fresh})}
            fixed={fixed} setFixed={setFixed} costs={costs} unavailable={unavailable} occupied={occupied} omit={omit} exclude={exclude}/>
        </fieldset>}
        {(!!selected.length||!!held.length) && <>
          <p>{dates[0]} 〜 {dates[dates.length-1]}　収入 {total("収入")}円 ／ 支出 {total("支出")}円</p>
          {selected.some(t=>!t.category.trim()||!t.name.trim()) && <p role="alert">件名と勘定区分を入力してください。</p>}
          <button disabled={disabled || busy || selected.some(t=>!t.category.trim()||!t.name.trim())} className="rounded-xl bg-blue-600 px-5 py-3 font-bold text-white disabled:opacity-50" onClick={save}>{selected.length?selected.length+"件を取り込む":""}{held.length?(selected.length?" ＋ ":"")+"要確認"+held.length+"件を保存":""}</button>
        </>}
      </>}
      <button disabled={busy} className="ml-3 underline" onClick={() => { show(null); setRevision(null); setAdding(null); tell(""); setImporting(false); }}>キャンセル</button>
    </div>}
  </details>;
}
