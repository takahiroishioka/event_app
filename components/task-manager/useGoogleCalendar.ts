"use client";
import { useEffect, useState } from "react";
import { addDays, taskWeekStart } from "@/lib/task-manager";
import type { CalendarOverlay } from "@/lib/google-calendar";
export function useGoogleCalendar(enabled: boolean, date: string, week: boolean, onSynced: () => Promise<void>) {
  const [state, setState] = useState<{ events: CalendarOverlay[]; connected: boolean; error: string }>({ events: [], connected: false, error: "" });
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false, running = false;
    const start = week ? taskWeekStart(date) : date, end = addDays(start, week ? 6 : 0);
    const read = async () => { const response = await fetch(`/api/taskspace/google/events?start=${start}&end=${end}`, { cache: "no-store" }); const result = await response.json(); if (!response.ok) throw new Error(result.error || "Google予定を取得できません。"); return result; };
    async function refresh() {
      if (running || document.visibilityState === "hidden") return; running = true;
      try {
        let next = await read();
        if (next.connected) {
          const response = await fetch("/api/taskspace/google/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
          const result = await response.json();
          if (!response.ok && response.status !== 409) throw new Error(result.error || "Googleとの同期を確認してください。");
          if (cancelled) return;
          await onSynced(); next = await read();
        }
        if (!cancelled) setState({ events: next.events, connected: next.connected, error: "" });
      } catch (e) { if (!cancelled) setState({ events: [], connected: false, error: (e as Error).message }); }
      finally { running = false; }
    }
    const timer = setTimeout(() => void refresh(), 0), interval = setInterval(() => void refresh(), 60000);
    const visible = () => { if (document.visibilityState === "visible") void refresh(); }; document.addEventListener("visibilitychange", visible);
    return () => { cancelled = true; clearTimeout(timer); clearInterval(interval); document.removeEventListener("visibilitychange", visible); };
  }, [enabled, date, week, onSynced]);
  return enabled ? state : { events: [], connected: false, error: "" };
}
