import type {Transaction} from "./csv";

export type SavedMatch={rows:Transaction[];exact:boolean};

export function sameDayAmounts(rows:Transaction[],saved:Transaction[],identity:(t:Transaction)=>string){
  const amounts=new Map<string,Transaction[]>(),ids=new Map<string,Transaction>();
  const key=(t:Transaction)=>t.entry_date+"/"+t.amount;
  for(const row of saved){
    const k=key(row);
    const group=amounts.get(k)??[];
    group.push(row);
    amounts.set(k,group);
    const id=identity(row);
    if(id)ids.set(id,row);
  }
  const matches=new Map<number,SavedMatch>();
  rows.forEach((row,i)=>{
    const exact=ids.get(identity(row));
    const group=amounts.get(key(row))??[];
    if(exact||group.length)matches.set(i,{exact:!!exact,rows:exact?[exact,...group.filter(t=>t!==exact)]:group});
  });
  return matches;
}
