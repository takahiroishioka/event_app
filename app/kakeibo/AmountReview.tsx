import type {SavedMatch} from "./sameDayAmounts";

export default function AmountReview({match}:{match?:SavedMatch}){
  if(!match)return <td className="border-b border-slate-200 text-center text-slate-400">—</td>;
  return <td className="border-b border-amber-200 bg-amber-50 px-2 py-1 text-xs text-amber-950">
    <details className="w-52 whitespace-normal break-all">
      <summary className="cursor-pointer">
        <strong>{match.exact?"登録済み":"同日・同額"} {match.rows.length}件</strong>
        <span className="block truncate">{match.rows[0].kind}　{match.rows[0].name}</span>
      </summary>
      {match.rows.map((t,i)=><p key={i} className="border-t border-amber-200 py-1">
        {t.entry_date}　{t.amount.toLocaleString("ja-JP")}円　{t.kind}　{t.name}　{t.scope}　{t.category}　{t.note}
      </p>)}
    </details>
  </td>;
}
