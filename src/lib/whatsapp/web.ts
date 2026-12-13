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

async function load(userId: string): Promise<WaState> {
  const row = await getDb().integration.findUnique({ where: { userId_provider: { userId, provider: PROVIDER } }, select: { metadata: true } });
  return readState(row?.metadata);
}
async function save(userId: string, s: WaState) {
  const metadata = s as unknown as object;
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
  const s = await load(userId);
  return { online: deviceOnline(s), loggedIn: s.device.loggedIn, needsQr: s.device.needsQr, queued: s.queue.length, sentToday: s.day === dayKey() ? s.count : 0, cap: Number.isFinite(dailyCap()) ? dailyCap() : "unlimited", sent: s.sent.slice(-10).reverse(), inbox: s.inbox.slice(-20).reverse() };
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
  if (s.day !== today) { s.day = today; s.count = 0; }
  s.device = { loggedIn: r.loggedIn, needsQr: r.needsQr, seen: new Date().toISOString() };
  for (const x of r.sent ?? []) {
    // only new messages you started count toward the daily limit; replies don't
    const reply = !!(x as { chat?: string }).chat || (s.replyIds ?? []).includes(x.id);
    s.sent.push(x); if (x.ok && !reply) s.count++;
    // a quotation that really went out on WhatsApp → marked sent in the CRM (stage moves to "quotation sent")
    if (x.ok && x.file?.kind === "quotation") await sendQuotation(userId, x.file.id, { via: "manual" }, "voice").catch((e) => console.warn("[whatsapp] couldn't mark the quotation sent:", (e as Error).message));
  }
  s.sent = s.sent.slice(-50);
  if (r.inbox?.length) s.inbox = mergeInbox(s.inbox, r.inbox);
  const open = s.wantOpen; s.wantOpen = false;
  // hand out what's queued only to a logged-in WhatsApp (it stays queued until then)
  const jobs = r.loggedIn ? s.queue.splice(0, 5) : [];
  await save(userId, s);
  return { jobs, open };
}
