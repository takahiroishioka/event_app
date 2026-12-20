"use client";

import { useId, useRef, useState } from "react";
import type { Transaction } from "./csv";

export function useDuplicateDialog() {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const resolve = useRef<((accepted: boolean) => void) | null>(null);
  const [matches, setMatches] = useState<Transaction[]>([]);
  const [action, setAction] = useState("");
  const cancel = useRef<HTMLButtonElement>(null);

  function confirmDuplicates(rows: Transaction[], label: string) {
    if (!rows.length) return Promise.resolve(true);
    if (!dialog.current || resolve.current) return Promise.resolve(false);
    setMatches(rows);
    setAction(label);
    dialog.current.returnValue = "";
    dialog.current.showModal();
    cancel.current?.focus();
    return new Promise<boolean>(accept => { resolve.current = accept; });
  }

  const modal = <dialog ref={dialog} aria-labelledby={titleId}
    className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-lg rounded-3xl bg-[#fff] p-6 text-slate-900 shadow-xl backdrop:bg-slate-950/50"
    onClose={e => {
      resolve.current?.(e.currentTarget.returnValue === "continue");
      resolve.current = null;
      setMatches([]);
    }}>
    <h2 id={titleId} className="text-xl font-bold">明細が重複しています</h2>
    <p className="my-3 text-sm">同じ内容の明細が{matches.length}件あります。このまま{action}しますか？</p>
    <div className="max-h-[45dvh] space-y-2 overflow-y-auto">
      {matches.map((row,i) => <div key={i} className="rounded-xl bg-slate-100 p-4 text-sm">
        <p>{row.entry_date.replaceAll("-", "/")}　{row.scope ?? '家計'}　{row.kind}</p>
        <div className="my-2 flex justify-between gap-3 text-lg font-bold">
          <span className="break-all">{row.name}</span><span className="shrink-0">{row.amount.toLocaleString("ja-JP")}円</span>
        </div>
        <p className="break-all">{[row.category,row.purpose].filter(Boolean).join(" ・ ")}</p>
        <p className="mt-1 whitespace-pre-wrap break-all text-slate-600">備考　{row.note || "なし"}</p>
      </div>)}
    </div>
    <form method="dialog" className="mt-5 grid gap-2 sm:grid-cols-2">
      <button ref={cancel} value="cancel" className="rounded-xl border border-slate-300 py-3 font-bold">入力に戻る</button>
      <button value="continue" className="rounded-xl bg-blue-600 py-3 font-bold text-white">そのまま{action}する</button>
    </form>
  </dialog>;
  return { modal, confirmDuplicates };
}

export function sameEntry(a: Transaction, b: Transaction) {
  return (a.scope ?? '家計') === (b.scope ?? '家計') && a.entry_date === b.entry_date && a.name === b.name && a.kind === b.kind &&
    a.amount === b.amount && a.category === b.category && a.purpose === b.purpose && a.note === b.note;
}
