import {read,utils} from "xlsx";
import type {Transaction} from "./csv";

const normalize=(s:string)=>s.normalize("NFKC").replace(/[\s_]/g,"").replace(/\(円\)$/,"");
export function parseRakuten(text:string){
  const book=read(text.replace(/^\uFEFF/,""),{type:"string",raw:true,FS:",",cellFormula:false});
  const rows=utils.sheet_to_json<string[]>(book.Sheets[book.SheetNames[0]],{header:1,raw:true,defval:"",blankrows:true});
  for(const [idx,header] of rows.slice(0,30).entries()){
    const cols=header.map(v=>normalize(String(v)));
    const find=(...names:string[])=>cols.findIndex(c=>names.includes(c));
    const bank=find("入出金","入出金額")>=0&&find("入出金先内容","入出金内容")>=0;
    const date=bank?find("取引日","取引年月日"):find("ご利用日","利用日","利用年月日","ご利用年月日","ご利用日時","利用日時");
    const name=bank?find("入出金先内容","入出金内容"):find("ご利用店名","利用店名","加盟店名","ご利用加盟店名","利用加盟店名","ご利用先","利用先","利用店舗名","ご利用店舗名");
    const amount=bank?find("入出金","入出金額"):find("ご利用金額","利用金額","ご利用金額(日本円)","利用金額(日本円)","ご利用額","利用額","円換算額","ご利用金額(円貨)");
    if(Math.min(date,name,amount)<0)continue;
    const status=find("ご利用区分","利用区分","取引区分","取引種別","状態","ステータス");
    const entries:Transaction[]=[],errors:string[]=[];
    rows.slice(idx+1).forEach((row,i)=>{
      if(!row.some(v=>String(v).trim()))return;
      const cell=(n:number)=>String(row[n]??"").trim();
      const parts=cell(date).normalize("NFKC").match(/^(\d{4})[年./-]?(\d{1,2})[月./-]?(\d{1,2})日?(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?$/);
      const day=parts?[parts[1],parts[2].padStart(2,"0"),parts[3].padStart(2,"0")].join("-"):"";
      const raw=cell(amount).normalize("NFKC").replace(/[¥円\s]/g,"").replace(/^[△▲−]/,"-");
      const yen=/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(raw)?Number(raw.replaceAll(",","")):NaN;
      const title=cell(name);
      if(!Number.isFinite(Date.parse(day))||new Date(day).toISOString().slice(0,10)!==day||!yen||Math.abs(yen)>999999999||!title||title.length>150){
        errors.push((idx+i+2)+"行目　楽天銀行の日付・金額・取引先を確認してください。");return;
      }
      const income=bank?yen>0:yen<0||/返金|返品|取消|キャンセル/.test(cell(status));
      const note=bank?"楽天銀行 口座":"楽天銀行 デビット"+(/未確定|保留/.test(cell(status))?" 未確定":"");
      entries.push({entry_date:day,name:title,amount:Math.abs(yen),kind:income?"収入":"支出",category:"未分類",scope:"家計",purpose:income?"":"消費",note});
    });
    return {bank,entries,errors};
  }
  return null;
}

export function reconcileRakuten(rows:Transaction[]){
  const groups=new Map<string,{bank:Transaction[];card:Transaction[]}>();
  for(const row of rows){
    const bank=row.note==="楽天銀行 口座";
    if(bank&&!/デビット|debit/i.test(row.name.normalize("NFKC")))continue;
    const key=[row.entry_date,row.kind,row.amount].join("/");
    const group=groups.get(key)??{bank:[],card:[]};
    group[bank?"bank":"card"].push(row);
    groups.set(key,group);
  }
  for(const {bank,card} of groups.values()){
    if(!bank.length||!card.length)continue;
    const unique=bank.length===1&&card.length===1&&!card[0].note.includes("未確定");
    for(const row of unique?bank:card)row.note+=" 照合候補";
    for(const row of unique?card:bank)row.note+=unique?" 口座と一致":" 要確認（口座優先）";
  }
  return rows.sort((a,b)=>a.entry_date.localeCompare(b.entry_date)||a.amount-b.amount);
}
