import type { Metadata } from "next";
import TaskManager from "@/components/task-manager/TaskManager";

export const metadata: Metadata = {
  title: "TaskSpace | タスク管理",
  description: "タスクをデータベースとタイムラインで管理するプライベートワークスペース。",
  robots: { index: false, follow: false },
};
export default function Page() { return <TaskManager />; }
