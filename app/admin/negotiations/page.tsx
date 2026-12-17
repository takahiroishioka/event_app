import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import NegotiationManager from "@/components/negotiations/NegotiationManager";

export const metadata: Metadata = { title: "商談進捗 | TaskSpace", robots: { index: false, follow: false } };
export default async function Page() {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect("/taskspace/login");
  const { data: admin, error } = await db.rpc("is_global_admin");
  if (error || !admin) redirect("/task-manager");
  return <NegotiationManager />;
}
