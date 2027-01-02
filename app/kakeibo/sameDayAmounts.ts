import type {Transaction} from "./csv";

export type MatchGroup={key:string; indexes:number[]; saved:Transaction[]};

export function sameDayAmounts(fresh:Transaction[],saved:Transaction[]){
  const groups=new Map<string,MatchGroup>();
  const keyOf=(t:Transaction)=>t.entry_date+"/"+t.amount;
  fresh.forEach((row,i)=>{
    const key=keyOf(row);
    const group=groups.get(key)??{key,indexes:[],saved:[]};
    group.indexes.push(i);
    groups.set(key,group);
  });
  for(const row of saved)groups.get(keyOf(row))?.saved.push(row);
  return [...groups.values()].filter(g=>g.saved.length||g.indexes.length>1)
    .sort((a,b)=>Number(!!b.saved.length)-Number(!!a.saved.length)||a.key.localeCompare(b.key));
}
