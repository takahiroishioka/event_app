import {redirect} from "next/navigation";
import {createClient} from "@/lib/supabase/server";
import Balances from "./Balances";

export const metadata={title:"口座残高 | 家計簿",robots:{index:false}};
export default async function Page({searchParams}:{searchParams:Promise<{month?:string}>}){
  const {month}=await searchParams;
  const initial=typeof month==="string"&&/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)?month:
    new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Tokyo"}).format(new Date()).slice(0,7);
  const db=await createClient();
  const {data:{user}}=await db.auth.getUser();
  if(!user)redirect("/login?redirect="+encodeURIComponent("/kakeibo/balances?month="+initial));
  return <Balances key={user.id+initial} owner={user.id} initial={initial}/>;
}
