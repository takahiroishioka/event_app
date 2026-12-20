import { redirect } from "next/navigation";
import SiteHeader from "@/components/SiteHeader";
import { createClient } from "@/lib/supabase/server";
import FixedCosts from "./FixedCosts";

export const metadata = { title: "固定費一覧 | 家計簿", robots: { index: false } };

export default async function Page({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect("/login?redirect=/kakeibo/fixed");
  const { month } = await searchParams;
  const initial = typeof month === "string" && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)
    ? month : new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(new Date()).slice(0,7);
  return <><SiteHeader /><FixedCosts key={user.id + initial} owner={user.id} month={initial} /></>;
}
