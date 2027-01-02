import type { Transaction } from "./csv";

export type Cost = Pick<Transaction,"name"|"scope"|"category"|"purpose"> & {id:string};
export type Saved = Transaction & {fixed_id?:string|null; fixed_month?:string|null};
export const slot=(t:Transaction,id:string)=>t.entry_date.slice(0,7)+":"+id;

export function payType(row:Transaction){
  return row.note.match(/^PayPay 取引番号:[\w-]+ (.+)$/)?.[1];
}
export function skipByDefault(row:Transaction){
  const type=payType(row);
  if(!type)return row.note.includes("未確定")||row.note.includes("照合候補");
  if(row.kind==="収入")return type!=="受け取った金額";
  return type!=="支払い" && type!=="送った金額";
}

export function prepareFixed(rows:Transaction[],saved:Saved[]){
  const occupied=new Map<string,number>();
  for(const t of saved) if(t.fixed_id) occupied.set(slot(t,t.fixed_id),t.amount);
  const ids=rows.map(()=>"");
  const omit=new Set(rows.flatMap((t,i)=>skipByDefault(t)?[i]:[]));
  return {ids,occupied,omit};
}

export function asFixed(t:Transaction,c:Cost):Saved {
  return {...t,name:c.name,scope:c.scope,category:c.category,purpose:c.purpose,
    fixed_id:c.id,fixed_month:t.entry_date.slice(0,7)+"-01",note:t.note+" ／ "+t.name};
}
