import { redirect } from "next/navigation";
import SiteHeader from "@/components/SiteHeader";
import { createClient } from "@/lib/supabase/server";
import Presets from "../Presets";

export const metadata = { title: "家計簿のプリセット管理", robots: { index: false } };

export default async function Page() {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect("/login?redirect=/kakeibo/presets");
  return <><SiteHeader /><Presets key={user.id} owner={user.id} /></>;
}
