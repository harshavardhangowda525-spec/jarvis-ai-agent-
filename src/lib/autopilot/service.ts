import "server-only";
import type { Prisma } from "@prisma/client";
import { getDb } from "@/lib/db";
import { recordActivity } from "@/lib/activity/record";
import { getAiConfigs } from "@/lib/ai/client";
import { completeWithFallback } from "@/lib/ai/complete";
import { operatorPromptFor } from "@/lib/ai/operator";
import { getGoogleAccessToken } from "@/lib/integrations/google";
import { holdsEmail, pulseHeld } from "@/lib/pulse/guard";
import { env } from "@/lib/env";
import { resolveIgCreds, type IgCreds } from "@/lib/ev/instagram";
import { decide, HOLD_LABEL, isAutomatedSender, normalizeRules, type AutopilotRules, type Hold, type Topic } from "./rules";

/**
 * The business autopilot: JARVIS answers routine emails and Instagram DMs by
 * itself (when you switch it on) and holds everything about money, contracts
 * and bookings as a draft for your OK. Every item is stored (AutopilotItem) so
 * nothing is answered twice and the dashboard / welcome-home report are real.
 */

const db = () => getDb();
const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

/** The user webhooks belong to (one-owner JARVIS): JARVIS_OWNER_EMAIL, else the first account. */
export async function ownerUserId(): Promise<string | null> {
  const email = (process.env.JARVIS_OWNER_EMAIL ?? "").trim().toLowerCase();
  const u = email
    ? await db().user.findFirst({ where: { email }, select: { id: true } })
    : await db().user.findFirst({ orderBy: { createdAt: "asc" }, select: { id: true } });
  return u?.id ?? null;
}

export async function userTimezone(userId: string): Promise<string> {
  const p = await db().profile.findUnique({ where: { userId }, select: { timezone: true } }).catch(() => null);
  const tz = p?.timezone && p.timezone !== "UTC" ? p.timezone : "Asia/Kolkata";
  try { new Intl.DateTimeFormat("en", { timeZone: tz }); return tz; } catch { return "Asia/Kolkata"; }
}

export async function getRules(userId: string): Promise<AutopilotRules> {
  const s = await db().autopilotSettings.findUnique({ where: { userId } });
  return normalizeRules(s?.rules);
}

export async function setRules(userId: string, patch: Partial<AutopilotRules>): Promise<AutopilotRules> {
  const cur = await db().autopilotSettings.findUnique({ where: { userId } });
  const rules = normalizeRules({ ...normalizeRules(cur?.rules), ...patch });
  // switching autopilot on never answers old mail: only what arrives from now on
  const emailSince = rules.enabled && !normalizeRules(cur?.rules).enabled ? new Date() : cur?.emailSince ?? new Date();
  await db().autopilotSettings.upsert({
    where: { userId },
    create: { userId, rules: rules as unknown as Prisma.InputJsonValue, emailSince },
    update: { rules: rules as unknown as Prisma.InputJsonValue, emailSince },
  });
  void recordActivity(userId, { category: "decision", agent: "JARVIS", source: "autopilot", action: `Autopilot rules changed: ${Object.entries(patch).map(([k, v]) => `${k} ${v ? "on" : "off"}`).join(", ")}`, importance: 3 });
  return rules;
}

// ---------------------------------------------------------------- replies

/** What JARVIS knows about the business to answer with: your services & prices + your operator manual. */
async function businessFacts(userId: string): Promise<string> {
  const [services, manual] = await Promise.all([
    db().robinService.findMany({ where: { userId, active: true }, orderBy: { position: "asc" }, take: 30 }).catch(() => []),
    operatorPromptFor(userId, "JARVIS", { compact: true }).catch(() => ""),
  ]);
  const svc = services.map((s) => `- ${s.name}${s.price != null ? `: ₹${s.price.toLocaleString("en-IN")}${s.unit ? ` ${s.unit}` : ""}` : " (price not set)"}${s.description ? ` — ${s.description}` : ""}`).join("\n");
  const portfolio = (process.env.BUSINESS_PORTFOLIO_URL ?? "").trim();
  return [svc && `Services and prices (the ONLY prices you may quote):\n${svc}`, portfolio && `Portfolio link: ${portfolio}`, manual && `About the owner and business:\n${clip(manual, 3000)}`].filter(Boolean).join("\n\n") || "No price list is set up yet.";
}

