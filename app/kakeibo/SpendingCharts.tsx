const yen = (value: number) => value.toLocaleString("ja-JP") + "円";
const labels = ["消費", "浪費", "投資", "その他"];
const colors = ["#60caff", "#ff997c", "#50e3ba", "#c4b5fd"];

export default function SpendingCharts({ totals, expense, daily, selected, select }: {
  totals: Map<string, number>; expense: number; daily: number[]; selected: number | null; select: (index: number | null) => void;
}) {

  const amounts = labels.slice(0,3).map(label => totals.get(label) ?? 0);
  const other = expense - amounts.reduce((sum,n) => sum+n,0);
  if (other) amounts.push(other);
  const ends = amounts.map((_,i) => expense ? amounts.slice(0,i+1).reduce((a,b)=>a+b,0) / expense * 100 : 0);
  const stops = ends.map((end,i) => colors[i]+" "+(ends[i-1] ?? 0)+"% "+end+"%");
  const peak = Math.max(...daily);
  const index = selected ?? daily.indexOf(peak);
  const total = daily.reduce((sum,value) => sum+value,0);

  return <div className="grid min-w-0 gap-5 border-t border-white/20 pt-4 tabular-nums lg:grid-cols-[380px_minmax(0,1fr)] xl:border-t-0 xl:border-l xl:pt-0 xl:pl-5">
    <section>
      <h2 className="text-sm font-bold">支出の内訳</h2>
      <div className="mt-3 flex items-center gap-3 sm:gap-6">
        <div aria-hidden="true" className="size-24 shrink-0 rounded-full sm:size-32"
          style={{background:expense ? "conic-gradient("+stops.join(",")+")" : "#334155",
            maskImage:"radial-gradient(circle, transparent 46%, black 47%)"}}/>
        <ul className="min-w-0 max-w-56 flex-1 space-y-2 text-xs sm:text-sm">
          {amounts.map((value,i) => <li key={labels[i]} className="flex flex-wrap items-center gap-x-2">
            <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{backgroundColor:colors[i]}}/>{labels[i]}</span>
            <strong className="ml-auto">{yen(value)}</strong>
            <span className="w-12 text-right text-blue-100">{expense ? (value/expense*100).toFixed(1)+"%" : "—"}</span>
          </li>)}
        </ul>
      </div>
    </section>
    <section className="min-w-0 lg:border-l lg:border-white/20 lg:pl-6">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm">
        <h2 className="font-bold">日別支出（固定費を除く）</h2>
        <span>合計 <strong>{yen(total)}</strong></span>
      </div>
      <p className="mt-2 text-xs text-amber-200" aria-live="polite">
        {peak || selected !== null ? (selected === null ? "最多　" : "")+(index+1)+"日　"+yen(daily[index]) : "対象の支出はありません"}
        {selected !== null && <button type="button" className="ml-3 underline underline-offset-2" onClick={()=>select(null)}>月全体の明細に戻す</button>}
      </p>
      <div className="mt-2 overflow-x-auto">
        <div className="flex min-w-max">
          {daily.map((value,i) => <button key={i} type="button" aria-label={(i+1)+"日 "+yen(value)}
            aria-pressed={selected === i} onClick={()=>select(selected === i ? null : i)}
            className="group min-w-6 flex-1 cursor-pointer text-xs focus-visible:outline-2 focus-visible:-outline-offset-2">
            <span className="flex h-20 items-end justify-center border-b border-white/30 bg-[linear-gradient(to_bottom,#ffffff1a_1px,transparent_1px)] bg-size-[100%_50%]">
              <span className={"w-2/3 max-w-7 rounded-t-sm "+(i===index ? "bg-amber-300" : "bg-sky-300 group-hover:bg-white")}
                style={{height:value ? Math.max(2,100*value/peak)+"%" : 0}}/>
            </span>
            <span className={"block py-1 "+(i===index ? "text-amber-200" : "text-blue-100")}>{i+1}</span>
          </button>)}
        </div>
      </div>
    </section>
  </div>;
}
