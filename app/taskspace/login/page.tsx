import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import TaskSpaceLogin from "@/components/task-manager/TaskSpaceLogin";

export const metadata: Metadata = { title: "TaskSpace | ログイン", description: "TaskSpace専用のログイン・利用登録ページ。", robots: { index: false, follow: false } };
export default async function Page({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (user) {
    const { data: admin } = await db.rpc("is_global_admin");
    if (admin) redirect("/task-manager");
    const { data: member, error } = await db.rpc("is_taskspace_member");
    if (!error && member) redirect("/task-manager");
  }
  const { error } = await searchParams;
  return <TaskSpaceLogin error={error === "registration_failed" ? "利用者登録が完了しませんでした。管理者に設定を確認してください。" : error ? "認証が完了しませんでした。もう一度ログインしてください。" : ""} />;
}
