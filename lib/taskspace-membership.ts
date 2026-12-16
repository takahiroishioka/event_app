import "server-only";
import { createClient } from "@/lib/supabase/server";

export async function registerTaskSpaceMember(db: Awaited<ReturnType<typeof createClient>>) {
  const { data: admin } = await db.rpc("is_global_admin");
  if (admin) return null;
  const key = process.env.TASKSPACE_REGISTRATION_KEY;
  if (!key) return "TaskSpaceの利用開始設定が完了していません。管理者に連絡してください。";
  const { error } = await db.rpc("register_taskspace_member", { p_registration_key: key });
  return error ? "TaskSpaceの利用者登録ができませんでした。管理者に連絡してください。" : null;
}
