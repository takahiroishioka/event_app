import type {Account,Entry} from "./calculate";
export const columns={date:"日付",name:"摘要",net:"入出金（符号付き）",debit:"出金",credit:"入金",balance:"取引後残高"};
export type Mapping=Record<keyof typeof columns,number>;
export function detect(header:string[]):Mapping{
  const h=header.map(v=>v.normalize("NFKC").replace(/\s|\(円\)|円$|^お|^ご/g,""));
  const col=(re:RegExp)=>h.findIndex(c=>re.test(c));
  return {date:col(/^(取引日付?|取引年月日|年月日|日付|勘定日)$/),name:col(/^(入出金先内容|入出金内容|摘要|取引内容|内容|取引先|明細|摘要内容|備考)$/),
    net:col(/^(入出金額?|取引金額|金額)$/),debit:col(/^(出金(金額|額)?|支払(い)?(金額|額)?|引出(し)?(金額|額)?)$/),
    credit:col(/^(入金(金額|額)?|預(入|り|かり|け入れ)?(金額|額)?)$/),balance:col(/残高/)};
}
export function parseRows(rows:string[][],start:number,map:Mapping,bank:Account,month:string,reverse:boolean){
  const entries:Entry[]=[];
  if(map.date<0||(map.net<0&&(map.debit<0||map.credit<0)))throw Error("日付と、符号付き金額または出金・入金の両列を指定してください。");
  const used=[map.date,map.name,map.balance,...(map.net>=0?[map.net]:[map.debit,map.credit])].filter(n=>n>=0);
  if(new Set(used).size!==used.length)throw Error("同じ列を複数の項目に指定しています。");
  const header=rows[start-1]??[];
  const currency=bank==="sony"?header.indexOf("通貨"):-1;
  const info=bank==="sony"?header.indexOf("参考情報"):-1;
  let outside=0;
  rows.slice(start).forEach((r,i)=>{
    const fail=()=>{throw Error((start+i+1)+"行目の日付・金額・列指定を確認してください。")};
    if(!r.some(v=>v.trim()))return;
    const raw=(j:number)=>(r[j]??"").normalize("NFKC").trim();
    const d=raw(map.date).match(/^(\d{4})[年./-]?(\d{1,2})[月./-]?(\d{1,2})日?(?:[ T]\d{1,2}:\d{2}(:\d{2})?)?$/);
    if(!d)return fail();
    const day=[d[1],d[2].padStart(2,"0"),d[3].padStart(2,"0")].join("-");
    if(!Number.isFinite(Date.parse(day))||new Date(day).toISOString().slice(0,10)!==day)return fail();
    if(!day.startsWith(month+"-")){outside++;return;}
    if(currency>=0&&raw(currency)!=="JPY")throw Error("日本円の明細を選択してください。");
    const money=(j:number)=>{
      const value=raw(j);
      const s=(bank==='sony'?value.replace(/\.0+$/,''):value).replace(/[¥円\s]/g,"").replace(/^[△▲−]/,"-");
      if(!s||s==="-")return null;
      if(!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(s))return fail();
      const n=Number(s.replaceAll(",",""));
      return Math.abs(n)<=999999999999?n:fail();
    };
    const debit=map.net<0?Math.abs(money(map.debit)??0):0;
    const credit=map.net<0?(money(map.credit)??0):0;
    const net=map.net>=0?money(map.net):credit-debit;
    if(net===null||credit<0||(debit&&credit))return fail();
    entries.push({entry_date:day,name:[raw(map.name),info!==map.name?raw(info):""].filter(Boolean).join(" ／ ")||"摘要なし",bank,amount:Math.abs(net),kind:net<0?"支出":"収入",reported:money(map.balance)});
  });
  if(!entries.length)throw Error(month+" の明細がありません。");
  if(reverse)entries.reverse();
  entries.sort((a,b)=>a.entry_date.localeCompare(b.entry_date));
  return {entries,outside};
}
