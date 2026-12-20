"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { sameEntry, useDuplicateDialog } from "../DuplicateDialog";
import { change, draftOf, fields, labels, lastDay, recordOf, type Draft, type Field, type Row } from "./fields";
import type { Transaction } from "../csv";

const control = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm";
const button = control + " font-bold text-blue-800 disabled:opacity-40";
const widths = { month: "w-40", day: "w-16", name: "w-48", scope: "w-24", kind: "w-24", amount: "w-32", category: "w-32", purpose: "w-28", note: "w-56" };
const stamp = new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", dateStyle: "short", timeStyle: "medium" });
const pageSize = 50;

function Editor({ field, value, update, prefix }: {
  field: Field; value: string; update: (value: string) => void; prefix: string;
}) {
  const props = { "aria-label": prefix + labels[field], value, className: widths[field] +
    " rounded-md border border-transparent px-2 py-2 hover:border-slate-300 focus:bg-white focus:outline-blue-600",
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => update(e.target.value) };
  if (field === "note") return <textarea {...props} rows={1} maxLength={1000} placeholder="備考" />;
  if (field === "scope") return <select {...props}><option>家計</option><option>経費</option></select>;
  if (field === "kind") return <select {...props}><option>支出</option><option>収入</option></select>;
  return <input {...props} type={field === "month" ? "month" : "text"}
    inputMode={field === "day" || field === "amount" ? "numeric" : undefined}
    placeholder={field === "month" ? "2026-01" : labels[field]}
    maxLength={field === "name" ? 150 : field === "day" ? 2 : 60}/>;
}

type Change = { row: Row; next: Transaction; index: number };

