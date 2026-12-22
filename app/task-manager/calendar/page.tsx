import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import CalendarSettings from "@/components/task-manager/CalendarSettings";
export const metadata: Metadata = { title: "Googleカレンダー連携 | TaskSpace", robots: { index: false, follow: false } };
export default async function Page() {
  const db = await createClient(), { data: { user } } = await db.auth.getUser();
  if (!user) redirect("/taskspace/login");
  const { data: admin } = await db.rpc("is_global_admin");
  if (!admin) { const { data: member } = await db.rpc("is_taskspace_member"); if (!member) redirect("/taskspace/login"); }
  return <CalendarSettings isAdmin={Boolean(admin)} />;
}
