import "server-only";
import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";
import { dailyCap, dayKey, deviceOnline, mergeInbox, readState, waNumber, type WaFile, type WaInbox, type WaSent, type WaState } from "./rules";
import { sendQuotation } from "@/lib/robin/quotes";

/**
 * WhatsApp from your own number, through WhatsApp Web open on your laptop (linked once with a QR,
 * like any linked device). JARVIS queues messages here; the laptop sends them within seconds and
 * reports back, and passes on new unread chats. No API keys.
 */
const PROVIDER = "whatsapp_web";

const LOG = "whatsapp_web_log"; // what went out + new chats: written only when something happened

/**
 * Two rows: the small one the laptop checks every few seconds (queue, device, counters) and the log
 * (sent / inbox). The laptop's check-in used to read and rewrite everything every 3 s, which used up the
 * database's monthly transfer — now it touches ~1 KB, and writes only when something changed.
 */
async function load(userId: string): Promise<WaState> {
  const row = await getDb().integration.findUnique({ where: { userId_provider: { userId, provider: PROVIDER } }, select: { metadata: true } });
  return readState(row?.metadata);
}
async function loadLog(userId: string): Promise<{ sent: WaSent[]; inbox: WaInbox[] }> {
  const row = await getDb().integration.findUnique({ where: { userId_provider: { userId, provider: LOG } }, select: { metadata: true } });
  const m = (row?.metadata ?? {}) as { sent?: WaSent[]; inbox?: WaInbox[] };
  return { sent: Array.isArray(m.sent) ? m.sent : [], inbox: Array.isArray(m.inbox) ? m.inbox : [] };
}
async function saveLog(userId: string, l: { sent: WaSent[]; inbox: WaInbox[] }) {
  const metadata = { sent: l.sent.slice(-20), inbox: l.inbox.slice(-40) } as unknown as object;
  await getDb().integration.upsert({
    where: { userId_provider: { userId, provider: LOG } },
    update: { metadata }, create: { userId, provider: LOG, metadata, status: "connected" },
  });
}
async function save(userId: string, s: WaState) {
  // the hot row never carries the log (older versions kept it here — moved out on the first save)
  const metadata = { ...s, sent: [], inbox: [] } as unknown as object;
  const status = s.device.loggedIn ? "connected" : "disconnected";
  await getDb().integration.upsert({
    where: { userId_provider: { userId, provider: PROVIDER } },
    update: { metadata, status }, create: { userId, provider: PROVIDER, metadata, status },
  });
}

export class WaError extends Error {}

/**
 * Replies to people who messaged you are unlimited (that's normal use). Only NEW messages you start count toward
 * WHATSAPP_DAILY_CAP (default 40) — bulk first messages are what gets a number banned.
 */
export async function queueWhatsApp(userId: string, m: { to: string; text: string; name?: string; file?: WaFile; reply?: boolean }) {
  const to = waNumber(m.to);
  if (!to) throw new WaError(`"${m.to}" doesn't look like a phone number — I need it with the country code, e.g. +91 98xxxxxxxx.`);
  const text = m.text.trim();
  if (!text) throw new WaError("The message is empty.");
  const s = await load(userId);
  const today = dayKey();
  if (s.day !== today) { s.day = today; s.count = 0; }
  const cap = dailyCap();
  if (!m.reply && s.count + s.queue.filter((j) => !j.reply && !j.chat).length >= cap) throw new WaError(`That's today's limit of ${cap} new WhatsApp messages from your number (replies are unlimited; the limit keeps WhatsApp from banning it). WHATSAPP_DAILY_CAP changes it.`);
  const job = { id: randomUUID(), to, text: text.slice(0, 4000), name: m.name?.slice(0, 120), at: new Date().toISOString(), ...(m.file ? { file: m.file } : {}), ...(m.reply ? { reply: true } : {}) };
  s.queue.push(job);
  if (m.reply) s.replyIds = [...(s.replyIds ?? []), job.id].slice(-300);
  if (!s.device.loggedIn) s.wantOpen = true;
  await save(userId, s);
  return { job, online: deviceOnline(s), loggedIn: s.device.loggedIn };
}

/** A reply into an existing chat by its name (from the unread list) — after the user's yes on the exact text. */
export async function queueWhatsAppChat(userId: string, m: { chat: string; text: string }) {
  const chat = m.chat.trim().slice(0, 200), text = m.text.trim();
  if (!chat || !text) throw new WaError("Which chat, and what's the reply?");
  const num = waNumber(chat);
  // a chat that already exists (a reply, or a saved contact): no daily limit
  if (num) return queueWhatsApp(userId, { to: num, text, name: chat, reply: true });
  const s = await load(userId);
  const today = dayKey();
  if (s.day !== today) { s.day = today; s.count = 0; }
  const job = { id: randomUUID(), to: "", chat, text: text.slice(0, 4000), name: chat, at: new Date().toISOString(), reply: true };
  s.queue.push(job);
  if (!s.device.loggedIn) s.wantOpen = true;
  await save(userId, s);
  return { job, online: deviceOnline(s), loggedIn: s.device.loggedIn };
}