export async function writeReply(userId: string, i: { channel: "email" | "instagram"; from: string; subject?: string | null; text: string; topic: Topic; hold: Hold }): Promise<string> {
  const facts = await businessFacts(userId);
  const system =
    `You reply on behalf of a small web & app design business, as the owner's assistant. Write ONLY the reply text — no subject line, no notes.\n` +
    `Rules: be warm, short and specific (${i.channel === "instagram" ? "1-3 sentences, DM style, at most one emoji" : "3-6 sentences, plain email, sign off with the business name if known"}). ` +
    `Never invent prices, dates, discounts or promises: quote a price only if it is in the price list; otherwise say you'll share an exact quote shortly. ` +
    `Never agree to payments, refunds, contracts or a meeting time — ${i.hold ? `this message is about ${i.hold}, so write a draft the owner will check before sending` : "offer to set up a quick call instead"}. ` +
    `If they seem interested, ask one useful question (what the business is, what they need).\n\n${facts}`;
  const user = `${i.channel === "email" ? "Email" : "Instagram DM"} from ${i.from}${i.subject ? `\nSubject: ${i.subject}` : ""}\n\n${clip(i.text, 4000)}`;
  const configs = getAiConfigs();
  if (!configs.length) throw new Error("No AI brain is configured to write replies.");
  const out = (await completeWithFallback(configs, system, user, { maxTokens: 500, timeoutMs: 45_000 })).trim();
  if (!out) throw new Error("The reply came back empty.");
  return out.replace(/^(?:subject:.*\n+)/i, "").slice(0, 4000);
}

// ---------------------------------------------------------------- email

const header = (h: { name?: string; value?: string }[] | undefined, n: string) => h?.find((x) => x.name?.toLowerCase() === n)?.value ?? "";
function bodyText(p: any): string {
  if (!p) return "";
  if (p.mimeType === "text/plain" && p.body?.data) return Buffer.from(p.body.data, "base64url").toString("utf-8");
  for (const part of p.parts ?? []) { const t = bodyText(part); if (t) return t; }
  return p.body?.data ? Buffer.from(p.body.data, "base64url").toString("utf-8").replace(/<[^>]+>/g, " ") : "";
}
/** Drop the quoted history ("On Mon, … wrote:") so JARVIS answers the new text only. */
const newestPart = (t: string) => t.split(/\r?\n(?:On .{5,120}wrote:|-{2,} ?Original Message|From: .+\r?\nSent: )/)[0].replace(/\n{3,}/g, "\n\n").trim();
const emailAddress = (from: string) => (from.match(/<([^>]+)>/)?.[1] ?? from).trim();

