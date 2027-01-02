import Link from "next/link";
import SiteHeader from "@/components/SiteHeader";
import {createClient} from "@/lib/supabase/server";
import {redirect} from "next/navigation";
import {exampleMonth,previewSeed} from "../exampleMonth";
import TaskSpaceLink from "../TaskSpaceLink";
import MonthDay,{type Entry} from "./MonthDay";

export const metadata={title:"月間＋単日 | 家計簿",robots:{index:false}};
export default async function Page({searchParams}:{searchParams:Promise<Record<string,string|undefined>>}){
 const p=await searchParams;
 const today=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Tokyo"}).format(new Date());
 const month=typeof p.month==="string"&&/^(20\d\d|2100)-(0[1-9]|1[0-2])$/.test(p.month)?p.month:today.slice(0,7);
 const [year,m]=month.split("-").map(Number);
 const days=new Date(Date.UTC(year,m,0)).getUTCDate();
 const day=Number(p.day);
 const selected=Number.isInteger(day)&&day>0&&day<=days?day:today.startsWith(month)?Number(today.slice(-2)):1;
 const seed=previewSeed(p.preview);
 const scope=p.scope==="business"||p.scope==="home"?p.scope:"all";
 const query="?month="+month+"&scope="+scope;
 const suffix=seed?"&preview="+seed:"";
 const base="/kakeibo/calendar"+query+"&day="+selected;
 const db=await createClient();
 const {data:{user}}=await db.auth.getUser();
 if(!user)redirect("/login?redirect="+encodeURIComponent(base+suffix));
 const rows:Entry[]=[];
 if(seed)rows.push(...exampleMonth(month,seed));
 else for(let offset=0;;offset+=500){
  const {data,error}=await db.from("household_entries")
   .select("entry_date,name,amount,category,purpose,kind,scope,fixed_id")
   .eq("user_id",user.id).gte("entry_date",month+"-01").lte("entry_date",month+"-"+days)
   .order("entry_date").order("id").range(offset,offset+499);
  if(error)return <main className="p-8"><p role="alert">明細を取得できませんでした。</p><Link href={"/kakeibo"+query}>家計簿に戻る</Link></main>;
  rows.push(...data);
  if(data.length<500)break;
 }
 return <>{!seed&&<SiteHeader/>}<main className="mx-auto max-w-[1600px] space-y-5 px-3 py-6 text-slate-900 tabular-nums sm:px-7">
  <header className="flex flex-wrap items-center gap-3 text-sm font-bold">
   <h1 className="mr-auto text-2xl font-black">月間＋単日</h1>
   <Link href={"/kakeibo"+query+suffix} className="rounded-xl bg-blue-600 px-4 py-3 text-white">家計簿</Link>
   <Link href={"/kakeibo/dashboard"+query+suffix} className="rounded-xl bg-slate-900 px-4 py-3 text-white">ダッシュボード</Link>
   {!seed&&<TaskSpaceLink month={month}/>}
  </header>
  <MonthDay key={base+suffix} {...{month,days,selected,scope,rows,seed,today}}/>
 </main></>;
}
