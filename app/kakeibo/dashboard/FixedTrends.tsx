import type { fixedTrends } from "./groupFixedCosts";

const yen = (value: number) => value.toLocaleString("ja-JP") + "円";

export default function FixedTrends({ trends, year }: {
  trends: ReturnType<typeof fixedTrends>; year: number;
}) {
  return <section className="rounded-3xl border border-slate-200 bg-white/95 p-5 shadow-sm sm:p-6">
    <h2 className="text-lg font-bold">{year}年の食費・通信費・変動固定費の推移</h2>
    <p className="mt-1 text-sm text-slate-600">{trends.length
      ? "食費と通信費は勘定区分ごとの合計です。その他の固定費は月額が変わった項目を表示します。空欄は未入力です。"
      : "この年に対象の支出はありません。"}</p>
    <div className="grid gap-x-8 lg:grid-cols-2">
      {trends.map(([id,{name, category, values}]) => {
        const max = Math.max(1, ...values.map(v => v ?? 0));
        const y = (v: number) => 128 - 112 * v / max;
        return <section key={id} className="mt-5 min-w-0 border-t border-slate-200 pt-4">
          <h3 className="break-all font-bold">{name} <span className="text-sm font-normal text-slate-500">{category}</span></h3>
          <div className="mt-2 overflow-x-auto">
            <div className="min-w-[624px]">
              <svg viewBox="0 0 624 140" aria-hidden="true" className="block w-full">
                {[16,44,72,100,128].map(h => <path key={h} d={"M0 "+h+"H624"} stroke="#e2e8f0"/>)}
                {values.map((v,i) => {
                  if (v === null) return null;
                  const x = 26 + i * 52;
                  const prev = values[i-1];
                  return <g key={i}>
                    {prev != null && <line x1={x-52} y1={y(prev)} x2={x} y2={y(v)} stroke="#2563eb" strokeWidth="3"/>}
                    <circle cx={x} cy={y(v)} r="4.5" fill="#1d4ed8" stroke="white" strokeWidth="1.5">
                      <title>{i+1}月 {yen(v)}</title>
                    </circle>
                  </g>;
                })}
              </svg>
              <dl className="grid grid-cols-12 text-center text-xs">
                {values.map((v,i) => <div key={i}>
                  <dt className="text-slate-500">{i+1}月</dt>
                  <dd className="mt-1 break-all font-semibold">{v === null ? "—" : yen(v)}</dd>
                </div>)}
              </dl>
            </div>
          </div>
        </section>;
      })}
    </div>
  </section>;
}
