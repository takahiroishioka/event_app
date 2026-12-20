import { redirect } from "next/navigation";
import SiteHeader from "@/components/SiteHeader";
import { createClient } from "@/lib/supabase/server";
import Ledger from "./Ledger";

export const metadata = { title: "家計簿", robots: { index: false } };

export default async function Page({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect("/login?redirect=/kakeibo");
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(new Date());
  const { month } = await searchParams;
  const initial = typeof month === "string" && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month) && month !== today.slice(0,7)
    ? month + "-01" : today;
  return <><SiteHeader /><Ledger key={user.id + initial} owner={user.id} today={initial} /></>;
}