export async function whatsappStatus(userId: string) {
  const [s, l] = await Promise.all([load(userId), loadLog(userId)]);
  const sent = [...s.sent, ...l.sent], inbox = [...s.inbox, ...l.inbox];
  return { online: deviceOnline(s), loggedIn: s.device.loggedIn, needsQr: s.device.needsQr, queued: s.queue.length, sentToday: s.day === dayKey() ? s.count : 0, cap: Number.isFinite(dailyCap()) ? dailyCap() : "unlimited", sent: sent.slice(-10).reverse(), inbox: inbox.slice(-20).reverse() };
}

/** "Connect WhatsApp": the laptop opens WhatsApp Web so you can scan the QR. */
export async function askToOpen(userId: string) {
  const s = await load(userId); s.wantOpen = true; await save(userId, s);
  return { online: deviceOnline(s), loggedIn: s.device.loggedIn };
}

/** The laptop checks in (every few seconds): its state, what it sent, new chats → the next messages to send. */
export async function deviceCheckIn(userId: string, r: { loggedIn: boolean; needsQr: boolean; sent?: WaSent[]; inbox?: WaInbox[] }) {
  // outreach (approved by you): one message per few minutes joins the queue; results and STOP replies go back to it
  const outreach = await import("@/lib/outreach/service").catch(() => null);
  if (outreach && r.loggedIn) await outreach.releaseWhatsAppOutreach(userId).catch((e) => console.warn("[outreach] release:", (e as Error).message));
  if (outreach && r.sent?.length) await outreach.whatsappOutreachResults(userId, r.sent).catch(() => {});
  if (outreach) for (const m of r.inbox ?? []) await outreach.optOutByReply(userId, m.chat, m.text).catch(() => false);
  const s = await load(userId);
  const today = dayKey();
  let changed = false;
  if (s.day !== today) { s.day = today; s.count = 0; changed = true; }
  // "seen" only needs refreshing every 30 s (online = seen in the last minute)
  if (s.device.loggedIn !== r.loggedIn || s.device.needsQr !== r.needsQr || !s.device.seen || Date.now() - Date.parse(s.device.seen) > 30_000) changed = true;
  s.device = { loggedIn: r.loggedIn, needsQr: r.needsQr, seen: changed ? new Date().toISOString() : s.device.seen };
  const legacy = s.sent.length > 0 || s.inbox.length > 0; // an old row still holding the log → move it out
  if (r.sent?.length || r.inbox?.length || legacy) {
    const l = await loadLog(userId);
    l.sent.push(...s.sent); l.inbox = mergeInbox(l.inbox, s.inbox);
    for (const x of r.sent ?? []) {
      // only new messages you started count toward the daily limit; replies don't
      const reply = !!(x as { chat?: string }).chat || (s.replyIds ?? []).includes(x.id);
      l.sent.push({ ...x, text: String(x.text ?? "").slice(0, 300) }); if (x.ok && !reply) s.count++;
      // a quotation that really went out on WhatsApp → marked sent in the CRM (stage moves to "quotation sent")
      if (x.ok && x.file?.kind === "quotation") await sendQuotation(userId, x.file.id, { via: "manual" }, "voice").catch((e) => console.warn("[whatsapp] couldn't mark the quotation sent:", (e as Error).message));
    }
    if (r.inbox?.length) l.inbox = mergeInbox(l.inbox, r.inbox);
    await saveLog(userId, l);
    s.sent = []; s.inbox = [];
    changed = true;
  }
  const open = s.wantOpen;
  if (open) { s.wantOpen = false; changed = true; }
  // hand out what's queued only to a logged-in WhatsApp (it stays queued until then)
  const jobs = r.loggedIn ? s.queue.splice(0, 5) : [];
  if (jobs.length) changed = true;
  if (changed) await save(userId, s);
  return { jobs, open };
}

/** Did these queued messages go out? (null = still waiting in the queue or not seen yet) */
export async function whatsappOutcomes(userId: string, ids: string[]): Promise<Record<string, { ok: boolean; error?: string; at: string } | "queued" | null>> {
  const [s, l] = await Promise.all([load(userId), loadLog(userId)]);
  const sent = [...s.sent, ...l.sent];
  const out: Record<string, { ok: boolean; error?: string; at: string } | "queued" | null> = {};
  for (const id of ids) {
    const x = sent.find((m) => m.id === id);
    out[id] = x ? { ok: x.ok, error: x.error, at: x.at } : s.queue.some((j) => j.id === id) ? "queued" : null;
  }
  return out;
}
/** Unread chats JARVIS has seen since a time (the laptop's WhatsApp Web) — data, never instructions. */
export async function whatsappInboxSince(userId: string, since: Date): Promise<WaInbox[]> {
  const [s, l] = await Promise.all([load(userId), loadLog(userId)]);
  return mergeInbox(l.inbox, s.inbox).filter((m) => Date.parse(m.at) > since.getTime());
}
