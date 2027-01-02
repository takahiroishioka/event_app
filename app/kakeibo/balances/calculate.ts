export const accounts=["rakuten","sony","mizuho","paypay","cash"] as const;
export type Account=typeof accounts[number];
export const labels={rakuten:"楽天銀行",sony:"ソニー銀行",mizuho:"みずほ銀行",paypay:"PayPay",cash:"現金",excluded:"対象外",unknown:"未設定"};
export type Entry={id:string;entry_date:string;amount:number;kind:string;name:string;note:string;cash_account:Account|"excluded"|null};
export type Opening=Record<Account,number|null>;
export function accountOf(row:Pick<Entry,"cash_account"|"note">){
  if(row.cash_account)return row.cash_account;
  if(/^楽天銀行 (口座|デビット)/.test(row.note))return "rakuten";
  if(row.note.startsWith("ソニー銀行 承認番号:"))return "sony";
  if(/^みずほ銀行(?: 口座|$)/.test(row.note))return "mizuho";
  if(row.note.startsWith("PayPay 取引番号:"))return "paypay";
  return "unknown";
}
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
    const cell=()=>({income:0,expense:0,balance:null as number|null});
    return {date:month+"-"+String(i+1).padStart(2,"0"),rakuten:cell(),sony:cell(),mizuho:cell(),paypay:cell(),cash:cell(),total:null as number|null};
  });
  for(const row of rows){
    const a=accountOf(row);
    const day=days[Number(row.entry_date.slice(-2))-1];
    if(a==="excluded"||a==="unknown"||day?.date!==row.entry_date)continue;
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
