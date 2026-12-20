import { redirect } from "next/navigation";
import SiteHeader from "@/components/SiteHeader";
import { createClient } from "@/lib/supabase/server";
import Ledger from "./Ledger";

export const metadata = { title: "家計簿", robots: { index: false } };

export default async function Page() {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect("/login?redirect=/kakeibo");
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(new Date());
  return <><SiteHeader /><Ledger key={user.id} owner={user.id} today={today} /></>;
}
