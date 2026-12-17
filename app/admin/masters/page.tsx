import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import MasterManager from "@/components/masters/MasterManager";

export const metadata: Metadata = { title: "原料・仕入先マスタ | TaskSpace", robots: { index: false, follow: false } };
export default async function Page() {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect("/taskspace/login");
  const { data: admin, error } = await db.rpc("is_global_admin");
  if (error || !admin) redirect("/task-manager");
  return <MasterManager />;
}
