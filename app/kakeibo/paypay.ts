import {read,utils} from "xlsx";
import type {Transaction} from "./csv";

function yen(text:string){
  if(!text||text==="-")return 0;
  if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(text))return NaN;
  return Number(text.replaceAll(",",""));
}

export function payKey(row:Transaction){
  return row.note?.match(/^PayPay 取引番号:[\w-]+ [^／]+?(?= ／ |$)/)?.[0]??"";
}

// Keep long transaction numbers as text, including leading zeroes.
export function parsePayPay(text:string){
  if(!text.split(/\r?\n/,1)[0].includes("取引番号"))return null;
  const book=read(text.replace(/^\uFEFF/,""),{type:"string",raw:true,FS:",",cellFormula:false});
  const [head,...rows]=utils.sheet_to_json<string[]>(book.Sheets[book.SheetNames[0]],{header:1,raw:true,defval:"",blankrows:false});
  const cols=head.map(v=>String(v).normalize("NFKC").trim());
  const names=["取引日","出金金額(円)","入金金額(円)","取引内容","取引先","取引番号"];
  if(!names.every(n=>cols.includes(n)))return null;
  const entries:Transaction[]=[],errors:string[]=[];
  rows.forEach((row,i)=>{
    const [date,out,inc,type,merchant,id]=names.map(n=>String(row[cols.indexOf(n)]??"").trim());
    const match=date.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?$/);
    const day=match?[match[1],match[2].padStart(2,"0"),match[3].padStart(2,"0")].join("-"):"";
    const debit=yen(out),credit=yen(inc),amount=debit+credit;
    const name=merchant&&merchant!=="-"?merchant:type;
    if(!Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0,10)!==day
      ||!Number.isInteger(amount)||amount<1||amount>999999999||(debit&&credit)
      ||!type||type.length>80||!name||name.length>150||!/^\w[\w-]{0,99}$/.test(id)){
      errors.push((i+2)+"行目　PayPayの取引日・金額・取引内容・取引先・取引番号を確認してください。");
      return;
    }
    entries.push({entry_date:day,name,kind:debit?"支出":"収入",amount,category:"未分類",
      purpose:debit?"消費":"",scope:"家計",note:"PayPay 取引番号:"+id+" "+type});
  });
  return {entries,errors};
}
