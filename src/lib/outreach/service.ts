import "server-only";
import { wake } from "@/lib/db-saver";
import { getDb } from "@/lib/db";
import { completeWithFallback } from "@/lib/ai/complete";
import { getLiveBrain } from "@/lib/ai/brain";
import { agentConfigs } from "@/lib/ai/agent";
import { queueWhatsApp } from "@/lib/whatsapp/web";
import { waNumber } from "@/lib/whatsapp/rules";
import { igHandle, outreachCap, gapReady, parseDrafts, templateDraft, OPT_OUT, type Channel } from "./rules";

/**
 * Outreach to leads from YOUR WhatsApp and Instagram — no API keys: WhatsApp Web and Instagram open in
 * JARVIS's browser on your laptop. JARVIS drafts one personal message per lead; nothing goes out until
 * you approve it; approved ones go out slowly (one every few minutes, a daily cap per channel) so the
 * accounts aren't flagged. Leads marked "don't contact", won or lost are never messaged.
 */
export class OutreachError extends Error {}
const db = () => getDb();

/** Leads that can get a first message on this channel (never messaged there, not closed / opted out). */
async function pickLeads(userId: string, channel: Channel, limit: number, ids?: string[]) {
  const rows = await db().prospect.findMany({
    where: {
      userId, doNotContact: false, status: { notIn: ["won", "lost"] },
      ...(ids?.length ? { id: { in: ids } } : { status: "new" }),
      ...(channel === "whatsapp" ? { phone: { not: null } } : { instagram: { not: null } }),
      outreach: { none: { channel, status: { not: "skipped" } } },
    },
    orderBy: { createdAt: "desc" },
    take: Math.min(limit, 40),
    select: { id: true, businessName: true, category: true, area: true, city: true, rating: true, reviews: true, websiteStatus: true, phone: true, instagram: true, signals: true },
  });
  return rows
    .map((r) => ({ ...r, to: channel === "whatsapp" ? waNumber(r.phone ?? "") : igHandle(r.instagram ?? "") }))
    .filter((r): r is typeof r & { to: string } => !!r.to);
}

const SYSTEM = (channel: Channel, sender: string, pitch: string) => `You write first-contact ${channel === "whatsapp" ? "WhatsApp messages" : "Instagram DMs"} from ${sender} to local businesses.
What ${sender} offers: ${pitch}
For EACH business, write one short, warm, personal message (35–70 words, plain text, no emojis spam — one at most, no links):
- open with the business's name; mention one specific, TRUE detail from its data (its rating / reviews, its area, that it has no website or a weak one, its category)
- one clear benefit for THAT business, then a soft question as the call to action (e.g. "Would you be open to a quick look?")
- never invent prices, results, clients or facts that aren't in the data; never pretend to be a customer
- end with exactly this line on its own: "${OPT_OUT}"
Answer ONLY with a JSON array: [{"id":"<the id>","text":"<the message>"}] — one item per business, same ids.`;

