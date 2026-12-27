/**
 * The dashboard add-ons (approved design, numbers 1–11): the pure rules — tested without a database.
 */

/** IST clock: date (YYYY-MM-DD) and hm (e.g. 2005 for 8:05 pm). */
export function istNow(now = new Date()) {
  const s = new Date(now.getTime() + 5.5 * 3_600_000).toISOString();
  return { date: s.slice(0, 10), hm: Number(s.slice(11, 13)) * 100 + Number(s.slice(14, 16)) };
}

/** #3 the morning check runs at 08:00 and again at 20:00 (IST): which slot is due now, or null. */
export function checkSlot(last: string | undefined, now = new Date()): string | null {
  const n = istNow(now);
  const slot = n.hm >= 2000 ? `${n.date} pm` : n.hm >= 800 ? `${n.date} am` : null;
  return slot && slot !== last ? slot : null;
}

/** #4 a WhatsApp "missed voice / video call" line. */
export const isMissedCall = (text: string) => /\bmissed (voice |video )?call\b/i.test(text);

/** #4 the message a caller gets when nobody picked up: polite, no promises about prices or times. */
export function callbackText(name?: string | null) {
  const first = String(name ?? "").trim().split(/\s+/)[0];
  const hi = first && !/^\+?\d/.test(first) ? `Hi ${first}` : "Hi";
  return `${hi}, sorry I missed your call. I'm tied up right now. Could you tell me here what it's about? I'll get back to you shortly.`;
}

/** #4 a Sarvam call where the caller hung up before saying anything (nothing to act on → a callback message). */
export function hungUpEarly(transcript: unknown, durationSec: number | null | undefined) {
  const turns = Array.isArray(transcript) ? transcript.filter((t) => (t as { role?: string })?.role === "user" && String((t as { en_text?: string }).en_text ?? "").trim()) : [];
  return turns.length === 0 && (durationSec ?? 0) < 25;
}

/** #10 whole days since a date. */
export const daysSince = (d: Date | string | null | undefined, now = Date.now()) => (d ? Math.floor((now - new Date(d).getTime()) / 86_400_000) : 0);

/** #10 the follow-up nudge for a quiet lead (sent only when you press Nudge). */
export function nudgeText(name?: string | null) {
  const first = String(name ?? "").trim().split(/\s+/)[0];
  return `Hi${first ? ` ${first}` : ""}, just checking in on the proposal I sent. Happy to answer any questions or walk you through it on a quick call. What works for you?`;
}

/** #2 a machine is online when it checked in within the last 12 minutes (it checks in every 5). */
export const machineOnline = (at: string | undefined, now = Date.now()) => !!at && now - Date.parse(at) < 12 * 60_000;

/** #11 keys pasted in chat or older than 90 days should be rotated. */
export const keysDue = (rotatedAt: string | undefined, now = Date.now()) => !rotatedAt || now - Date.parse(rotatedAt) > 90 * 86_400_000;

/** #5 nightly backups at 02:00 (IST), once a day. */
export function backupDue(last: string | undefined, now = new Date()) {
  const n = istNow(now);
  return n.hm >= 200 && (!last || istNow(new Date(last)).date !== n.date);
}

/** #6 the share of brain calls answered for free (laptop bridges, instant answers, free models) — 0–100. */
export function freeShare(rows: { provider: string; calls: number; costUsd: number }[]) {
  const all = rows.reduce((s, r) => s + r.calls, 0);
  if (!all) return 0;
  const free = rows.filter((r) => !(r.costUsd > 0)).reduce((s, r) => s + r.calls, 0);
  return Math.round((free / all) * 100);
}