export default function Recent({ owner }: { owner: string }) {
  const db = createClient();
  const [rows, setRows] = useState<Row[]>([]);
  const [more, setMore] = useState(true);
  const [busy, setBusy] = useState(true);
  const [message, tell] = useState("");
  const [drafts, setDrafts] = useState<Record<string,Draft>>({});
  const [selected, select] = useState(new Set<string>());
  const [field, setField] = useState<Field>("month");
  const [value, setValue] = useState("");
  const [preview, setPreview] = useState<Change[]>([]);
  const dialog = useRef<HTMLDialogElement>(null);
  const { modal, confirmDuplicates } = useDuplicateDialog();
  const count = Object.keys(drafts).length;
  const editable = rows.filter(row => !row.fixed_id);

  useEffect(() => {
    let active = true;
    db.from("household_entries").select("*").eq("user_id",owner)
      .order("created_at",{ascending:false}).order("id",{ascending:false}).limit(pageSize)
      .then(({data,error}) => {
        if (!active) return;
        if (error) tell("明細を読み込めませんでした。再読み込みしてください。");
        else { setRows(data); setMore(data.length === pageSize); }
        setBusy(false);
      });
    return () => { active = false; };
  }, [owner,db]);

  useEffect(() => {
    if (!count) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = true; };
    window.addEventListener("beforeunload",warn);
    return () => window.removeEventListener("beforeunload",warn);
  }, [count]);

  async function loadMore() {
    setBusy(true);
    const { data,error } = await db.from("household_entries").select("*").eq("user_id",owner)
      .order("created_at",{ascending:false}).order("id",{ascending:false}).range(rows.length,rows.length+pageSize-1);
    if (error) tell("読み込みに失敗しました。");
    else {
      const ids = new Set(rows.map(row => row.id));
      setRows([...rows,...data.filter(row => !ids.has(row.id))]);
      setMore(data.length === pageSize);
    }
    setBusy(false);
  }

  function apply(targets: Row[], key: Field, input: string) {
    const updated = { ...drafts };
    for (const row of targets) {
      const original = draftOf(row);
      const next = change(updated[row.id] ?? original,key,input);
      if (fields.every(f => next[f] === original[f])) delete updated[row.id];
      else updated[row.id] = next;
    }
    setDrafts(updated); tell("");
  }

  function review() {
    const changes: Change[] = [];
    for (const [index,row] of rows.entries()) {
      if (!drafts[row.id]) continue;
      const next = recordOf(drafts[row.id]);
      if (!next) {
        tell((index+1)+"行目の日付・名称・金額・勘定区分・支出の用途区分を確認してください。");
        return;
      }
      if (!sameEntry(row,next)) changes.push({row,next,index});
    }
    if (!changes.length) { setDrafts({}); tell("変更はありません。"); return; }
    setPreview(changes);
    dialog.current?.showModal();
  }

  async function save() {
    if (busy) return;
    dialog.current?.close();
    setBusy(true);
    const saved = new Map<string,Transaction>();
    try {
      const dates = [...new Set(preview.map(c => c.next.entry_date))];
      const changedIds = new Set(preview.map(c => c.row.id));
      const existing: Transaction[] = [];
      tell("重複を確認しています…");
      for (let i=0; i<dates.length; i+=50) {
        for (let start=0; ; start+=500) {
          const { data,error } = await db.from("household_entries").select("*").eq("user_id",owner)
            .in("entry_date",dates.slice(i,i+50)).order("id").range(start,start+499);
          if (error) throw error;
          existing.push(...data.filter(row => !changedIds.has(row.id)));
          if (data.length < 500) break;
        }
      }
      const duplicates: Transaction[] = [];
      for (const {next} of preview) {
        if (existing.some(row => sameEntry(row,next))) duplicates.push(next);
        existing.push(next);
      }
      if (!await confirmDuplicates(duplicates,"更新")) { tell("保存を取りやめました。"); return; }
      for (const {row,next} of preview) {
        tell("保存中　"+saved.size+" / "+preview.length+"件");
        const original = { entry_date:row.entry_date, name:row.name, kind:row.kind, amount:row.amount,
          scope:row.scope, category:row.category, purpose:row.purpose, note:row.note };
        const {error} = await db.from("household_entries").update(next)
          .match({user_id:owner,id:row.id,...original}).select("id").single();
        if (error) throw error;
        saved.set(row.id,next);
      }
      tell(saved.size+"件を保存しました。");
      select(new Set());
    } catch {
      tell(saved.size+"件の保存を確認しました。残りの行は通信エラーまたは別の編集がないか確認してください。");
    } finally {
      setRows(rows.map(row => ({ ...row,...saved.get(row.id) })));
      const remaining = {...drafts};
      for (const id of saved.keys()) delete remaining[id];
      setDrafts(remaining); setBusy(false);
    }
  }

  return <main className="w-full min-w-0 space-y-4 px-4 py-6 text-slate-900 lg:px-7">
    {modal}
    <Link className="font-bold text-blue-700" href="/kakeibo" onClick={e => {
      if (busy || (count && !confirm("保存していない変更を破棄しますか？"))) e.preventDefault();
    }}>← 家計簿へ戻る</Link>
    <h1 className="text-2xl font-black">直近の一括編集</h1>
    <p className="text-sm">登録が新しい順です。「ここまで」で最新行から選択できます。セルは直接編集でき、Enterで下の行に移動します。</p>
    <fieldset disabled={busy} className="min-w-0 rounded-2xl bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="mr-2">{selected.size}件選択</strong>
        <button className={button} onClick={() => select(new Set(editable.map(r=>r.id)))}>表示分を選択</button>
        <button className={button} onClick={() => select(new Set())}>選択解除</button>
        <select aria-label="一括変更する項目" className={control} value={field} onChange={e => {
          setField(e.target.value as Field); setValue(e.target.value === "kind" ? "支出" : e.target.value === "scope" ? "家計" : "");
        }}>{fields.map(f => <option key={f} value={f}>{labels[f]}</option>)}</select>
        <div className="rounded-lg border border-slate-300"><Editor prefix="変更先の" field={field} value={value} update={setValue}/></div>
        <button className={button} disabled={!selected.size || (field === "month" ? !lastDay(value) : field !== "note" && !value.trim())}
          onClick={() => apply(editable.filter(r=>selected.has(r.id)),field,value)}>選択行に反映</button>
      </div>
      <div className="my-3 flex flex-wrap items-center gap-3 text-sm">
        <span>変更した全{count}件が保存対象です。変更先にない日は月末に調整します。</span>
        <button className="ml-auto underline" disabled={!count} onClick={() => { if (confirm("変更をすべて元に戻しますか？")) setDrafts({}); }}>すべて元に戻す</button>
        <button disabled={!count} onClick={review} className="rounded-xl bg-blue-600 px-5 py-3 font-bold text-white disabled:opacity-40">変更を確認</button>
      </div>
      <p role="status" className="mb-2 font-bold text-blue-800">{message || (busy ? "読み込み中…" : "")}</p>
      <div className="max-h-[65vh] overflow-auto rounded-xl border border-slate-200">
        <table className="w-full border-separate border-spacing-0 whitespace-nowrap text-sm" onKeyDown={e => {
          if (e.key !== "Enter" || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229 ||
            !(e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) || e.target.type === "checkbox") return;
          e.preventDefault();
          const cell = e.target.closest("td");
          if (!cell) return;
          const inputs = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('td:nth-child('+(cell.cellIndex+1)+') :is(input,select,textarea)'));
          inputs[inputs.indexOf(e.target)+(e.shiftKey ? -1 : 1)]?.focus();
        }}>
          <thead className="sticky top-0 z-20 bg-slate-900 text-white"><tr>
            {["選択","登録日時",...fields.map(f=>labels[f]),"操作"].map(label=><th key={label} className="bg-slate-900 px-3 py-3 text-left">{label}</th>)}
          </tr></thead>
          <tbody>{rows.map((row,i) => {
            const original = draftOf(row), draft = drafts[row.id] ?? original;
            const checked = selected.has(row.id);
            return <tr key={row.id} className={checked ? "bg-blue-50" : "even:bg-slate-50"}>
              <td className="sticky left-0 z-10 border-b border-slate-200 bg-inherit px-2">
                {!row.fixed_id && <><input type="checkbox" aria-label={(i+1)+"行目を選択"} checked={checked} onChange={() => {
                  const ids = new Set(selected); if (checked) ids.delete(row.id); else ids.add(row.id); select(ids);
                }}/><button className="ml-2 py-2 text-xs text-blue-700" onClick={() => select(new Set(rows.slice(0,i+1).filter(r=>!r.fixed_id).map(r=>r.id)))}>ここまで</button></>}
              </td>
              <td className="border-b border-slate-200 px-2 text-xs text-slate-600">{i+1}. {stamp.format(new Date(row.created_at))}</td>
              {row.fixed_id ? <td colSpan={10} className="p-3">{row.entry_date}　{row.scope}　{row.name}　{row.amount.toLocaleString("ja-JP")}円　
                <Link className="text-blue-700 underline" target="_blank" href={"/kakeibo/fixed?month="+original.month}>固定費一覧で編集</Link></td> : <>
                {fields.map(f => <td key={f} className={"border-b border-l border-slate-200 p-1 "+(draft[f] !== original[f] ? "bg-amber-100" : "")}>
                  <Editor field={f} prefix={(i+1)+"行目の"} value={draft[f]} update={v => apply([row],f,v)}/>
                </td>)}
                <td><button className="px-3 text-blue-700 disabled:text-slate-400" disabled={!drafts[row.id]} onClick={() => {
                  const next = {...drafts}; delete next[row.id]; setDrafts(next);
                }}>元に戻す</button></td>
              </>}
            </tr>;
          })}</tbody>
        </table>
      </div>
      {more && <button className={button+" mt-3"} onClick={loadMore}>さらに50件を読み込む</button>}
      {!rows.length && !busy && !more && <p className="p-5 text-center">明細はありません。</p>}
    </fieldset>
    <dialog ref={dialog} className="fixed inset-0 m-auto w-[94vw] max-w-2xl rounded-2xl bg-[#fff] p-6 text-slate-900 backdrop:bg-black/50">
      <h2 className="text-xl font-bold">{preview.length}件の変更を保存しますか？</h2>
      <div className="my-4 max-h-[55vh] overflow-y-auto">
        {preview.map(({row,next,index}) => {
          const before = draftOf(row), after = draftOf(next);
          return <div key={row.id} className="break-all border-b border-slate-200 py-3">
            <strong>{index+1}行目　{row.entry_date}　{row.name}　{row.amount.toLocaleString("ja-JP")}円</strong>
            {fields.filter(f => before[f] !== after[f]).map(f => <p key={f}>{labels[f]}　{before[f] || "空欄"} → <b className="text-blue-700">{after[f] || "空欄"}</b></p>)}
          </div>;
        })}
      </div>
      <div className="flex justify-end gap-3"><button className={button} onClick={() => dialog.current?.close()}>編集に戻る</button>
        <button disabled={busy} className="rounded-xl bg-blue-600 px-4 py-3 font-bold text-white" onClick={save}>まとめて保存</button></div>
    </dialog>
  </main>;
}