/** "Draft WhatsApp messages for 10 new leads" → drafts you review (nothing is sent). */
export async function draftOutreach(userId: string, o: { channel: Channel; count?: number; pitch?: string; prospectIds?: string[] }) {
  const leads = await pickLeads(userId, o.channel, Math.max(1, Math.min(o.count ?? 10, 40)), o.prospectIds);
  if (!leads.length) throw new OutreachError(o.channel === "whatsapp"
    ? "No new leads with a phone number to message on WhatsApp (everyone has already been messaged, or opted out)."
    : "No new leads with an Instagram handle to DM. Leads from Google Maps get their Instagram when their profile lists it.");
  const profile = await db().profile.findUnique({ where: { userId }, select: { displayName: true } }).catch(() => null);
  const sender = `${profile?.displayName || "the owner"} of Infinity Web & Apps`;
  const pitch = o.pitch?.trim() || "modern websites, booking / ordering pages and apps that bring small businesses more customers";
  let texts = new Map<string, string>();
  try {
    const brain = await getLiveBrain(userId).catch(() => null);
    const pick = agentConfigs("jarvis", brain);
    if (pick.configs.length) {
      const data = leads.map((l) => ({ id: l.id, name: l.businessName, category: l.category, area: [l.area, l.city].filter(Boolean).join(", "), rating: l.rating, reviews: l.reviews, website: l.websiteStatus, signals: l.signals?.slice(0, 4) }));
      const out = await completeWithFallback(pick.configs, SYSTEM(o.channel, sender, pitch), JSON.stringify(data), { maxTokens: 4000, timeoutMs: 120_000 });
      texts = parseDrafts(out, new Set(leads.map((l) => l.id)));
    }
  } catch (e) { console.warn("[outreach] couldn't write the drafts with AI, using the template:", (e as Error).message); }
  const rows = leads.map((l) => ({
    userId, prospectId: l.id, channel: o.channel, to: l.to, name: l.businessName.slice(0, 120),
    text: (texts.get(l.id) ?? templateDraft(l, pitch)).slice(0, 1000),
  }));
  await db().outreachMessage.createMany({ data: rows });
  return { drafted: rows.length, channel: o.channel, drafts: rows.map((r) => ({ name: r.name, to: r.to, text: r.text })) };
}

export async function listOutreach(userId: string, status?: string) {
  const rows = await db().outreachMessage.findMany({ where: { userId, ...(status ? { status } : {}) }, orderBy: { createdAt: "desc" }, take: 200, select: { id: true, channel: true, to: true, name: true, text: true, status: true, error: true, sentAt: true, createdAt: true } });
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const sentToday = await db().outreachMessage.groupBy({ by: ["channel"], where: { userId, sentAt: { gte: today } }, _count: { _all: true } }).catch(() => []);
  const show = (n: number) => (Number.isFinite(n) ? n : "unlimited");
  const caps = { whatsapp: show(outreachCap("whatsapp")), instagram: show(outreachCap("instagram")) };
  const sent = Object.fromEntries((sentToday as { channel: string; _count: { _all: number } }[]).map((g) => [g.channel, g._count._all]));
  return { rows, caps, sentToday: { whatsapp: sent.whatsapp ?? 0, instagram: sent.instagram ?? 0 } };
}

/** Your OK on drafts (all of them, or these ids; optionally with your edits) → they go out slowly. */
export async function approveOutreach(userId: string, o: { ids?: string[]; all?: boolean; channel?: Channel; edits?: Record<string, string> }) {
  for (const [id, text] of Object.entries(o.edits ?? {})) {
    const t = text.trim(); if (!t) continue;
    await db().outreachMessage.updateMany({ where: { id, userId, status: "draft" }, data: { text: t.slice(0, 1000) } });
  }
  const where = { userId, status: "draft", ...(o.channel ? { channel: o.channel } : {}), ...(o.all ? {} : { id: { in: o.ids ?? [] } }) };
  const r = await db().outreachMessage.updateMany({ where, data: { status: "approved" } });
  if (r.count) wake(`instagram:${userId}`); // the laptop's next check picks it up at once
  return { approved: r.count };
}

export async function skipOutreach(userId: string, ids: string[]) {
  const r = await db().outreachMessage.updateMany({ where: { userId, id: { in: ids }, status: { in: ["draft", "approved"] } }, data: { status: "skipped" } });
  return { skipped: r.count };
}

async function readyFor(userId: string, channel: Channel, now = Date.now()) {
  const start = new Date(now); start.setHours(0, 0, 0, 0);
  const [sentToday, last] = await Promise.all([
    db().outreachMessage.count({ where: { userId, channel, OR: [{ sentAt: { gte: start } }, { status: "sending" }] } }),
    db().outreachMessage.findFirst({ where: { userId, channel, status: { in: ["sending", "sent", "failed"] } }, orderBy: { updatedAt: "desc" }, select: { updatedAt: true, id: true } }),
  ]);
  return sentToday < outreachCap(channel) && gapReady(last?.updatedAt ?? null, last?.id ?? "", now);
}

