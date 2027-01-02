export const accounts=["rakuten","sony","paypay_bank","mizuho"] as const;
export type Account=typeof accounts[number];
export const labels={rakuten:"楽天銀行",sony:"ソニー銀行",paypay_bank:"PayPay銀行",mizuho:"みずほ銀行"};
export const uses={rakuten:"家族共用",sony:"事業",paypay_bank:"個人",mizuho:"証券用"};
export type Entry={source?:'bank'|'debit'|'pdf';excluded?:boolean;entry_date:string;amount:number;kind:"収入"|"支出";name:string;bank:Account;reported:number|null};
export type Opening=Record<Account,number|null>;
export function parseBalance(value:string){
  const s=value.normalize("NFKC").trim().replace(/^−/,"-");
  if(!s)return null;
  if(!/^-?(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(s))return undefined;
  const n=Number(s.replaceAll(",",""));
  return Math.abs(n)<=999999999999?n:undefined;
}
export function dailyBalances(month:string,opening:Opening,rows:Entry[]){
  const [year,m]=month.split("-").map(Number);
  const days=Array.from({length:new Date(Date.UTC(year,m,0)).getUTCDate()},(_,i)=>{
    const cell=()=>({income:0,expense:0,balance:null as number|null,reported:null as number|null});
    return {date:month+"-"+String(i+1).padStart(2,"0"),rakuten:cell(),sony:cell(),mizuho:cell(),paypay_bank:cell(),total:null as number|null};
  });
  for(const row of rows){
    const a=row.bank;
    const day=days[Number(row.entry_date.slice(-2))-1];
    if(!accounts.includes(a)||day?.date!==row.entry_date)continue;
    if(row.reported!=null)day[a].reported=row.reported;
    if(row.excluded)continue;
    day[a][row.kind==="支出"?"expense":"income"]+=row.amount;
  }
  const running={...opening};
  for(const day of days)for(const a of accounts){
    const start=running[a];
    if(start===null)continue;
    day[a].balance=running[a]=start+day[a].income-day[a].expense;
    day.total=(day.total??0)+running[a];
  }
  return days;
}

export function isDebit(r:Entry){return r.source==="debit"||r.source==="pdf"}
export function combineStatements(saved:Entry[],incoming:Entry[],debit:boolean){
  return [...saved.filter(r=>r.bank===incoming[0]?.bank&&isDebit(r)!==debit),
    ...incoming.map((r):Entry=>({...r,source:debit?(r.bank==="sony"?"pdf":"debit"):"bank"}))].sort((a,b)=>a.entry_date.localeCompare(b.entry_date));
}
export function matchKey(r:Entry){return [r.entry_date,r.kind,r.amount].join("/")}
export function overlaps(entries:Entry[]){
  const bank=new Set(entries.filter(r=>!isDebit(r)).map(matchKey));
  return new Set(entries.filter(r=>isDebit(r)&&bank.has(matchKey(r))).map(matchKey));
}
