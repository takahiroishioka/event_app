"use client";

import { Shuffle } from "lucide-react";
import { useRouter } from "next/navigation";

export default function ShareMode({ base, seed, disabled }: { base: string; seed: string; disabled?: boolean }) {
  const router = useRouter();
  function shuffle() {
    const next = crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(8,"0");
    if (seed) router.replace(base + "&preview=" + next, { scroll: false });
    else window.open(base + "&preview=" + next, "_blank", "noopener,noreferrer");
  }
  return <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
    {seed && <span className="rounded-full bg-amber-100 px-3 py-2 text-amber-950">投稿用・架空データ</span>}
    <button type="button" disabled={disabled} onClick={shuffle}
      className="inline-flex items-center gap-2 rounded-xl bg-indigo-700 px-4 py-3 text-white hover:bg-indigo-800 disabled:opacity-50">
      <Shuffle size={16} aria-hidden/>{seed ? "もう一度シャッフル" : "投稿用にシャッフル"}
    </button>
    {seed && <button type="button" className="rounded-xl border border-slate-300 bg-white px-3 py-3" onClick={() => router.replace(base)}>通常表示に戻す</button>}
  </div>;
}
