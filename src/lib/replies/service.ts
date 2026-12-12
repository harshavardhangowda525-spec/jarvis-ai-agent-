import "server-only";
import { getDb } from "@/lib/db";
import { completeWithFallback } from "@/lib/ai/complete";
import { getLiveBrain } from "@/lib/ai/brain";
import { agentConfigs } from "@/lib/ai/agent";
import { whatsappStatus, queueWhatsAppChat } from "@/lib/whatsapp/web";
import { portalConfigured, portalInbox, portalReply } from "@/lib/portal/service";
import { draftKey, cleanDraft, type Draft, type Desk } from "./rules";

/**
 * JARVIS's reply desk: new WhatsApp messages (read from WhatsApp Web on the laptop) and new client messages /
 * change requests in the Client Portal get a reply DRAFTED straight away. The orb shows each one when you're at
 * the laptop — "Ravi said …, I'll reply …, send?" — and it goes out on your yes. Nothing is sent without it.
 */
const PROVIDER = "reply_desk";

async function load(userId: string): Promise<Desk> {
  const row = await getDb().integration.findUnique({ where: { userId_provider: { userId, provider: PROVIDER } }, select: { metadata: true } });
  const m = (row?.metadata as Partial<Desk> | null) ?? {};
  return { drafts: m.drafts ?? [], seen: m.seen ?? [], portalSince: m.portalSince ?? new Date(Date.now() - 30 * 60_000).toISOString() };
}
async function save(userId: string, d: Desk) {
  const metadata = { drafts: d.drafts.slice(-60), seen: d.seen.slice(-400), portalSince: d.portalSince } as never;
  await getDb().integration.upsert({ where: { userId_provider: { userId, provider: PROVIDER } }, create: { userId, provider: PROVIDER, status: "connected", metadata }, update: { metadata } });
}

const SYSTEM = `You draft a reply for the owner of Infinity Web & Apps (a web & app studio in Bengaluru), written AS the owner, to a message they received.
Rules: short (1–3 sentences), warm and professional, plain text, same language as the message (English / Hinglish / Kannada-English as they wrote).
Never promise prices, discounts, dates or deliverables that aren't in the message; for a change request, acknowledge exactly what they asked, say it's noted and the team will update them on timing.
Never share other clients' information. Never claim to be an AI. If no reply is needed (OTP, bank/delivery alert, promo, spam, a group chat, "ok"/"thanks"/emoji only), answer exactly SKIP.
Output ONLY the reply text (or SKIP).`;

async function draft(userId: string, who: string, where: string, text: string): Promise<string | null> {
  const pick = agentConfigs("jarvis", await getLiveBrain(userId).catch(() => null));
  if (!pick.configs.length) return null;
  const out = await completeWithFallback(pick.configs, SYSTEM, `From: ${who} (${where})\nMessage:\n${text.slice(0, 2000)}`, { maxTokens: 300, timeoutMs: 25_000 }).catch(() => null);
  return cleanDraft(out);
}

/** Pick up new messages and draft replies (at most 3 per call, so it stays quick). */
export async function refreshDesk(userId: string) {
  const d = await load(userId);
  const fresh: { key: string; kind: Draft["kind"]; who: string; where: string; target: string; text: string }[] = [];
  const wa = await whatsappStatus(userId).catch(() => null);
  for (const m of [...(wa?.inbox ?? [])].reverse()) {
    const key = draftKey("whatsapp", m.chat, m.text);
    if (!d.seen.includes(key)) fresh.push({ key, kind: "whatsapp", who: m.chat, where: "WhatsApp", target: m.chat, text: m.text });
  }
  if (portalConfigured()) {
    const since = new Date(d.portalSince);
    const events = await portalInbox(new Date(since.getTime() - 60_000)).catch(() => []);
    for (const e of events) {
      if (e.kind !== "message" && e.kind !== "request") continue;
      const key = draftKey("portal", e.ref, "");
      if (!d.seen.includes(key)) fresh.push({ key, kind: "portal", who: e.client, where: `Client Portal · ${e.project || e.client}${e.kind === "request" ? " · change request" : ""}`, target: e.project || e.client, text: e.text });
    }
    d.portalSince = new Date().toISOString();
  }
  let made = 0;
  for (const f of fresh) {
    if (made >= 3) break;
    d.seen.push(f.key);
    const reply = await draft(userId, f.who, f.where, f.text);
    made++;
    if (!reply) continue;
    d.drafts.push({ id: f.key, kind: f.kind, who: f.who, where: f.where, target: f.target, incoming: f.text.slice(0, 1000), reply, at: new Date().toISOString(), status: "pending" });
  }
  if (fresh.length) await save(userId, d);
  return d.drafts.filter((x) => x.status === "pending");
}

/** Your answer from the orb: send (optionally with your edited text) or skip. */
export async function answerDraft(userId: string, id: string, action: "send" | "skip", text?: string) {
  const d = await load(userId);
  const x = d.drafts.find((y) => y.id === id && y.status === "pending");
  if (!x) return { ok: false, note: "That reply was already handled." };
  if (action === "skip") { x.status = "skipped"; await save(userId, d); return { ok: true, note: "Skipped." }; }
  const reply = (text ?? x.reply).trim();
  if (x.kind === "whatsapp") {
    const r = await queueWhatsAppChat(userId, { chat: x.target, text: reply });
    x.status = "sent"; await save(userId, d);
    return { ok: true, note: r.loggedIn ? `Replying to ${x.who} on WhatsApp now.` : `Queued — it goes to ${x.who} as soon as WhatsApp Web is linked.` };
  }
  const r = await portalReply(x.target, reply);
  x.status = "sent"; await save(userId, d);
  return { ok: true, note: `Replied to ${r.client} in the portal${r.notified ? " (they're notified)" : ""}.` };
}
