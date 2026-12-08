"use client";

/**
 * Small things the phone app remembers on this phone: where JARVIS should work
 * (the Run on switch), the chat it's in, and the cloud PC tasks you started.
 */
export type RunOn = "auto" | "cloud" | "laptop";
export interface SavedCloudTask { id: string; liveUrl: string | null; goal: string; at: number }

const K = { runOn: "jarvis.m.runOn", convo: "jarvis.m.conversation", cloud: "jarvis.m.cloudTasks" };

function get(k: string): string | null { try { return localStorage.getItem(k); } catch { return null; } }
function set(k: string, v: string | null) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* private mode */ } }

export function getRunOn(): RunOn { const v = get(K.runOn); return v === "cloud" || v === "laptop" ? v : "auto"; }
export function setRunOn(v: RunOn) { set(K.runOn, v); }

export function getConversation(): string | null { return get(K.convo); }
export function setConversation(id: string | null) { set(K.convo, id); }

export function cloudTasks(): SavedCloudTask[] {
  try { const a = JSON.parse(get(K.cloud) ?? "[]"); return Array.isArray(a) ? a.slice(0, 12) : []; } catch { return []; }
}
export function rememberCloudTask(t: SavedCloudTask) {
  set(K.cloud, JSON.stringify([t, ...cloudTasks().filter((x) => x.id !== t.id)].slice(0, 12)));
}

export function greeting(d = new Date()): string {
  const h = d.getHours();
  return h < 5 ? "Working late" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}
