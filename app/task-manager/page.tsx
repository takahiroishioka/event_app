import type { Metadata } from "next";
import TaskManager from "@/components/task-manager/TaskManager";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import type { TaskSpaceContext } from "@/lib/taskspace-access";

export const metadata: Metadata = {
  title: "TaskSpace | タスク管理",
  description: "自分のタスクとタグ権限で共有されたタスクを、一覧・タイムライン・バーチカルで管理します。",
  robots: { index: false, follow: false },
};
export default async function Page({ searchParams }: { searchParams: Promise<{ workspace?: string }> }) {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect("/taskspace/login");
  const { data: admin } = await db.rpc("is_global_admin");
  if (!admin) {
    const { data: member, error: membershipError } = await db.rpc("is_taskspace_member");
    if (membershipError || !member) redirect("/taskspace/login");
  }
  const { data, error } = await db.rpc("get_my_taskspace_context");
  // 共有SQL未適用の間も従来の本人用TaskSpaceを維持します。
  if (error && !["PGRST202", "42883"].includes(error.code)) return <main className="p-8">権限を確認できませんでした。時間をおいて再読み込みしてください。</main>;
  const context = (data || { spaces: [{ owner_id: user.id, name: "自分のタスク", own: true, can_edit: true, tags: [] }] }) as TaskSpaceContext;
  const { workspace } = await searchParams;
  const space = context.spaces.find(space => space.owner_id === workspace) || context.spaces.find(space => space.own);
  if (!space) redirect("/taskspace/login");
  return <TaskManager key={space.owner_id} space={space} spaces={context.spaces} isAdmin={Boolean(admin)} />;
}
