import type { Metadata } from "next";
import TaskManager from "@/components/task-manager/TaskManager";

export const metadata: Metadata = {
  title: "Task Manager | DB & Timeline",
  description: "タスクをデータベースとタイムラインで管理するプライベートワークスペース。",
  robots: { index: false, follow: false },
};
export default function Page() { return <TaskManager />; }
