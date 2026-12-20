"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Transaction } from "./csv";
import { useDuplicateDialog } from "./DuplicateDialog";

type Preview = { fresh: Transaction[]; duplicates: Transaction[]; errors: string[] };

export default function Import({ owner, disabled, done, setImporting }: { owner: string; disabled: boolean; done: (month: string) => void; setImporting: (value: boolean) => void }) {
  const [preview, show] = useState<Preview | null>(null);
  const { modal, confirmDuplicates } = useDuplicateDialog();
  const [status, tell] = useState("");
  const [busy, lock] = useState(false);
  const [include, toggle] = useState(false);
  const selected = preview ? include ? [...preview.fresh, ...preview.duplicates] : preview.fresh : [];
  const dates = selected.map(row => row.entry_date).sort();
  const total = (kind: string) => selected.reduce((sum, t) => sum + (t.kind === kind ? t.amount : 0), 0).toLocaleString("ja-JP");
  async function load(file: File) {
    setImporting(true); lock(true); show(null); toggle(false); tell("明細を照合中…");
    try {
      const { parseLedger, decode, compare } = await import("./csv");
      const { entries, errors } = parseLedger(decode(await file.arrayBuffer()));
      if (!entries.length || errors.length) {
        setImporting(false);
        show({ errors, fresh: [], duplicates: [] });
        tell(errors.length ? "エラーを修正してから、もう一度選択してください。" : "明細がありません。");
        return;
      }
      const allDates = entries.map(t => t.entry_date).sort();
      const saved: Transaction[] = [];
      for (;;) {
        const { data, error } = await createClient().from("household_entries").select("*")
          .eq("user_id",owner).gte("entry_date",allDates[0]).lte("entry_date",allDates[allDates.length-1])
          .order("id").range(saved.length, saved.length + 499);
        if (error) throw Error("登録済み明細の照合に失敗しました。");
        saved.push(...data);
        if (data.length < 500) break;
      }
      show({ ...compare(entries,saved), errors }); tell(file.name + "　全" + entries.length + "件");
    } catch (e) { setImporting(false); tell(e instanceof Error ? e.message : "CSVを確認してください。"); }
    finally { lock(false); }
  }
  async function save() {
    if (!selected.length || busy) return;
    lock(true);
    const { repeatedEntries } = await import("./csv");
    const matches = repeatedEntries(selected, preview?.duplicates ?? []);
    if (!await confirmDuplicates(matches, "追加登録")) { lock(false); return; }
    let count = 0;
    try {
      while (count < selected.length) {
        const batch = selected.slice(count, count + 500);
        tell(count + " / " + selected.length + "件を登録中…");
        const { error } = await createClient().from("household_entries").insert(batch.map(t => ({ ...t, user_id: owner })));
        if (error) throw error;
        count += batch.length;
      }
      tell(count + "件を取り込みました。");
    } catch {
      tell(count + "件まで登録を確認しました。CSVを再選択して登録済みの明細を確認してください。");
    } finally {
      show(null); lock(false); setImporting(false);
      done(dates[dates.length - 1].slice(0,7));
    }
  }
  return <details className="min-w-0 max-w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm open:order-last open:w-full">
    <summary onClick={e => { if (busy || preview) e.preventDefault(); }} className="cursor-pointer font-bold text-blue-700">CSV取込</summary>
    {modal}
    <p className="my-3 text-sm">Excelの見出しを含むCSV（UTF-8・Shift_JIS）を選択してください。複数年をまとめて取り込めます。</p>
    <a className="text-sm text-blue-700 underline" download="家計簿.csv" href={"data:text/csv;charset=utf-8," + encodeURIComponent("\uFEFF年月日,年,月,日,名称,区分,小計_税込,勘定区分,用途区分,備考,家計/経費\r\n")}>ひな形をダウンロード</a>
    <input className="my-3 block w-full text-sm file:mr-3 file:rounded-xl file:bg-blue-50 file:p-3 file:text-blue-800" aria-label="家計簿CSV" type="file" accept=".csv" disabled={disabled || busy}
      onChange={e => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void load(file); }}/>
    <p role="status" className="break-all">{status}</p>
    {preview && <div className="mt-3 space-y-3 text-sm">
      {!!preview.errors.length ? <div className="max-h-52 overflow-auto text-red-700">{preview.errors.map(msg => <p key={msg}>{msg}</p>)}</div> : <>
        {!!preview.duplicates.length && <details><summary className="cursor-pointer">登録済みと一致する明細　{preview.duplicates.length}件（通常は除外）</summary>
          <div className="max-h-44 overflow-auto">{preview.duplicates.map((t,i) => <p key={i}>{t.entry_date}　{t.scope}　{t.name}　{t.amount}円</p>)}</div>
          <label><input type="checkbox" checked={include} disabled={busy} onChange={e=>toggle(e.target.checked)}/> 一致した明細も追加する（二重登録に注意）</label></details>}
        {!!selected.length && <>
          <p>{dates[0]} 〜 {dates[dates.length-1]}　収入 {total("収入")}円 ／ 支出 {total("支出")}円</p>
          <div className="max-h-52 overflow-auto rounded-xl bg-slate-50 p-3">{selected.map((t,i) => <p className="break-all border-b border-slate-200 py-2" key={i}>{[t.entry_date,t.scope,t.name,t.kind,t.amount.toLocaleString("ja-JP")+"円",t.category,t.purpose,t.note].filter(Boolean).join("　")}</p>)}</div>
          <button disabled={disabled || busy} className="rounded-xl bg-blue-600 px-5 py-3 font-bold text-white disabled:opacity-50" onClick={save}>{selected.length}件を取り込む</button>
        </>}
      </>}
      <button disabled={busy} className="ml-3 underline" onClick={() => { show(null); tell(""); setImporting(false); }}>キャンセル</button>
    </div>}
  </details>;
}
