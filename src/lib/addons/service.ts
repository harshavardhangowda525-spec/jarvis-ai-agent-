import "server-only";
import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { gzipSync } from "node:zlib";
import { getDb } from "@/lib/db";
import { readMeta, writeMeta } from "@/lib/db-saver";
import { CLAUDE_BRIDGE_PROVIDER } from "@/lib/ai/brain";
import { monthlyBudgetInr, INR_PER_USD } from "@/lib/ai/paid-budget";
import { whatsappInboxSince, queueWhatsApp, queueWhatsAppChat, whatsappStatus } from "@/lib/whatsapp/web";
import { indianMobile } from "@/lib/ops/rules";
import type { Card, Check } from "@/lib/ops/rules";
import {
  backupDue, callbackText, checkSlot, daysSince, freeShare, hungUpEarly, isMissedCall, istNow, keysDue, machineOnline, nudgeText,
} from "./rules";

/**
 * The dashboard add-ons (approved design, 1–11). State lives in one small integration row ("addons"):
 * laptop check-ins, the morning/evening check, today's brief, callbacks sent, nudges sent, backups made.
 * The laptop's regular ops tick (every 5 min) runs what's due — the dashboard only reads.
 */
const P = "addons";
export type Service = { name: string; ok: boolean | null; note: string; restartedAt?: string };
type Beat = { at: string; role: string; services: Service[] };
type Store = {
  beats: Record<string, Beat>;
  checks?: { at: string; slot: string; items: Check[] };
  brief?: { date: string; card: Card };
  callbacks: { key: string; at: string; who: string; via: string; status: string }[];
  nudged: { id: string; at: string }[];
  backups: { at: string; bytes: number; machine: string }[];
  wantBackup?: boolean;
  keysRotatedAt?: string;
};

async function load(userId: string): Promise<Store> {
  const m = ((await readMeta(userId, P)) as Partial<Store> | null) ?? {};
  return { beats: m.beats ?? {}, checks: m.checks, brief: m.brief, callbacks: m.callbacks ?? [], nudged: m.nudged ?? [], backups: m.backups ?? [], wantBackup: m.wantBackup, keysRotatedAt: m.keysRotatedAt };
}
async function save(userId: string, s: Store) {
  await writeMeta(userId, P, { ...s, callbacks: s.callbacks.slice(-40), nudged: s.nudged.slice(-200), backups: s.backups.slice(-40) });
}

/** #1 / #2 a machine checking in: what runs there and whether it's healthy. Returns whether a backup is wanted now. */
export async function recordBeat(userId: string, machine: string, role: string, services: Service[]) {
  const s = await load(userId);
  s.beats[machine.slice(0, 60)] = { at: new Date().toISOString(), role: role.slice(0, 80), services: services.slice(0, 12) };
  for (const k of Object.keys(s.beats)) if (Date.now() - Date.parse(s.beats[k].at) > 30 * 86_400_000) delete s.beats[k];
  const backup = !!s.wantBackup || backupDue(s.backups.at(-1)?.at);
  await save(userId, s);
  return { backup };
}

/** #5 the laptop saved tonight's backup to its disk. */
export async function backupSaved(userId: string, bytes: number, machine: string) {
  const s = await load(userId);
  s.backups.push({ at: new Date().toISOString(), bytes, machine: machine.slice(0, 60) }); s.wantBackup = false;
  await save(userId, s);
}

