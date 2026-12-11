import "server-only";
import { getDb } from "@/lib/db";
import { validTz, yesterdayIn, todayIn, startOfDay, addDays, localHour } from "@/lib/activity/dates";
import { razorpayReady, listPayments, listPaymentLinks } from "@/lib/razorpay/client";
import { rupees } from "@/lib/razorpay/math";

/**
 * "Pull up what we did yesterday": everything for the recall screen, all real — the money that came
 * in (Razorpay), the CRM's day, a timeline of what JARVIS and you did, and what's next today.
 * Each part is fetched on its own; one that isn't set up (or fails) is simply left out.
 */
export interface Recall {
  date: string; label: string;
  payments: null | { received: number; count: number; pending: number; byHour: number[]; rows: { who: string; amount: number; state: "paid" | "pending" }[]; vsPrev: number | null };
  crm: null | { newLeads: number; called: number; interested: number; won: number; reachedPct: number; rows: { name: string; note: string }[] };
  timeline: { at: string; text: string }[];
  today: string[];
}

const hhmm = (d: Date, tz: string) => d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: tz });
const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** A 24-hour day → 8 three-hour buckets (the chart). Pure (tested). */
export function bucket(amountsByHour: { hour: number; amount: number }[]): number[] {
  const b = new Array(8).fill(0);
  for (const { hour, amount } of amountsByHour) b[Math.min(7, Math.max(0, Math.floor(hour / 3)))] += amount;
  return b;
}

