import "server-only";

/**
 * JARVIS's own computer in the cloud: a Hyperbrowser browser that an AI
 * browser agent drives for a task ("go to …, find …, fill …"). Works while the
 * laptop is off. HYPERBROWSER_API_KEY stays on the server; the phone only gets
 * the task's status and its live-view link.
 *
 * API: POST /api/task/browser-use {task} → {jobId, liveUrl}
 *      GET  /api/task/browser-use/{id}   → {status, data, error, liveUrl}
 *      PUT  /api/task/browser-use/{id}/stop
 */
const BASE = "https://api.hyperbrowser.ai/api";

export class CloudBrowserError extends Error {
  constructor(message: string, public status = 502) { super(message); }
}

export type CloudStatus = "pending" | "running" | "completed" | "failed" | "stopped";

export interface CloudTask {
  id: string;
  status: CloudStatus;
  liveUrl: string | null;
  result: string | null;
  error: string | null;
  steps: number;
}

function key(): string {
  return (process.env.HYPERBROWSER_API_KEY ?? "").trim();
}

export function cloudBrowserAvailable(): boolean {
  const k = key();
  return !!k && !/^(your|x+|changeme|paste)/i.test(k);
}

async function call(path: string, init: RequestInit, fetchImpl: typeof fetch): Promise<any> {
  if (!cloudBrowserAvailable()) throw new CloudBrowserError("The cloud PC isn't set up: add HYPERBROWSER_API_KEY (npm run set-key -- HYPERBROWSER_API_KEY …) and restart JARVIS.", 503);
  let res: Response;
  try {
    res = await fetchImpl(`${BASE}${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", "x-api-key": key(), ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new CloudBrowserError("The cloud PC (Hyperbrowser) is unreachable right now.", 504);
  }
  if (res.status === 401 || res.status === 403) throw new CloudBrowserError("Hyperbrowser rejected HYPERBROWSER_API_KEY.", 401);
  if (res.status === 402 || res.status === 429) throw new CloudBrowserError("The cloud PC's free credits are used up for now.", 429);
  if (res.status === 404) throw new CloudBrowserError("That cloud task doesn't exist.", 404);
  const j = await res.json().catch(() => null);
  if (!res.ok) throw new CloudBrowserError(`The cloud PC returned an error (${res.status})${j?.message ? `: ${String(j.message).slice(0, 160)}` : ""}.`, 502);
  return j;
}

const STATUSES: CloudStatus[] = ["pending", "running", "completed", "failed", "stopped"];

export function toCloudTask(j: any, fallbackId = ""): CloudTask {
  const data = j?.data ?? {};
  const raw = String(j?.status ?? data?.status ?? "pending").toLowerCase();
  const result = data?.finalResult ?? data?.final_result ?? j?.finalResult ?? null;
  return {
    id: String(j?.jobId ?? j?.id ?? fallbackId),
    status: (STATUSES as string[]).includes(raw) ? (raw as CloudStatus) : "running",
    liveUrl: j?.liveUrl ?? data?.liveUrl ?? null,
    result: result == null ? null : String(result).slice(0, 4000),
    error: j?.error ? String(j.error).slice(0, 500) : null,
    steps: Array.isArray(data?.steps) ? data.steps.length : 0,
  };
}

/** Start a task on the cloud browser. Returns at once; the agent keeps working in the cloud. */
export async function startCloudTask(task: string, fetchImpl: typeof fetch = fetch): Promise<CloudTask> {
  const body: Record<string, unknown> = { task, maxSteps: Number(process.env.HYPERBROWSER_MAX_STEPS) || 25 };
  const j = await call("/task/browser-use", { method: "POST", body: JSON.stringify(body) }, fetchImpl);
  const t = toCloudTask(j);
  if (!t.id) throw new CloudBrowserError("The cloud PC didn't start the task.", 502);
  return t;
}

export async function getCloudTask(id: string, fetchImpl: typeof fetch = fetch): Promise<CloudTask> {
  return toCloudTask(await call(`/task/browser-use/${encodeURIComponent(id)}`, { method: "GET" }, fetchImpl), id);
}

export async function stopCloudTask(id: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  await call(`/task/browser-use/${encodeURIComponent(id)}/stop`, { method: "PUT" }, fetchImpl);
}