/** #5 everything that matters, as one encrypted, compressed file (AES-256-GCM). Only the laptop keeps it. */
export async function backupFile(userId: string): Promise<Buffer> {
  const db = getDb(), w = { where: { userId } };
  const [memories, notes, tasks, contacts, leads, clients, quotations, payments, services, prospects, settings] = await Promise.all([
    db.memory.findMany(w), db.note.findMany(w), db.task.findMany(w), db.contact.findMany(w),
    db.robinLead.findMany(w), db.robinClient.findMany(w), db.robinQuotation.findMany({ ...w, include: { items: true } }), db.robinPayment.findMany(w), db.robinService.findMany(w),
    db.prospect.findMany(w), db.integration.findMany({ where: { userId, provider: { in: ["ops_state", "reply_desk", P] } }, select: { provider: true, metadata: true } }),
  ]);
  const json = JSON.stringify({ v: 1, at: new Date().toISOString(), memories, notes, tasks, contacts, leads, clients, quotations, payments, services, prospects, settings });
  const key = createHash("sha256").update(backupSecret()).digest(), iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([c.update(gzipSync(json)), c.final()]);
  return Buffer.concat([Buffer.from("JVB1"), iv, c.getAuthTag(), body]); // magic · iv · tag · data
}
function backupSecret() {
  const k = process.env.BACKUP_KEY?.trim() || process.env.AUTH_SECRET?.trim() || process.env.NEXTAUTH_SECRET?.trim() || process.env.SESSION_SECRET?.trim();
  if (!k) throw new Error("Set BACKUP_KEY (any long random text) so backups can be encrypted.");
  return k;
}

/** #3 #8 #4 the laptop's regular tick: the twice-daily check, today's brief, callbacks for missed calls. */
export async function addonsTick(userId: string, deps: { checks: () => Promise<Check[]>; brief: () => Promise<Card> }, now = new Date()) {
  const s = await load(userId);
  let changed = false;
  const slot = checkSlot(s.checks?.slot, now);
  if (slot) { s.checks = { at: now.toISOString(), slot, items: await deps.checks() }; changed = true; }
  const n = istNow(now);
  if (n.hm >= 830 && s.brief?.date !== n.date) { s.brief = { date: n.date, card: await deps.brief() }; changed = true; }
  if (process.env.MISSED_CALL_REPLY !== "off" && n.hm >= 800 && n.hm < 2200) changed = (await callbacks(userId, s, now)) || changed;
  if (changed) await save(userId, s);
  return { checks: s.checks?.items ?? null };
}

async function callbacks(userId: string, s: Store, now: Date) {
  const since = new Date(now.getTime() - 30 * 60_000), done = new Set(s.callbacks.map((c) => c.key));
  let sent = false;
  // WhatsApp: "Missed voice call" in a chat → reply in that chat
  const inbox = await whatsappInboxSince(userId, since).catch(() => []);
  for (const m of inbox) {
    const key = `wa:${m.chat}:${m.at}`;
    if (!isMissedCall(m.text) || done.has(key)) continue;
    await queueWhatsAppChat(userId, { chat: m.chat, text: callbackText(m.chat) }).catch(() => null);
    s.callbacks.push({ key, at: now.toISOString(), who: m.chat.slice(0, 60), via: "WhatsApp call", status: "sent" }); sent = true;
  }
  // phone: the receptionist picked up but the caller hung up before saying anything → a WhatsApp to that number
  const calls = await getDb().agentCall.findMany({ where: { userId, kind: "inbound", createdAt: { gte: since } }, select: { id: true, toNumber: true, toName: true, transcript: true, durationSec: true } }).catch(() => []);
  for (const c of calls) {
    const key = `call:${c.id}`, to = indianMobile(c.toNumber);
    if (done.has(key) || !to || !hungUpEarly(c.transcript, c.durationSec)) continue;
    await queueWhatsApp(userId, { to, text: callbackText(c.toName), name: c.toName ?? undefined }).catch(() => null);
    s.callbacks.push({ key, at: now.toISOString(), who: c.toName ?? c.toNumber, via: "Phone call", status: "sent" }); sent = true;
  }
  return sent;
}

