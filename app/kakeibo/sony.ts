import type { Transaction } from "./csv";

export type Cell = { x:number; y:number; text:string };
export function parsePage(cells:Cell[], page:number):Transaction[] {
  const lines=cells.map(c=>({...c,text:c.text.normalize("NFKC").trim()})).filter(c=>c.text);
  const fail=(n:number):never=>{throw Error(page+"ページ"+(n?" "+n+"件目":"")+"を読み取れません。ソニー銀行の「ご利用明細書」PDFを確認してください。")};
  if(!["ソニー銀行","お取引日","ご利用金額","確定日"].every(label=>lines.some(c=>c.text===label))) fail(0);
  const dates=lines.filter(c=>c.x<55 && /^\d{2}\/\d{2}\/\d{2}$/.test(c.text));
  const approvals=lines.filter(c=>/^承認番号:/.test(c.text));
  if(!dates.length || dates.length!==approvals.length) fail(0);
  return dates.map(({y,text},i)=>{
    const line=lines.filter(c=>Math.abs(c.y-y)<2).sort((a,b)=>a.x-b.x);
    const col=(left:number,right:number)=>line.filter(c=>c.x>=left&&c.x<right).map(c=>c.text).join(" ");
    const name=col(55,245);
    const amountText=col(285,370).replace(/,/g,"");
    const entry_date="20"+text.replaceAll("/","-");
    const approval=approvals.find(c=>c.y<y && c.y>=y-12)?.text.match(/^承認番号:(\d{6})$/)?.[1];
    const confirmed=col(520,590);
    const amount=Number(amountText);
    if(!approval || !name || name.length>150 || col(245,285)!=="JPY" ||
      !/^(未|\d{2}\/\d{2}\/\d{2})$/.test(confirmed) || !/^-?\d+(\.00)?$/.test(amountText)
      || !amount || Math.abs(amount)>999999999 || !Number.isFinite(Date.parse(entry_date))
      || new Date(entry_date).toISOString().slice(0,10)!==entry_date) fail(i+1);
    return {entry_date,name,amount:Math.abs(amount),kind:amount<0?"収入":"支出",
      category:amount<0?"返金":"未分類",purpose:amount<0?"":"消費",scope:"家計",
      note:"ソニー銀行 承認番号:"+approval+(confirmed==="未"?" 未確定":"")+(amount<0?" 返品・取消":"")};
  });
}

export function sonyKey(t:Transaction) {
  const id=t.note?.match(/^ソニー銀行 承認番号:(\d{6})\b/)?.[1];
  return id ? [t.entry_date,t.kind,id].join("/") : "";
}

export async function readSony(file:File) {
  if(file.size>16*1024*1024) throw Error("16MB以下のPDFを選択してください。");
  const pdf=await import("pdfjs-dist");
  const base="/pdfjs/"+pdf.version+"/";
  pdf.GlobalWorkerOptions.workerSrc=base+"pdf.worker.min.mjs";
  const job=pdf.getDocument({data:await file.arrayBuffer(),cMapUrl:base+"cmaps/",cMapPacked:true,isEvalSupported:false});
  const entries:Transaction[]=[];
  try {
    const doc=await job.promise;
    for(let i=1;i<=doc.numPages;i++){
      const page=await doc.getPage(i);
      const content=await page.getTextContent();
      entries.push(...parsePage(content.items.flatMap(c=>"str" in c?[{x:c.transform[4],y:c.transform[5],text:c.str}]:[]),i));
      page.cleanup();
    }
    return entries;
  } finally {await job.destroy()}
}
