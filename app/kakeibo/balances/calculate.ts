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
    const value=day[a].reported??running[a];
    if(value===null)continue;
    day[a].balance=running[a]=value;
    day.total=(day.total??0)+running[a];
  }
  return days;
}

export function isDebit(r:Entry){return r.source==="debit"||r.source==="pdf"}

export function mergeStatements(saved:Entry[],incoming:Entry[],debit:boolean){
  // 同じ店で同額の買い物が複数回あっても、既存の件数分だけ照合する。
  const key=(r:Entry)=>JSON.stringify([r.bank,r.entry_date,r.kind,r.amount,r.name.normalize("NFKC").trim()]);
  const groups=new Map<string,Entry[]>();
  const previous=saved.filter(r=>r.bank===incoming[0]?.bank&&isDebit(r)===debit);
  for(const row of previous){
    const id=key(row);
    if(!groups.has(id))groups.set(id,[]);
    groups.get(id)!.push(row);
  }
  const matched=new Set<Entry>();
  const added=new Set<Entry>();
  const updates=new Map<Entry,Entry>();
  const imported=incoming.map((row):Entry=>{
    const old=groups.get(key(row))?.shift();
    const item:Entry={...old,...row,source:debit?(row.bank==="sony"?"pdf":"debit"):"bank"};
    if(old){
      matched.add(old);
      item.reported=row.reported??old.reported;
      if(old.excluded!==undefined)item.excluded=old.excluded;
      updates.set(old,item);
    }else added.add(item);
    return item;
  });
  const retained=previous.filter(r=>!matched.has(r));
  // 追加のない古いファイルを再読込しても、同日の最終残高を巻き戻さない。
  const changedDays=new Set(Array.from(added,r=>r.entry_date));
  const active=[
    ...previous.filter(r=>!changedDays.has(r.entry_date)).map(r=>updates.get(r)??r),
    ...retained.filter(r=>changedDays.has(r.entry_date)),
    ...imported.filter(r=>changedDays.has(r.entry_date)),
  ];
  const entries=[...saved.filter(r=>r.bank!==incoming[0]?.bank||isDebit(r)!==debit),...active]
    .sort((a,b)=>a.entry_date.localeCompare(b.entry_date));
  return {entries,added:added.size,matched:matched.size,retained:retained.length};
}
export function matchKey(r:Entry){return [r.entry_date,r.kind,r.amount].join("/")}
export function overlaps(entries:Entry[]){
  const bank=new Set(entries.filter(r=>!isDebit(r)).map(matchKey));
  return new Set(entries.filter(r=>isDebit(r)&&bank.has(matchKey(r))).map(matchKey));
}
