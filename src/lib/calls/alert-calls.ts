import "server-only";
import { getDb } from "@/lib/db";
import { validTz } from "@/lib/activity/dates";
import { CallError, callsConfigured, ownerFirstName, ownerPhone, placeCall } from "./sarvam-agent";

/**
 * JARVIS rings you ONLY when something really needs you (you don't want calls for routine updates or your
 * schedule — those stay on the dashboard / orb):
 *  - a client asked about prices or a quote (WhatsApp or the Client Portal) — negotiations are yours;
 *  - an urgent call, or a new client enquiry, that the receptionist answered while you were busy;
 *  - anything marked critical (importance 5: a payment problem, a failed payout, …).
 * Everything since the last alert call goes into ONE call.
 *
 * Guard rails: no calls in quiet hours (default 22–8 your time; things that
 * happen then are told in the first call after), at least 20 minutes between
 * alert calls, at most 6 a day. JARVIS_CALL_ALERTS=off switches it off;
 * JARVIS_CALL_QUIET=23-7 or off changes the quiet hours.
 */

export type AlertItem = { key: string; text: string };

const MIN_GAP_MS = 20 * 60_000;
const MAX_PER_DAY = 6;
const LOOKBACK_MS = 12 * 3600_000;
const FIRST_LOOKBACK_MS = 15 * 60_000;

export const alertsOn = () => !/^(0|off|false|no)$/i.test(String(process.env.JARVIS_CALL_ALERTS ?? "").trim());

/** Is it quiet hours in this timezone? spec "22-8" (default), "off". Pure (tested). */
export function quietNow(tz: string, spec = process.env.JARVIS_CALL_QUIET ?? "22-8", now = new Date()): boolean {
  if (/^(off|none|0|no)$/i.test(spec.trim())) return false;
  const m = /^(\d{1,2})\s*-\s*(\d{1,2})$/.exec(spec.trim());
  const [from, to] = m ? [Number(m[1]) % 24, Number(m[2]) % 24] : [22, 8];
  const h = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: validTz(tz) }).format(now)) % 24;
  return from === to ? false : from < to ? h >= from && h < to : h >= from || h < to;
}

/** What JARVIS says the call is about. Pure (tested). */
export function alertPurpose(items: AlertItem[]): string {
  const t = items.map((i) => i.text.replace(/[.!?\s]+$/, ""));
  if (!t.length) return "";
  if (t.length === 1) return t[0];
  const shown = t.slice(0, 4);
  const more = t.length - shown.length;
  return `${t.length} things: ${shown.join("; ")}${more > 0 ? `; and ${more} more on your dashboard` : ""}`;
}

const clip = (s: string | null | undefined, n: number) => { const x = String(s ?? "").replace(/\s+/g, " ").trim(); return x.length > n ? `${x.slice(0, n - 1)}…` : x; };

/** Everything important since `since`. */
export async function collectAlerts(userId: string, since: Date): Promise<AlertItem[]> {
  const db = getDb();
  const [asks, calls, events] = await Promise.all([
    import("@/lib/replies/service").then((m) => m.pricingAsks(userId, since)).catch(() => []),
    db.agentCall.findMany({ where: { userId, kind: "inbound", createdAt: { gt: since } }, select: { id: true, toName: true, toNumber: true, variables: true }, orderBy: { createdAt: "asc" }, take: 10 }),
    db.activityEvent.findMany({ where: { userId, timestamp: { gt: since }, importance: { gte: 5 }, source: { notIn: ["calls", "chat", "user"] } }, select: { id: true, action: true }, orderBy: { timestamp: "asc" }, take: 10 }),
  ]);
  const items: AlertItem[] = [];
  for (const a of asks) items.push({ key: `price:${a.id}`, text: `${clip(a.who, 40)} asked about pricing on ${a.where.split(" · ")[0]}: "${clip(a.text, 90)}"` });
  for (const c of calls) {
    const v = (c.variables ?? {}) as { fields?: Record<string, string>; priority?: string };
    const f = v.fields ?? {};
    const newClient = /new_enquiry|new enquiry/i.test(f.TYPE ?? "");
    if (v.priority !== "URGENT" && !newClient) continue;
    items.push({ key: `call:${c.id}`, text: `${v.priority === "URGENT" ? "an urgent call" : "a new client enquiry"} from ${clip(c.toName ?? c.toNumber, 40)}${f.NEEDS ? ` about ${clip(f.NEEDS, 70)}` : ""}${f.CALLBACK_TIME ? `, call back ${clip(f.CALLBACK_TIME, 30)}` : ""}` });
  }
  for (const a of events) items.push({ key: `act:${a.id}`, text: clip(a.action, 120) });
  return items;
}

/** The person JARVIS calls: JARVIS_OWNER_EMAIL, else the first account. */
async function ownerId(): Promise<string | null> {
  const db = getDb();
  const email = (process.env.JARVIS_OWNER_EMAIL ?? "").trim().toLowerCase();
  const u = email ? await db.user.findFirst({ where: { email }, select: { id: true } }) : await db.user.findFirst({ orderBy: { createdAt: "asc" }, select: { id: true } });
  return u?.id ?? null;
}

export type AlertTick = { called?: string; waiting?: string; skipped?: string; error?: string };

export async function alertTick(now = new Date()): Promise<AlertTick> {
  if (!alertsOn()) return { skipped: "off" };
  if (!callsConfigured().ok || !ownerPhone()) return { skipped: "calls not set up" };
  const userId = await ownerId();
  if (!userId) return { skipped: "no account" };
  const db = getDb();
  const last = await db.agentCall.findFirst({ where: { userId, kind: "alert" }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
  // a call that failed doesn't count as told — those things go in the next one
  const told = await db.agentCall.findFirst({ where: { userId, kind: "alert", status: { not: "failed" } }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
  const since = told ? new Date(Math.max(told.createdAt.getTime(), now.getTime() - LOOKBACK_MS)) : new Date(now.getTime() - (last ? LOOKBACK_MS : FIRST_LOOKBACK_MS));
  const items = await collectAlerts(userId, since);
  if (!items.length) return {};
  const tz = (await db.profile.findUnique({ where: { userId }, select: { timezone: true } }))?.timezone ?? "Asia/Kolkata";
  if (quietNow(tz, undefined, now)) return { waiting: "quiet hours" };
  if (last && now.getTime() - last.createdAt.getTime() < MIN_GAP_MS) return { waiting: "called recently" };
  const today = await db.agentCall.count({ where: { userId, kind: "alert", createdAt: { gte: new Date(now.getTime() - 24 * 3600_000) } } });
  if (today >= MAX_PER_DAY) return { waiting: "daily limit" };
  const purpose = alertPurpose(items);
  try {
    await placeCall(userId, { kind: "alert", to: ownerPhone()!, purpose, ownerName: await ownerFirstName(userId) });
    return { called: purpose };
  } catch (e) {
    return { error: e instanceof CallError ? e.message : String((e as Error).message) };
  }
}