/** #10 quotations sent 2+ days ago with no word since. */
async function quietLeads(userId: string, nudged: Set<string>) {
  const rows = await getDb().robinQuotation.findMany({
    where: { userId, status: "sent", sentAt: { lte: new Date(Date.now() - 2 * 86_400_000) } },
    orderBy: { sentAt: "desc" }, take: 12,
    select: { id: true, sentAt: true, lead: { select: { id: true, businessName: true, lastContactAt: true, whatsapp: true, phone: true } } },
  });
  return rows
    .filter((q) => !nudged.has(q.id) && (!q.lead.lastContactAt || q.lead.lastContactAt <= q.sentAt!))
    .map((q) => ({ id: q.id, name: q.lead.businessName, days: daysSince(q.lead.lastContactAt ?? q.sentAt), canSend: !!indianMobile(q.lead.whatsapp ?? q.lead.phone) }))
    .slice(0, 3);
}

/** #10 you pressed Nudge. */
export async function nudge(userId: string, quotationId: string) {
  const q = await getDb().robinQuotation.findFirst({ where: { id: quotationId, userId }, select: { id: true, clientName: true, lead: { select: { businessName: true, whatsapp: true, phone: true } } } });
  const to = indianMobile(q?.lead.whatsapp ?? q?.lead.phone);
  if (!q || !to) return { ok: false, note: "No WhatsApp number for this lead." };
  const r = await queueWhatsApp(userId, { to, text: nudgeText(q.clientName ?? q.lead.businessName), name: q.lead.businessName });
  const s = await load(userId); s.nudged.push({ id: q.id, at: new Date().toISOString() }); await save(userId, s);
  return { ok: true, note: r.loggedIn ? `Nudge sent to ${q.lead.businessName}.` : `Queued for ${q.lead.businessName}; it goes when WhatsApp Web is open.` };
}

export async function keysRotated(userId: string) { const s = await load(userId); s.keysRotatedAt = new Date().toISOString(); await save(userId, s); }
export async function askBackup(userId: string) { const s = await load(userId); s.wantBackup = true; await save(userId, s); }

