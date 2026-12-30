import "server-only";
import { randomUUID } from "node:crypto";
import { quietCheck, readMeta, wake, writeMeta } from "@/lib/db-saver";

/** The TV: JARVIS queues commands here; the laptop (same Wi-Fi as the TV) runs them over adb and reports back. */
const PROVIDER = "tv";
export type TvJob = { id: string; args: string[][]; label: string; at: string };
export type TvResult = { id: string; ok: boolean; error?: string; at: string };
type State = { address: string | null; queue: TvJob[]; results: TvResult[]; device: { seen: string | null; connected: boolean; error: string | null } };

async function load(userId: string): Promise<State> {
  const m = ((await readMeta(userId, PROVIDER)) as Partial<State> | null) ?? {};
  return { address: m.address ?? null, queue: m.queue ?? [], results: m.results ?? [], device: m.device ?? { seen: null, connected: false, error: null } };
}
async function save(userId: string, s: State) {
  await writeMeta(userId, PROVIDER, { ...s, results: s.results.slice(-20), queue: s.queue.slice(-20) });
}
export const laptopSeen = (s: { device: { seen: string | null } }) => !!s.device.seen && Date.now() - Date.parse(s.device.seen) < 150_000;

export async function tvStatus(userId: string) {
  const s = await load(userId);
  return { address: s.address, laptopOnline: laptopSeen(s), connected: s.device.connected, error: s.device.error, queued: s.queue.length };
}
export async function setTvAddress(userId: string, address: string) {
  const s = await load(userId);
  s.address = address; s.device.connected = false; s.device.error = null;
  await save(userId, s);
  wake(quietKey(userId));
}
export async function queueTv(userId: string, args: string[][], label: string) {
  const s = await load(userId);
  const job = { id: randomUUID(), args, label, at: new Date().toISOString() };
  s.queue.push(job);
  await save(userId, s);
  wake(quietKey(userId)); // the laptop's next check-in runs it at once
  return { job, status: { address: s.address, laptopOnline: laptopSeen(s), connected: s.device.connected, error: s.device.error } };
}
type TvIn = { connected: boolean; error?: string | null; results?: TvResult[] };
const quietKey = (userId: string) => `tv:${userId}`;
/** The laptop checks in (every ~2 s): its adb state + finished jobs → the TV's address and the next jobs. Nothing new: the database is asked every 10 s while the TV is on, once a minute when it isn't. */
export const tvCheckIn = (userId: string, r: TvIn) =>
  quietCheck(quietKey(userId), { state: `${r.connected}|${r.error ?? ""}`, busy: !!r.results?.length, ms: r.connected ? 10_000 : 60_000, idle: (last) => ({ address: last.address, jobs: [] }) }, () => checkIn(userId, r));
async function checkIn(userId: string, r: TvIn): Promise<{ address: string | null; jobs: TvJob[] }> {
  const s = await load(userId);
  const same = s.device.connected === r.connected && s.device.error === (r.error ?? null) && !!s.device.seen && Date.now() - Date.parse(s.device.seen) < 50_000;
  if (same && !r.results?.length && !s.queue.length) return { address: s.address, jobs: [] };
  s.device = { seen: new Date().toISOString(), connected: r.connected, error: r.error ?? null };
  if (r.results?.length) s.results.push(...r.results);
  const jobs = s.queue.splice(0);
  await save(userId, s);
  return { address: s.address, jobs };
}
