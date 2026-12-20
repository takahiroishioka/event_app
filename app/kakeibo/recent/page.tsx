import { redirect } from "next/navigation";
import SiteHeader from "@/components/SiteHeader";
import { createClient } from "@/lib/supabase/server";
import Recent from "./Recent";

export const metadata = { title: "直近の一括編集 | 家計簿", robots: { index: false } };

export default async function Page() {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect("/login?redirect=/kakeibo/recent");
  return <><SiteHeader /><Recent key={user.id} owner={user.id} /></>;
}
