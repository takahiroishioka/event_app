import { redirect } from "next/navigation";
import SiteHeader from "@/components/SiteHeader";
import { createClient } from "@/lib/supabase/server";
import { previewSeed } from "./exampleMonth";
import Ledger from "./Ledger";

export const metadata = { title: "家計簿", robots: { index: false } };

export default async function Page({ searchParams }: { searchParams: Promise<{ month?: string; scope?: string; preview?: string }> }) {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  const { month, scope, preview } = await searchParams;
  const validMonth = typeof month === "string" && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month);
  if (!user) redirect("/login?redirect="+encodeURIComponent("/kakeibo"+(validMonth?"?month="+month:"")));
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(new Date());
  const initial = validMonth && month !== today.slice(0,7)
    ? month + "-01" : today;
  const filter = scope === "business" ? "経費" : scope === "home" ? "家計" : "すべて";
  const seed = previewSeed(preview);
  return <>{!seed && <SiteHeader />}<Ledger seed={seed} key={user.id + initial + filter + seed} owner={user.id} today={initial} initialFilter={filter} /></>;
}
