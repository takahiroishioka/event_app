import { exampleMonth, previewSeed } from "../exampleMonth";
import ShareMode from "../ShareMode";
import TaskSpaceLink from "../TaskSpaceLink";
import FixedTrends from "./FixedTrends";
import { fixedTrends } from "./groupFixedCosts";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, ChevronRight, ArrowUpRight } from "lucide-react";
import SiteHeader from "@/components/SiteHeader";
import { createClient } from "@/lib/supabase/server";
import { purposeOrder, type PurposeTotals, summarize, type Item } from "./summary";

export const metadata = { title: "収支ダッシュボード | 家計簿", robots: { index: false } };
const yen = (n: number) => n.toLocaleString("ja-JP") + "円";
const percent = (n: number, total: number) => total ? Math.round(100*n/total) : 0;
const card = "min-w-0 rounded-3xl border border-slate-200 bg-white/95 p-5 shadow-sm sm:p-6";
const scopes = { all:"すべて", home:"家計", business:"経費" };
const colors = ["bg-blue-600","bg-teal-500","bg-violet-500","bg-amber-500","bg-sky-500"];

const shades = {消費:1,浪費:0.62,投資:0.32,未分類:1};
function Breakdown({ title, rows, total, parts }: { parts?: Map<string,PurposeTotals>; title: string; rows: [string,number][]; total: number }) {
  return <section className={card}>
    <h2 className="text-lg font-bold">{title}</h2>
    {parts && rows.length>0 && <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
      {purposeOrder.filter(p=>p!=="未分類" || Array.from(parts.values()).some(v=>v.未分類)).map(p=>
        <span key={p} className="inline-flex items-center gap-1"><i className={"h-3 w-3 rounded-sm "+(p==="未分類"?"bg-slate-400":"bg-blue-600")} style={{opacity:shades[p]}}/>{p}</span>)}
      <span>項目を押すと内訳を表示</span>
    </div>}
    {!rows.length && <p className="py-6 text-sm text-slate-500">この月の支出はありません。</p>}
    <div className="mt-4 max-h-80 space-y-4 overflow-auto">
      {rows.map(([name,value],i) => {
        const group=parts?.get(name);
        const color=colors[i%colors.length];
        const labels=purposeOrder.filter(p=>p!=="未分類" || group?.未分類);
        const bar=<>
        <div className="mb-1.5 flex items-baseline justify-between gap-2 text-sm">
          <span className="break-all">{name}</span>
          <span className="shrink-0 font-bold">{yen(value)} <span className="inline-block w-12 text-right font-normal text-slate-500">{percent(value,total)}%</span></span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-slate-100">
          <div className={"flex h-full overflow-hidden rounded-full "+(group?"bg-white":color)} style={{width:(total?100*value/total:0)+"%"}}>
            {group && labels.map(p=><span key={p} className={p==="未分類"?"bg-slate-400":color}
              style={{width:(value?100*group[p]/value:0)+"%",opacity:shades[p]}}/>)}
          </div>
        </div>
        </>;
        if(!group)return <div key={name}>{bar}</div>;
        return <details key={name}>
          <summary className="cursor-pointer list-none" title={labels.map(p=>p+" "+yen(group[p])).join(" ／ ")}>{bar}</summary>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums">
            {labels.map(p=><span key={p} className="inline-flex items-center gap-1">
              <i className={"h-2.5 w-2.5 rounded-sm "+(p==="未分類"?"bg-slate-400":color)} style={{opacity:shades[p]}}/>
              {p} {yen(group[p])}
            </span>)}
          </div>
        </details>;
      })}
    </div>
  </section>;
}

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ month?: string; scope?: string; preview?: string }> }) {
  const db = await createClient();
  const {data:{user}} = await db.auth.getUser();
  if (!user) redirect("/login?redirect=/kakeibo/dashboard");
  const params = await searchParams;
  const seed = previewSeed(params.preview);
  const suffix = seed ? "&preview="+seed : "";
  const today = new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Tokyo"}).format(new Date()).slice(0,7);
  const month = typeof params.month === "string" && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(params.month) ? params.month : today;
  const scope = params.scope === "business" || params.scope === "home" ? params.scope : "all";
  const [year,m] = month.split("-").map(Number);
  const url = (target: string, filter: string = scope) => "/kakeibo/dashboard?month="+target+"&scope="+filter+suffix;
  const at = (number: number) => new Date(Date.UTC(year,number-1,1)).toISOString().slice(0,7);
  const ledger = "/kakeibo?month="+month+"&scope="+scope+suffix;
  const items: Item[] = [];
  if (seed) {
    for (let i=1;i<=12;i++) items.push(...exampleMonth(at(i),seed));
  } else for (let offset=0; ; offset+=500) {
    const {data,error} = await db.from("household_entries")
      .select("name,entry_date,amount,kind,category,purpose,fixed_id,scope").eq("user_id",user.id)
      .gte("entry_date",year+"-01-01").lte("entry_date",year+"-12-31")
      .order("entry_date").order("id").range(offset,offset+499);
    if (error) return <><SiteHeader/><main className={card}><p role="alert">年間の明細を取得できませんでした。</p>
      <Link className="text-blue-700 underline" href={ledger}>家計簿に戻る</Link></main></>;
    items.push(...data);
    if (data.length < 500) break;
  }
  const {months,current,fixed,variable,categories,purposes,byCategory} = summarize(items,month,scopes[scope]);
  const {income,expense,count} = current;
  const max = Math.max(1,...months.flatMap(t=>[t.income,t.expense]));
  const balance = months.reduce((sum,t)=>sum+t.income-t.expense,0);
  return <>{!seed && <SiteHeader/>}<main className="mx-auto w-full max-w-[1600px] space-y-5 px-4 py-7 text-slate-900 tabular-nums sm:px-7">
    <header className="flex flex-wrap items-center justify-between gap-4">
      <h1 className="text-2xl font-black sm:text-3xl">収支ダッシュボード</h1>
      <ShareMode base={"/kakeibo/dashboard?month="+month+"&scope="+scope} seed={seed}/>
      <div className="flex flex-wrap items-center gap-4 text-sm font-bold">
        {!seed && <TaskSpaceLink month={month}/>}
        {!seed && <Link className="text-blue-800" href={"/kakeibo/fixed?month="+month}>固定費一覧</Link>}
        <Link className="flex items-center gap-1 rounded-xl bg-blue-600 px-4 py-3 text-white" href={ledger}>{seed ? "明細を見る" : "明細・入力"} <ArrowUpRight size={16}/></Link>
      </div>
    </header>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2 rounded-full bg-white p-1 font-bold shadow-sm">
        {month !== "1000-01" && <Link prefetch={false} className="p-2" aria-label="前月" href={url(at(m-1))}><ChevronLeft size={20}/></Link>}
        {year}年{m}月
        {month !== "9999-12" && <Link prefetch={false} className="p-2" aria-label="翌月" href={url(at(m+1))}><ChevronRight size={20}/></Link>}
        <Link className="mr-3 text-sm text-blue-700" href={url(today)}>今月</Link>
      </div>
      <nav aria-label="集計対象" className="flex rounded-full bg-white p-1 shadow-sm">
        {Object.entries(scopes).map(([key,label])=><Link key={key} href={url(month,key)} aria-current={key===scope?"page":undefined}
          className={"rounded-full px-5 py-2 text-sm font-bold "+(scope!==key?"text-slate-600":key==="home"?"bg-teal-700 text-white":key==="business"?"bg-violet-700 text-white":"bg-slate-900 text-white")}>{label}</Link>)}
      </nav>
    </div>
    <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
      <section className="grid grid-cols-2 items-center gap-5 rounded-3xl bg-linear-to-br from-slate-950 to-blue-900 p-6 text-white sm:grid-cols-3">
        <div className="col-span-2 sm:col-span-1"><p className="text-sm text-blue-100">月間収支 ・ {count}件</p>
          <p className="mt-2 break-all text-3xl font-black">{yen(income-expense)}</p></div>
        <div><p className="text-sm text-teal-200">収入</p><p className="mt-2 break-all text-xl font-bold">{yen(income)}</p></div>
        <div><p className="text-sm text-blue-200">支出</p><p className="mt-2 break-all text-xl font-bold">{yen(expense)}</p></div>
      </section>
      <section className={card}>
        <div className="flex justify-between gap-2 font-bold"><h2>固定費</h2><span>{yen(fixed)}</span></div>
        <div className={"my-3 h-3 overflow-hidden rounded-full "+(expense?"bg-sky-200":"bg-slate-100")}>
          <div className="h-full bg-blue-600" style={{width:percent(fixed,expense)+"%"}}/>
        </div>
        <div className="flex justify-between text-sm text-slate-600"><span>その他の支出</span><span>{yen(variable)}</span></div>
      </section>
    </div>
    <section className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">{year}年の収支推移</h2>
        <p className="text-sm">年間収支　<strong>{yen(balance)}</strong></p>
      </div>
      <p className="my-3 text-xs text-slate-600"><span className="text-teal-700">● 収入</span>　<span className="text-blue-700">● 支出</span>　月を選ぶと内訳が切り替わります</p>
      <div className="grid grid-cols-12 gap-0.5 sm:gap-2">
        {months.map((t,i)=><Link key={i} prefetch={false} href={url(at(i+1))} aria-current={m===i+1?"date":undefined}
          aria-label={(i+1)+"月 収入"+yen(t.income)+" 支出"+yen(t.expense)}
          className={"rounded-lg pt-2 text-center text-xs hover:bg-blue-100 "+(i+1===m?"bg-blue-50 font-bold text-blue-800":"")}>
          <div className="flex h-40 items-end justify-center gap-0.5 border-b border-slate-200 sm:gap-1">
            <span className="w-1/3 max-w-6 rounded-t bg-teal-500" style={{height:t.income/max*100+"%"}}/>
            <span className="w-1/3 max-w-6 rounded-t bg-blue-600" style={{height:t.expense/max*100+"%"}}/>
          </div>
          <div className="py-2">{i+1}月</div>
        </Link>)}
      </div>
    </section>
    <FixedTrends year={year} trends={fixedTrends(items,scopes[scope])}/>
    <div className="grid gap-5 md:grid-cols-2">
      <Breakdown title={m+"月の勘定区分別支出"} rows={categories} parts={byCategory} total={expense}/>
      <Breakdown title={m+"月の用途別支出"} rows={purposes} total={expense}/>
    </div>
  </main></>;
}
