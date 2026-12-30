import "server-only";
import { quietCheck, readMeta, wake, writeMeta } from "@/lib/db-saver";
import { finish, nextInstagramDm } from "./service";

/**
 * Instagram DMs from YOUR account, no API: Instagram open in JARVIS's browser on your laptop (you sign
 * in once, there). The laptop checks in; it gets the next approved DM when it's time, and reports back.
 */
const PROVIDER = "instagram_web";
interface IgState { loggedIn: boolean; needsLogin: boolean; seen: string | null; wantOpen: boolean }
const read = (m: unknown): IgState => ({ loggedIn: false, needsLogin: false, seen: null, wantOpen: false, ...((m && typeof m === "object" ? m : {}) as Partial<IgState>) });

async function load(userId: string) {
  return read(await readMeta(userId, PROVIDER));
}
async function save(userId: string, s: IgState) {
  await writeMeta(userId, PROVIDER, s, s.loggedIn ? "connected" : "disconnected");
}
const online = (s: IgState) => !!s.seen && Date.now() - Date.parse(s.seen) < 3 * 60_000;

export async function instagramStatus(userId: string) { const s = await load(userId); return { online: online(s), loggedIn: s.loggedIn, needsLogin: s.needsLogin }; }

/** "Connect my Instagram": the laptop opens Instagram in JARVIS's browser so you can sign in once. */
export async function askInstagramOpen(userId: string) { const s = await load(userId); s.wantOpen = true; await save(userId, s); wake(`instagram:${userId}`); return { online: online(s), loggedIn: s.loggedIn }; }

type CheckIn = { loggedIn: boolean; needsLogin: boolean; result?: { id: string; ok: boolean; error?: string } | null };
/** Asked every 20 s; with nothing to report and nothing approved on this server, the database is asked once a minute. */
export const instagramCheckIn = (userId: string, r: CheckIn) =>
  quietCheck(`instagram:${userId}`, { state: `${r.loggedIn}|${r.needsLogin}`, busy: !!r.result?.id, ms: 55_000, idle: () => ({ job: null, open: false }) }, () => checkIn(userId, r));
async function checkIn(userId: string, r: CheckIn) {
  if (r.result?.id) await finish(userId, r.result.id, r.result.ok, r.result.error);
  const s = await load(userId);
  s.loggedIn = r.loggedIn; s.needsLogin = r.needsLogin; s.seen = new Date().toISOString();
  const open = s.wantOpen; s.wantOpen = false;
  await save(userId, s);
  const job = r.loggedIn ? await nextInstagramDm(userId) : null;
  return { job, open };
}
