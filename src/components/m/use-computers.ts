"use client";

import { useEffect, useState } from "react";
import { cloudTasks, type SavedCloudTask } from "./store";

export interface CloudStatus { id: string; status: "pending" | "running" | "completed" | "failed" | "stopped"; liveUrl: string | null; result: string | null; error: string | null; steps: number }

/** Is the cloud PC set up / the laptop online — refreshed every 20 s. */
export function useComputers() {
  const [s, setS] = useState<{ cloud: boolean; laptop: boolean } | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => fetch("/api/cloud").then((r) => r.json()).then((j) => { if (alive && j?.ok) setS(j.data); }).catch(() => {});
    load();
    const t = setInterval(load, 20_000);
    return () => { alive = false; clearInterval(t); };
  }, []);
  return s;
}

/** Poll one cloud PC task until it finishes. */
export function useCloudTask(id: string | null, everyMs = 3000) {
  const [task, setTask] = useState<CloudStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!id) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        const r = await fetch(`/api/cloud/tasks/${encodeURIComponent(id)}`);
        const j = await r.json();
        if (!alive) return;
        if (j?.ok) { setTask(j.data); setError(null); if (j.data.status === "running" || j.data.status === "pending") timer = setTimeout(load, everyMs); }
        else { setError(j?.error ?? "Couldn't reach the cloud PC."); timer = setTimeout(load, everyMs * 3); }
      } catch { if (alive) { setError("Couldn't reach JARVIS."); timer = setTimeout(load, everyMs * 3); } }
    };
    void load();
    return () => { alive = false; if (timer) clearTimeout(timer); };
  }, [id, everyMs]);
  return { task, error };
}

/** The newest cloud task started from this phone (for the home screen). */
export function useLatestCloudTask(): SavedCloudTask | null {
  const [t, setT] = useState<SavedCloudTask | null>(null);
  useEffect(() => { setT(cloudTasks()[0] ?? null); }, []);
  return t;
}
