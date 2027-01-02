import type {Transaction} from "./csv";

export function reviewKeys(rows:Transaction[],format:string){
  const counts=new Map<string,number>();
  return rows.map(t=>{
    const key=JSON.stringify([format,t.entry_date,t.kind,t.amount,t.name]);
    const occurrence=(counts.get(key)??0)+1;
    counts.set(key,occurrence);
    return key+":"+occurrence;
  });
}

export function unmatchedDebits(rows:Transaction[],saved:Transaction[]){
  const key=(row:Transaction)=>row.entry_date+"/"+row.amount;
  const counts=new Map<string,number>();
  for(const row of saved){
    if(row.kind==="支出"&&(row.note.startsWith("楽天銀行 デビット")||(row.note.startsWith("楽天銀行 口座")&&/デビット|debit/i.test(row.name.normalize("NFKC")))))
      counts.set(key(row),(counts.get(key(row))??0)+1);
  }
  const pending=new Set<number>();
  rows.forEach((row,i)=>{
    if(row.kind!=="支出"||!row.note.startsWith("楽天銀行 口座")||!/デビット|debit/i.test(row.name.normalize("NFKC")))return;
    const left=counts.get(key(row))??0;
    if(left>0)counts.set(key(row),left-1);
    else if(!row.note.includes("照合候補"))pending.add(i);
  });
  return pending;
}