export async function recallYesterday(userId: string, now = Date.now()): Promise<Recall> {
  const db = getDb();
  const profile = await db.profile.findUnique({ where: { userId }, select: { timezone: true } }).catch(() => null);
  const tz = validTz(profile?.timezone);
  const date = yesterdayIn(tz, now), today = todayIn(tz, now);
  const from = startOfDay(date, tz), to = startOfDay(today, tz), dayBefore = startOfDay(addDays(date, -1), tz);
  const label = from.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: tz }).toUpperCase();

  const payments = (async (): Promise<Recall["payments"]> => {
    if (!razorpayReady()) return null;
    const list = await listPayments(Math.floor(+dayBefore / 1000), 500);
    const inDay = (p: { created_at: number }, a: Date, b: Date) => p.created_at * 1000 >= +a && p.created_at * 1000 < +b;
    const paid = list.filter((p) => p.status === "captured" && inDay(p, from, to));
    const prevPaid = list.filter((p) => p.status === "captured" && inDay(p, dayBefore, from));
    const links = await listPaymentLinks(30).catch(() => []);
    const pendingLinks = links.filter((l) => ["created", "partially_paid"].includes(l.status));
    const received = paid.reduce((s, p) => s + rupees(p.amount), 0), prev = prevPaid.reduce((s, p) => s + rupees(p.amount), 0);
    if (!paid.length && !pendingLinks.length) return null;
    return {
      received, count: paid.length, pending: pendingLinks.length,
      byHour: bucket(paid.map((p) => ({ hour: localHour(p.created_at * 1000, tz), amount: rupees(p.amount) }))),
      vsPrev: prev > 0 ? Math.round(((received - prev) / prev) * 100) : null,
      rows: [
        ...paid.slice(0, 3).map((p) => ({ who: short(String(p.description || p.email || p.contact || "Payment"), 34), amount: rupees(p.amount), state: "paid" as const })),
        ...pendingLinks.slice(0, 1).map((l) => ({ who: short(`${l.customer?.name || l.description || "Payment link"} · link sent`, 34), amount: rupees(l.amount - l.amount_paid), state: "pending" as const })),
      ],
    };
  })().catch(() => null);

  const crm = (async (): Promise<Recall["crm"]> => {
    const [newLeads, aiCalls, loggedCalls, interested, won, events] = await Promise.all([
      db.prospect.count({ where: { userId, createdAt: { gte: from, lt: to } } }),
      db.prospectCall.count({ where: { userId, createdAt: { gte: from, lt: to } } }),
      // calls you logged yourself (or made through the phone) count too
      db.prospectEvent.count({ where: { userId, kind: "call", createdAt: { gte: from, lt: to } } }),
      db.prospect.count({ where: { userId, status: "interested", updatedAt: { gte: from, lt: to } } }),
      db.prospect.count({ where: { userId, status: "won", updatedAt: { gte: from, lt: to } } }),
      db.prospectEvent.findMany({ where: { userId, createdAt: { gte: from, lt: to }, kind: { in: ["status", "call", "message", "meeting", "note"] } }, orderBy: { createdAt: "desc" }, take: 3, select: { text: true, prospect: { select: { businessName: true } } } }),
    ]);
    const called = Math.max(aiCalls, loggedCalls);
    if (!newLeads && !called && !interested && !won && !events.length) return null;
    return {
      newLeads, called, interested, won, reachedPct: newLeads ? Math.min(100, Math.round((called / newLeads) * 100)) : called ? 100 : 0,
      rows: events.map((e) => ({ name: short(e.prospect?.businessName ?? "Lead", 28), note: short(e.text, 40) })),
    };
  })().catch(() => null);

  const timeline = db.activityEvent.findMany({
    where: { userId, date, importance: { gte: 2 }, status: { not: "failed" }, category: { in: ["command", "task", "business", "communication", "agent", "development", "marketing", "decision", "solution"] } },
    orderBy: { timestamp: "asc" }, take: 40, select: { timestamp: true, action: true, result: true },
  }).then((rows) => {
    // the day's real moments, not chatter: skip one-word commands and repeats
    const seen = new Set<string>();
    return rows.filter((r) => r.action.split(/\s+/).length >= 3 && !seen.has(r.action.toLowerCase()) && seen.add(r.action.toLowerCase()))
      .slice(-6).map((r) => ({ at: hhmm(r.timestamp, tz), text: short(r.action.replace(/^(hey |ok )?jarvis[,\s]+/i, ""), 46) }));
  }).catch(() => []);

  const todayList = Promise.all([
    db.prospect.findMany({ where: { userId, nextActionAt: { gte: to, lt: startOfDay(addDays(today, 1), tz) } }, orderBy: { nextActionAt: "asc" }, take: 3, select: { businessName: true, nextAction: true, nextActionAt: true } }),
    db.task.findMany({ where: { userId, status: "pending", dueAt: { lt: startOfDay(addDays(today, 1), tz) } }, orderBy: { dueAt: "asc" }, take: 3, select: { title: true } }),
  ]).then(([leads, tasks]) => [
    ...leads.map((l) => short(`${l.nextAction || "Follow up"} — ${l.businessName}${l.nextActionAt ? ` at ${hhmm(l.nextActionAt, tz)}` : ""}`, 52)),
    ...tasks.map((t) => short(t.title, 52)),
  ].slice(0, 4)).catch(() => [] as string[]);

  const [p, c, tl, td] = await Promise.all([payments, crm, timeline, todayList]);
  return { date, label, payments: p, crm: c, timeline: tl, today: td };
}

/** What JARVIS says as the panels come up. Pure (tested). */
export function recallLine(r: Pick<Recall, "payments" | "crm" | "timeline">): string {
  const bits: string[] = [];
  if (r.payments) bits.push(`₹${r.payments.received.toLocaleString("en-IN")} came in`);
  if (r.crm) bits.push(`${r.crm.newLeads} new lead${r.crm.newLeads === 1 ? "" : "s"}, ${r.crm.called} called`);
  if (r.timeline.length) bits.push(`${r.timeline.length} thing${r.timeline.length === 1 ? "" : "s"} we worked on`);
  return bits.length ? `Here's yesterday, sir — ${bits.join(", ")}.` : "Yesterday was quiet, sir — nothing to show yet.";
}
