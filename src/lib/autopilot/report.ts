import "server-only";
import { getDb } from "@/lib/db";
import { dayKey, rupees } from "@/lib/razorpay/math";
import { listPayments, razorpayReady } from "@/lib/razorpay/client";
import { userTimezone } from "./service";

/**
 * "Welcome home": what happened yesterday (in your timezone) — real counts from
 * the autopilot, Razorpay, DARWIN, RUBIN and ASTON. Never invented.
 */

const db = () => getDb();
const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

/** Start/end of the local day `offset` days ago, as UTC instants (approximate across DST, exact for IST). */
function localDayRange(tz: string, offset: number, now = Date.now()) {
  const key = dayKey(now - offset * 86_400_000, tz);
  const probe = new Date(`${key}T12:00:00Z`).getTime();
  const local = new Date(new Date(probe).toLocaleString("en-US", { timeZone: tz })).getTime();
  const shift = local - probe; // tz offset in ms
  const start = new Date(new Date(`${key}T00:00:00Z`).getTime() - shift);
  return { key, start, end: new Date(start.getTime() + 86_400_000) };
}

export interface DayReport {
  date: string;
  email: { replied: number; drafted: number };
  instagram: { replied: number; drafted: number };
  payments: { count: number; amount: number; source: "razorpay" | "webhook" | "none" };
  leads: number;
  quotations: { created: number; sent: number; accepted: number };
  websites: string[];
  waiting: number;
  text: string;
}

export async function dayReport(userId: string, offset = 1): Promise<DayReport> {
  const tz = await userTimezone(userId);
  const { key, start, end } = localDayRange(tz, offset);
  const at = { gte: start, lt: end };
  const [items, waiting, leads, qCreated, qSent, qAccepted, sites, events] = await Promise.all([
    db().autopilotItem.groupBy({ by: ["channel", "status"], where: { userId, createdAt: at }, _count: true }),
    db().autopilotItem.count({ where: { userId, status: "pending" } }),
    db().darwinLead.count({ where: { userId, discoveredAt: at } }).catch(() => 0),
    db().robinQuotation.count({ where: { userId, createdAt: at } }).catch(() => 0),
    db().robinQuotation.count({ where: { userId, sentAt: at } }).catch(() => 0),
    db().robinQuotation.count({ where: { userId, acceptedAt: at } }).catch(() => 0),
    db().astonProject.findMany({ where: { userId, updatedAt: at }, select: { name: true, state: true }, take: 5 }).catch(() => []),
    db().razorpayEvent.findMany({ where: { userId, at, event: "payment.captured" } }).catch(() => []),
  ]);
  const n = (ch: string, ...st: string[]) => items.filter((i) => i.channel === ch && st.includes(i.status)).reduce((s, i) => s + i._count, 0);
  let payments: DayReport["payments"] = { count: events.length, amount: events.reduce((s, e) => s + e.amount, 0), source: events.length ? "webhook" : "none" };
  if (razorpayReady()) {
    try {
      const ps = (await listPayments(Math.floor(start.getTime() / 1000), 300)).filter((p) => p.status === "captured" && p.created_at * 1000 < end.getTime());
      payments = { count: ps.length, amount: ps.reduce((s, p) => s + rupees(p.amount), 0), source: "razorpay" };
    } catch { /* keep the webhook numbers */ }
  }
  const r: Omit<DayReport, "text"> = {
    date: key,
    email: { replied: n("email", "auto_sent", "sent"), drafted: n("email", "pending", "rejected", "failed") },
    instagram: { replied: n("instagram", "auto_sent", "sent"), drafted: n("instagram", "pending", "rejected", "failed") },
    payments, leads,
    quotations: { created: qCreated, sent: qSent, accepted: qAccepted },
    websites: sites.map((s) => `${s.name} (${s.state})`),
    waiting,
  };
  const parts: string[] = [];
  parts.push(`${offset === 0 ? "Today so far" : offset === 1 ? "Yesterday" : `On ${key}`} I replied to ${r.email.replied} email${r.email.replied === 1 ? "" : "s"} and ${r.instagram.replied} Instagram DM${r.instagram.replied === 1 ? "" : "s"}`);
  if (r.payments.source !== "none" || r.payments.count) parts.push(`you received ${r.payments.count} payment${r.payments.count === 1 ? "" : "s"} worth ${inr(r.payments.amount)}`);
  else parts.push("Razorpay isn't connected yet, so I don't have payments");
  if (r.leads) parts.push(`DARWIN found ${r.leads} new lead${r.leads === 1 ? "" : "s"}`);
  if (r.quotations.created || r.quotations.sent || r.quotations.accepted) parts.push(`RUBIN made ${r.quotations.created} quotation${r.quotations.created === 1 ? "" : "s"}, sent ${r.quotations.sent} and ${r.quotations.accepted} got accepted`);
  if (r.websites.length) parts.push(`ASTON worked on ${r.websites.join(", ")}`);
  const tail = waiting ? ` ${waiting} thing${waiting === 1 ? " is" : "s are"} waiting for your OK.` : " Nothing is waiting for you.";
  return { ...r, text: `${offset === 1 ? "Welcome home. " : ""}${parts.join("; ")}.${tail}` };
}
