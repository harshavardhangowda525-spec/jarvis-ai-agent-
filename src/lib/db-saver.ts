import "server-only";
import type { Prisma } from "@prisma/client";
import type { AgentJob } from "@/lib/db-models";
import { getDb } from "@/lib/db";

/**
 * Keeps JARVIS's regular checks light on the database. Cloudflare D1 counts every row read
 * and written (free plan, per day), and the checks used to download the same unchanged lists all day.
 *
 * - readMeta / writeMeta: a saved state is downloaded again only when its "updatedAt" changed (the check
 *   itself is a few bytes). Other servers' changes are still seen at once — every read asks the database.
 * - jobRows: the same for the task list, row by row.
 * - quietCheck: a laptop check-in that has nothing to say may skip the database for a few seconds; anything
 *   queued on this server wakes it immediately.
 */
type Entry = { v: number; metadata: unknown };
const g = globalThis as unknown as { __metaCache?: Map<string, Entry>; __jobCache?: Map<string, AgentJob>; __quiet?: Map<string, Quiet>; __wakes?: Map<string, number> };
const metas = (g.__metaCache ??= new Map());
const jobs = (g.__jobCache ??= new Map());

/** Two writes can land in the same millisecond, so a row that changed just now is always read again. */
const SETTLED_MS = 2000;
const settled = (v: number) => Math.abs(Date.now() - v) > SETTLED_MS;

/** Saved state of one integration row (null = none yet). The caller gets its own copy and may change it. */
export async function readMeta(userId: string, provider: string): Promise<unknown> {
  const key = `${userId}|${provider}`;
  const where = { userId_provider: { userId, provider } };
  const hit = metas.get(key);
  if (hit && settled(hit.v)) {
    const now = await getDb().integration.findUnique({ where, select: { updatedAt: true } });
    if (now?.updatedAt.getTime() === hit.v) return structuredClone(hit.metadata);
  }
  const row = await getDb().integration.findUnique({ where, select: { metadata: true, updatedAt: true } });
  if (!row) { metas.delete(key); return null; }
  metas.set(key, { v: row.updatedAt.getTime(), metadata: row.metadata });
  return structuredClone(row.metadata);
}

/** Save it, without the database sending the whole row back. */
export async function writeMeta(userId: string, provider: string, metadata: unknown, status = "connected"): Promise<void> {
  const data = JSON.parse(JSON.stringify(metadata)) as Prisma.InputJsonValue;
  const row = await getDb().integration.upsert({
    where: { userId_provider: { userId, provider } },
    update: { metadata: data, status }, create: { userId, provider, metadata: data, status },
    select: { updatedAt: true },
  });
  metas.set(`${userId}|${provider}`, { v: row.updatedAt.getTime(), metadata: data });
}

/** Task rows, downloading only the ones that changed since they were last read here. */
export async function jobRows(q: { where: Prisma.AgentJobWhereInput; orderBy: Prisma.AgentJobOrderByWithRelationInput; take: number }): Promise<AgentJob[]> {
  const heads = await getDb().agentJob.findMany({ ...q, select: { id: true, updatedAt: true } });
  const got = new Map<string, AgentJob>();
  for (const h of heads) {
    const c = jobs.get(h.id);
    if (c && c.updatedAt.getTime() === h.updatedAt.getTime() && settled(h.updatedAt.getTime())) got.set(h.id, c);
  }
  const missing = heads.filter((h) => !got.has(h.id)).map((h) => h.id);
  if (missing.length) {
    const rows = await getDb().agentJob.findMany({ where: { id: { in: missing } } });
    if (jobs.size + rows.length > 500) jobs.clear();
    for (const r of rows) { jobs.set(r.id, r); got.set(r.id, r); }
  }
  return heads.map((h) => got.get(h.id)).filter((j): j is AgentJob => !!j);
}

type Quiet = { at: number; state: string; value: unknown };
const quiets = (g.__quiet ??= new Map());
const wakes = (g.__wakes ??= new Map());
/**
 * How long a check-in with nothing new may skip the database. Things queued elsewhere (your phone) wait at most this long.
 * 30 s: every query is one request to the jarvis-db Worker, and Cloudflare's free plan allows 100,000 a day.
 */
export const QUIET_MS = 30_000;

/** Something was queued or changed on this server: the next check-in looks at the database at once. */
export function wake(key: string) { quiets.delete(key); wakes.set(key, (wakes.get(key) ?? 0) + 1); }

/**
 * Run a check-in, or (nothing new since the last one) answer `idle(last answer)` without the database.
 * `busy` = this check-in carries news, so it always runs. A failed check is never remembered.
 */
export async function quietCheck<T>(key: string, o: { state?: string; busy: boolean; ms?: number; idle: (last: T) => T }, check: () => Promise<T>): Promise<T> {
  const state = o.state ?? "", last = quiets.get(key), at = Date.now();
  if (last && !o.busy && last.state === state && at - last.at < (o.ms ?? QUIET_MS)) return o.idle(last.value as T);
  quiets.delete(key);
  const before = wakes.get(key) ?? 0;
  const value = await check();
  // queued while it ran (or by the check itself) → look again next time
  if ((wakes.get(key) ?? 0) === before) quiets.set(key, { at, state, value });
  return value;
}
