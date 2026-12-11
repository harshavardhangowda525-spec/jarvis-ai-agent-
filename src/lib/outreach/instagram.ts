import "server-only";
import { getDb } from "@/lib/db";
import { finish, nextInstagramDm } from "./service";

/**
 * Instagram DMs from YOUR account, no API: Instagram open in JARVIS's browser on your laptop (you sign
 * in once, there). The laptop checks in; it gets the next approved DM when it's time, and reports back.
 */
const PROVIDER = "instagram_web";
interface IgState { loggedIn: boolean; needsLogin: boolean; seen: string | null; wantOpen: boolean }
const read = (m: unknown): IgState => ({ loggedIn: false, needsLogin: false, seen: null, wantOpen: false, ...((m && typeof m === "object" ? m : {}) as Partial<IgState>) });

async function load(userId: string) {
  const row = await getDb().integration.findUnique({ where: { userId_provider: { userId, provider: PROVIDER } }, select: { metadata: true } });
  return read(row?.metadata);
}
async function save(userId: string, s: IgState) {
  await getDb().integration.upsert({ where: { userId_provider: { userId, provider: PROVIDER } }, update: { metadata: s as unknown as object, status: s.loggedIn ? "connected" : "disconnected" }, create: { userId, provider: PROVIDER, metadata: s as unknown as object, status: s.loggedIn ? "connected" : "disconnected" } });
}
const online = (s: IgState) => !!s.seen && Date.now() - Date.parse(s.seen) < 3 * 60_000;

export async function instagramStatus(userId: string) { const s = await load(userId); return { online: online(s), loggedIn: s.loggedIn, needsLogin: s.needsLogin }; }

/** "Connect my Instagram": the laptop opens Instagram in JARVIS's browser so you can sign in once. */
export async function askInstagramOpen(userId: string) { const s = await load(userId); s.wantOpen = true; await save(userId, s); return { online: online(s), loggedIn: s.loggedIn }; }

export async function instagramCheckIn(userId: string, r: { loggedIn: boolean; needsLogin: boolean; result?: { id: string; ok: boolean; error?: string } | null }) {
  if (r.result?.id) await finish(userId, r.result.id, r.result.ok, r.result.error);
  const s = await load(userId);
  s.loggedIn = r.loggedIn; s.needsLogin = r.needsLogin; s.seen = new Date().toISOString();
  const open = s.wantOpen; s.wantOpen = false;
  await save(userId, s);
  const job = r.loggedIn ? await nextInstagramDm(userId) : null;
  return { job, open };
}