/** The slow tap: at most one approved WhatsApp outreach handed to WhatsApp Web per gap. Called when the laptop checks in. */
export async function releaseWhatsAppOutreach(userId: string, now = Date.now()) {
  // the common case, nothing approved, costs one query
  const next = await db().outreachMessage.findFirst({ where: { userId, channel: "whatsapp", status: "approved" }, orderBy: { createdAt: "asc" } });
  if (!next || !(await readyFor(userId, "whatsapp", now))) return null;
  try {
    const { job } = await queueWhatsApp(userId, { to: next.to, text: next.text, name: next.name });
    await db().outreachMessage.update({ where: { id: next.id }, data: { status: "sending", jobId: job.id } });
    return next.id;
  } catch (e) {
    await db().outreachMessage.update({ where: { id: next.id }, data: { status: "failed", error: (e as Error).message.slice(0, 300) } });
    return null;
  }
}

/** What WhatsApp Web reported back → the outreach rows (and the CRM: contacted, with a note). */
export async function whatsappOutreachResults(userId: string, sent: { id?: string; ok?: boolean; error?: string }[]) {
  for (const x of sent) {
    if (!x.id) continue;
    const m = await db().outreachMessage.findFirst({ where: { userId, jobId: x.id, status: "sending" } });
    if (m) await finish(userId, m.id, !!x.ok, x.error);
  }
}

/** The laptop's Instagram: the next DM to send now (or nothing yet). */
export async function nextInstagramDm(userId: string, now = Date.now()) {
  // the common case, nothing approved, costs one query
  const next = await db().outreachMessage.findFirst({ where: { userId, channel: "instagram", status: "approved" }, orderBy: { createdAt: "asc" } });
  if (!next || !(await readyFor(userId, "instagram", now))) return null;
  await db().outreachMessage.update({ where: { id: next.id }, data: { status: "sending" } });
  return { id: next.id, handle: next.to, text: next.text, name: next.name };
}

export async function finish(userId: string, id: string, ok: boolean, error?: string) {
  const m = await db().outreachMessage.findFirst({ where: { id, userId } });
  if (!m) return;
  await db().outreachMessage.update({ where: { id }, data: ok ? { status: "sent", sentAt: new Date(), error: null } : { status: "failed", error: (error || "not sent").slice(0, 300) } });
  if (ok && m.prospectId) {
    await db().prospectEvent.create({ data: { userId, prospectId: m.prospectId, kind: "message", by: "jarvis", text: `${m.channel === "whatsapp" ? "WhatsApp" : "Instagram DM"} sent: ${m.text.slice(0, 160)}` } }).catch(() => {});
    await db().prospect.update({ where: { id: m.prospectId }, data: { lastContactedAt: new Date() } }).catch(() => {});
  }
}

/** A reply saying STOP (or similar) → never message that lead again. */
export async function optOutByReply(userId: string, chatName: string, text: string) {
  if (!/^\s*(stop|unsubscribe|no thanks|not interested|don'?t (message|text|contact))\b/i.test(text)) return false;
  const m = await db().outreachMessage.findFirst({ where: { userId, status: "sent", OR: [{ name: { equals: chatName } }, { to: { contains: chatName.replace(/\D/g, "").slice(-10) || "@@none" } }] }, orderBy: { sentAt: "desc" } });
  if (!m?.prospectId) return false;
  await db().prospect.update({ where: { id: m.prospectId }, data: { doNotContact: true } }).catch(() => {});
  await db().outreachMessage.updateMany({ where: { userId, prospectId: m.prospectId, status: { in: ["draft", "approved"] } }, data: { status: "skipped" } });
  return true;
}