export async function sendEmailReply(userId: string, i: { to: string; subject: string; body: string; threadId?: string | null; messageIdHeader?: string | null }) {
  const token = await getGoogleAccessToken(userId);
  const subject = /^re:/i.test(i.subject) ? i.subject : `Re: ${i.subject || "your message"}`;
  const mime =
    `To: ${i.to}\r\nSubject: ${subject}\r\n` +
    (i.messageIdHeader ? `In-Reply-To: ${i.messageIdHeader}\r\nReferences: ${i.messageIdHeader}\r\n` : "") +
    `Content-Type: text/plain; charset=UTF-8\r\n\r\n${i.body}`;
  const res = await fetch(`${GMAIL}/messages/send`, {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ raw: Buffer.from(mime).toString("base64url"), ...(i.threadId ? { threadId: i.threadId } : {}) }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(res.status === 403 ? "Gmail refused to send (reconnect Google in Settings so JARVIS may send mail)." : `Gmail couldn't send the reply (${res.status}).`);
}

/** Check the inbox once: answer routine mail (autopilot on) and draft the rest. */
export async function emailTick(userId: string): Promise<{ checked: number; autoSent: number; drafted: number; skipped?: string }> {
  const settings = await db().autopilotSettings.findUnique({ where: { userId } });
  if (!settings) return { checked: 0, autoSent: 0, drafted: 0, skipped: "autopilot not set up" };
  const rules = normalizeRules(settings.rules);
  let token: string;
  try { token = await getGoogleAccessToken(userId); } catch { return { checked: 0, autoSent: 0, drafted: 0, skipped: "gmail" }; }
  const since = settings.emailSince ?? new Date();
  const q = `in:inbox is:unread -category:promotions -category:social -category:updates -category:forums after:${Math.floor(since.getTime() / 1000)}`;
  const list = await fetch(`${GMAIL}/messages?maxResults=15&q=${encodeURIComponent(q)}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) });
  if (!list.ok) return { checked: 0, autoSent: 0, drafted: 0, skipped: `gmail ${list.status}` };
  const ids: string[] = (((await list.json()) as { messages?: { id: string }[] }).messages ?? []).map((m) => m.id);
  const seen = new Set((await db().autopilotItem.findMany({ where: { userId, channel: "email", sourceId: { in: ids } }, select: { sourceId: true } })).map((r) => r.sourceId));
  let autoSent = 0, drafted = 0;
  const me = (await db().user.findUnique({ where: { id: userId }, select: { email: true } }))?.email?.toLowerCase() ?? "";
  const newIds = ids.filter((x) => !seen.has(x)).reverse();
  const held = newIds.length ? await pulseHeld(userId) : [];
  for (const id of newIds) {
    const r = await fetch(`${GMAIL}/messages/${id}?format=full`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) });
    if (!r.ok) continue;
    const m: any = await r.json();
    const hs = m.payload?.headers as { name: string; value: string }[];
    const from = header(hs, "from"), subject = header(hs, "subject");
    const lower: Record<string, string> = Object.fromEntries((hs ?? []).map((h) => [h.name.toLowerCase(), h.value]));
    const text = newestPart(bodyText(m.payload) || m.snippet || "");
    const base = { userId, channel: "email", sourceId: id, threadRef: m.threadId as string, counterpart: from || "unknown sender", subject, incoming: clip(text, 8000), meta: { messageId: lower["message-id"] ?? null, to: emailAddress(from) } as Prisma.InputJsonValue };
    if (isAutomatedSender(from, subject, lower) || emailAddress(from).toLowerCase() === me) {
      await db().autopilotItem.create({ data: { ...base, status: "ignored", reason: "automated or your own mail" } }).catch(() => {});
      continue;
    }
    if (holdsEmail(held, emailAddress(from))) { // a Pulse client: answered by the Pulse rules only
      await db().autopilotItem.create({ data: { ...base, status: "ignored", reason: "Pulse follow-up — handled there" } }).catch(() => {});
      continue;
    }
    const d = decide(`${subject}\n${text}`, "email", rules);
    let reply: string | null = null, error: string | null = null;
    try { reply = await writeReply(userId, { channel: "email", from, subject, text, topic: d.topic, hold: d.hold }); } catch (e) { error = (e as Error).message; }
    if (d.action === "auto" && reply) {
      try {
        await sendEmailReply(userId, { to: emailAddress(from), subject, body: reply, threadId: m.threadId, messageIdHeader: lower["message-id"] });
        await db().autopilotItem.create({ data: { ...base, status: "auto_sent", reply, reason: d.topic, decidedAt: new Date() } });
        autoSent++;
        void recordActivity(userId, { category: "communication", agent: "JARVIS", source: "autopilot", status: "success", action: `Replied to ${clip(from, 60)} by email`, result: clip(subject || text, 140) });
        continue;
      } catch (e) { error = (e as Error).message; }
    }
    await db().autopilotItem.create({ data: { ...base, status: "pending", reply, error, reason: d.hold ? HOLD_LABEL[d.hold] : rules.enabled ? "Email replies are switched off" : "Autopilot is off — waiting for you" } });
    drafted++;
  }
  return { checked: ids.length, autoSent, drafted };
}

// ---------------------------------------------------------------- Instagram DMs

function igHost(c: IgCreds) { return c.accessToken.startsWith("IG") ? `https://graph.instagram.com/${env.instagramGraphVersion}` : `https://graph.facebook.com/${env.instagramGraphVersion}`; }

export async function sendIgMessage(userId: string, recipientId: string, text: string) {
  const c = await resolveIgCreds(userId);
  if (!c) throw new Error("Instagram isn't connected (add INSTAGRAM_ACCESS_TOKEN with messaging permission).");
  const res = await fetch(`${igHost(c)}/me/messages`, {
    method: "POST", headers: { Authorization: `Bearer ${c.accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ recipient: { id: recipientId }, message: { text: clip(text, 990) } }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const j = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(`Instagram didn't send the DM: ${j.error?.message ?? res.status} (the token needs the instagram_manage_messages / instagram_business_manage_messages permission).`);
  }
}

async function igUsername(userId: string, igsid: string): Promise<string> {
  try {
    const c = await resolveIgCreds(userId);
    if (!c) return igsid;
    const r = await fetch(`${igHost(c)}/${igsid}?fields=username,name`, { headers: { Authorization: `Bearer ${c.accessToken}` }, signal: AbortSignal.timeout(8000) });
    const j = (await r.json().catch(() => ({}))) as { username?: string; name?: string };
    return j.username ? `@${j.username}` : j.name || igsid;
  } catch { return igsid; }
}

interface IgWebhook { object?: string; entry?: { id?: string; messaging?: { sender?: { id?: string }; recipient?: { id?: string }; timestamp?: number; message?: { mid?: string; text?: string; is_echo?: boolean; is_deleted?: boolean } }[] }[] }

/** One Instagram messaging webhook: answer or draft each new DM. */
export async function handleIgWebhook(userId: string, body: IgWebhook) {
  const rules = await getRules(userId);
  let handled = 0;
  for (const e of body.entry ?? []) for (const m of e.messaging ?? []) {
    const mid = m.message?.mid, text = m.message?.text?.trim(), sender = m.sender?.id;
    if (!mid || !text || !sender || m.message?.is_echo || m.message?.is_deleted || sender === e.id) continue;
    if (await db().autopilotItem.findUnique({ where: { userId_channel_sourceId: { userId, channel: "instagram", sourceId: mid } } })) continue;
    const who = await igUsername(userId, sender);
    const d = decide(text, "instagram", rules);
    let reply: string | null = null, error: string | null = null;
    try { reply = await writeReply(userId, { channel: "instagram", from: who, text, topic: d.topic, hold: d.hold }); } catch (er) { error = (er as Error).message; }
    const base = { userId, channel: "instagram", sourceId: mid, threadRef: sender, counterpart: who, incoming: clip(text, 4000), meta: { lead: d.topic === "lead" || d.topic === "price" } as Prisma.InputJsonValue };
    if (d.action === "auto" && reply) {
      try {
        await sendIgMessage(userId, sender, reply);
        await db().autopilotItem.create({ data: { ...base, status: "auto_sent", reply, reason: d.topic, decidedAt: new Date() } });
        void recordActivity(userId, { category: "communication", agent: "JARVIS", source: "autopilot", status: "success", action: `Replied to ${who} on Instagram`, result: clip(text, 140) });
        handled++; continue;
      } catch (er) { error = (er as Error).message; }
    }
    await db().autopilotItem.create({ data: { ...base, status: "pending", reply, error, reason: d.hold ? HOLD_LABEL[d.hold] : rules.enabled ? "Instagram replies are switched off" : "Autopilot is off — waiting for you" } }).catch(() => {});
    handled++;
  }
  return { handled };
}

// ---------------------------------------------------------------- payouts

/** A payout always waits for the user's OK (an approval card — JARVIS never pays by itself). */
export async function requestPayout(userId: string, i: { vendor: string; amount: number; reason: string; fundAccountId?: string | null }) {
  const sourceId = `payout_${Date.now().toString(36)}`;
  const item = await db().autopilotItem.create({ data: {
    userId, channel: "payout", status: "pending", sourceId, counterpart: i.vendor, incoming: i.reason, amount: i.amount,
    reason: "Paying anyone always needs your OK", meta: { fundAccountId: i.fundAccountId ?? null } as Prisma.InputJsonValue,
  } });
  void recordActivity(userId, { category: "business", agent: "JARVIS", source: "autopilot", importance: 4, action: `Payout to ${i.vendor} (₹${i.amount.toLocaleString("en-IN")}) is waiting for your OK`, result: i.reason });
  return { id: item.id };
}

// ---------------------------------------------------------------- your decision

export async function decideItem(userId: string, id: string, decision: "approve" | "reject" | "revise", note?: string | null) {
  const it = await db().autopilotItem.findFirst({ where: { id, userId } });
  if (!it) throw new Error("That item no longer exists.");
  if (it.status !== "pending" && it.status !== "failed") throw new Error(`That's already ${it.status.replace("_", " ")}.`);
  if (decision === "reject") {
    await db().autopilotItem.update({ where: { id }, data: { status: "rejected", decidedAt: new Date() } });
    return "Rejected — nothing was sent.";
  }
  if (decision === "revise") {
    if (!note || note.trim().length < 2) throw new Error("Write the new reply.");
    await db().autopilotItem.update({ where: { id }, data: { reply: note.trim().slice(0, 4000) } });
    return "Reply updated — still waiting for your OK.";
  }
  const reply = (note?.trim() || it.reply || "").trim();
  try {
    if (it.channel === "email") {
      if (!reply) throw new Error("There's no reply to send yet — write one first.");
      const meta = (it.meta ?? {}) as { to?: string; messageId?: string | null };
      await sendEmailReply(userId, { to: meta.to ?? emailAddress(it.counterpart), subject: it.subject ?? "", body: reply, threadId: it.threadRef, messageIdHeader: meta.messageId });
    } else if (it.channel === "instagram") {
      if (!reply) throw new Error("There's no reply to send yet — write one first.");
      await sendIgMessage(userId, it.threadRef!, reply);
    } else if (it.channel === "payout") {
      const meta = (it.meta ?? {}) as { fundAccountId?: string | null };
      if (!meta.fundAccountId) throw new Error("This vendor has no RazorpayX fund account yet — add them in RazorpayX → Contacts, then ask JARVIS again with their fund account id.");
      const { createPayout } = await import("@/lib/razorpay/client");
      const p = await createPayout({ fundAccountId: meta.fundAccountId, amount: it.amount ?? 0, reference: it.id, narration: `JARVIS ${it.counterpart}` });
      await db().autopilotItem.update({ where: { id }, data: { status: "sent", decidedAt: new Date(), meta: { ...meta, payoutId: p.id, payoutStatus: p.status } } });
      void recordActivity(userId, { category: "business", agent: "JARVIS", source: "autopilot", importance: 4, status: "success", action: `Paid ₹${(it.amount ?? 0).toLocaleString("en-IN")} to ${it.counterpart} (you approved)`, result: `RazorpayX ${p.id} · ${p.status}` });
      return `Payout sent (${p.status}).`;
    }
    await db().autopilotItem.update({ where: { id }, data: { status: "sent", reply, decidedAt: new Date(), error: null } });
    void recordActivity(userId, { category: "communication", agent: "JARVIS", source: "autopilot", status: "success", action: `Sent your approved reply to ${clip(it.counterpart, 60)}`, result: clip(reply, 140) });
    return "Sent.";
  } catch (e) {
    await db().autopilotItem.update({ where: { id }, data: { status: "failed", error: (e as Error).message } });
    throw e;
  }
}