/** Everything the 11 panels show, all real. Each part fails on its own. */
export async function overview(userId: string) {
  const db = getDb(), s = await load(userId), now = Date.now(), month = new Date().toISOString().slice(0, 7);
  const safe = <T,>(p: Promise<T>, d: T) => p.catch(() => d);
  const [usage, memKinds, bridge, wa, approvals, drafts, opsAsks, quiet, sarvam] = await Promise.all([
    safe(db.aiUsage.groupBy({ by: ["provider"], where: { userId, day: { startsWith: month } }, _sum: { calls: true, costUsd: true } }), []),
    safe(db.memory.groupBy({ by: ["kind"], where: { userId }, _count: { _all: true } }), []),
    safe(db.integration.findUnique({ where: { userId_provider: { userId, provider: CLAUDE_BRIDGE_PROVIDER } }, select: { status: true, metadata: true } }), null),
    safe(whatsappStatus(userId), null),
    safe(import("@/lib/approvals/center").then((m) => m.listCenter(userId)), null),
    safe(import("@/lib/replies/service").then((m) => m.pendingDrafts(userId, 3)), []),
    safe(readMeta(userId, "ops_state").then((m) => ((m as { asks?: { id: string; head: string; who: string; text: string; status: string }[] } | null)?.asks ?? []).filter((a) => a.status === "pending")), []),
    safe(quietLeads(userId, new Set(s.nudged.map((x) => x.id))), []),
    safe(db.agentCall.aggregate({ where: { userId, createdAt: { gte: new Date(`${month}-01T00:00:00Z`) } }, _sum: { durationSec: true }, _count: { _all: true } }), null),
  ]);

  // #1 the newest machine's services, plus the bridges the server can see
  const machines = Object.entries(s.beats).sort((a, b) => Date.parse(b[1].at) - Date.parse(a[1].at));
  const main = machines[0]?.[1];
  const bridgeSeen = (bridge?.metadata as { lastSeen?: string } | null)?.lastSeen;
  const services: Service[] = [...(main && machineOnline(main.at, now) ? main.services : [{ name: "Laptop", ok: false, note: main ? `last seen ${ago(main.at, now)}` : "not checked in yet" } as Service])];
  services.push({ name: "Claude bridge", ok: bridge?.status === "connected" && !!bridgeSeen && now - Date.parse(bridgeSeen) < 5 * 60_000 ? true : null, note: bridgeSeen ? `seen ${ago(bridgeSeen, now)}` : "not running" });
  services.push({ name: "WhatsApp Web", ok: wa ? (wa.loggedIn ? true : false) : null, note: wa?.loggedIn ? "linked" : wa?.needsQr ? "needs a QR scan" : "not open" });

  const rows = (usage as { provider: string; _sum: { calls: number | null; costUsd: number | null } }[]).map((u) => ({ provider: u.provider, calls: u._sum.calls ?? 0, costUsd: u._sum.costUsd ?? 0 }));
  const paidInr = rows.reduce((t, r) => t + r.costUsd, 0) * INR_PER_USD;
  const paidCalls = rows.filter((r) => r.costUsd > 0).reduce((t, r) => t + r.calls, 0);
  const allCalls = rows.reduce((t, r) => t + r.calls, 0);
  const perPaid = paidCalls ? paidInr / paidCalls : 0.35; // ₹ a paid answer costs (≈ Haiku when nothing is paid yet)
  const kinds = Object.fromEntries((memKinds as { kind: string; _count: { _all: number } }[]).map((k) => [k.kind, k._count._all]));
  const sarvamMin = Math.round(((sarvam?._sum.durationSec ?? 0) as number) / 60), sarvamCap = Number(process.env.SARVAM_MONTHLY_MINUTES) || 0;

  const yes = [
    ...drafts.map((d: { id: string; who: string; reply: string }) => ({ id: d.id, kind: "draft" as const, title: `Reply to ${d.who}`, note: d.reply.slice(0, 80) })),
    ...opsAsks.map((a) => ({ id: a.id, kind: "ask" as const, title: `${a.head} · ${a.who}`.slice(0, 70), note: a.text.slice(0, 80) })),
    ...((approvals?.approvals ?? []) as { id: string; kind: string; title: string; proposes: string }[]).map((i) => ({ id: i.id, kind: "center" as const, title: i.title.slice(0, 70), note: i.proposes.slice(0, 80) })),
  ];

  return {
    checks: s.checks ? { at: s.checks.at, items: s.checks.items } : null,                                       // #3
    brief: s.brief?.date === istNow().date ? s.brief.card : null,                                                // #8
    health: services,                                                                                            // #1
    machines: machines.map(([name, b]) => ({ name, role: b.role, online: machineOnline(b.at, now), seen: b.at })), // #2
    credits: { savedInr: Math.round((allCalls - paidCalls) * perPaid), freePct: freeShare(rows), calls: allCalls, paidInr: Math.round(paidInr) }, // #6
    memory: { services: (kinds.workflow ?? 0) + (kinds.responsibility ?? 0), clients: kinds.client_requirement ?? 0, decisions: kinds.decision ?? 0, total: Object.values(kinds).reduce((a, b) => a + b, 0) }, // #7
    approvals: { total: yes.length, items: yes.slice(0, 3) },                                                    // #9
    callbacks: s.callbacks.slice(-4).reverse(),                                                                  // #4
    followups: quiet,                                                                                            // #10
    backups: { last: s.backups.at(-1) ?? null, recent: s.backups.slice(-24).map((b) => b.bytes), pending: !!s.wantBackup }, // #5
    spend: { claudeInr: Math.round(paidInr), claudeCap: monthlyBudgetInr(), sarvamMin, sarvamCap, keysDue: keysDue(s.keysRotatedAt, now) }, // #11
  };
}

function ago(at: string, now: number) {
  const m = Math.max(0, Math.round((now - Date.parse(at)) / 60_000));
  return m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
}
