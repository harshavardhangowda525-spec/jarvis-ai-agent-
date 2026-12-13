import "server-only";
import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";

/** The TV: JARVIS queues commands here; the laptop (same Wi-Fi as the TV) runs them over adb and reports back. */
const PROVIDER = "tv";
export type TvJob = { id: string; args: string[][]; label: string; at: string };
export type TvResult = { id: string; ok: boolean; error?: string; at: string };
type State = { address: string | null; queue: TvJob[]; results: TvResult[]; device: { seen: string | null; connected: boolean; error: string | null } };

async function load(userId: string): Promise<State> {
  const row = await getDb().integration.findUnique({ where: { userId_provider: { userId, provider: PROVIDER } }, select: { metadata: true } });
  const m = (row?.metadata as Partial<State> | null) ?? {};
  return { address: m.address ?? null, queue: m.queue ?? [], results: m.results ?? [], device: m.device ?? { seen: null, connected: false, error: null } };
}
async function save(userId: string, s: State) {
  const metadata = JSON.parse(JSON.stringify({ ...s, results: s.results.slice(-20), queue: s.queue.slice(-20) }));
  await getDb().integration.upsert({ where: { userId_provider: { userId, provider: PROVIDER } }, create: { userId, provider: PROVIDER, status: "connected", metadata }, update: { metadata } });
}
export const laptopSeen = (s: { device: { seen: string | null } }) => !!s.device.seen && Date.now() - Date.parse(s.device.seen) < 30_000;

export async function tvStatus(userId: string) {
  const s = await load(userId);
  return { address: s.address, laptopOnline: laptopSeen(s), connected: s.device.connected, error: s.device.error, queued: s.queue.length };
}
export async function setTvAddress(userId: string, address: string) {
  const s = await load(userId);
  s.address = address; s.device.connected = false; s.device.error = null;
  await save(userId, s);
}
export async function queueTv(userId: string, args: string[][], label: string) {
  const s = await load(userId);
  const job = { id: randomUUID(), args, label, at: new Date().toISOString() };
  s.queue.push(job);
  await save(userId, s);
  return { job, status: { address: s.address, laptopOnline: laptopSeen(s), connected: s.device.connected, error: s.device.error } };
}
/** The laptop checks in (every ~2 s): its adb state + finished jobs → the TV's address and the next jobs. */
export async function tvCheckIn(userId: string, r: { connected: boolean; error?: string | null; results?: TvResult[] }) {
  const s = await load(userId);
  s.device = { seen: new Date().toISOString(), connected: r.connected, error: r.error ?? null };
  if (r.results?.length) s.results.push(...r.results);
  const jobs = s.queue.splice(0);
  await save(userId, s);
  return { address: s.address, jobs };
}
