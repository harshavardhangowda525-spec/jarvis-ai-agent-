import { z } from "zod";
export const stages = [
  "New Lead",
  "Contact Attempted",
  "Not Reachable",
  "Follow-up Required",
  "Interested",
  "Highly Interested",
  "Meeting Scheduled",
  "Demo Completed",
  "Quotation Sent",
  "Negotiation",
  "Converted",
  "Not Interested",
  "Lost",
];
export const services = [
  "Website development",
  "Mobile application development",
  "Billing software",
  "CRM software",
  "SEO",
  "Google Business Profile optimization",
  "AI automation",
  "AI receptionist",
  "WhatsApp integration",
  "Digital marketing",
  "Custom software development",
];
export const signals: Record<string, number> = {
  "Interest expressed": 20,
  "Requirement confirmed": 10,
  "Website gap": 5,
  "Budget fits": 15,
  "Decision maker reached": 10,
  Responsive: 10,
  "Meeting confirmed": 10,
  "Prior engagement": 10,
  Urgent: 10,
};
export function score(l: any) {
  const reasons = Object.keys(signals).filter(
    (k) =>
      l.info[k] ||
      (k === "Interest expressed" && l.stage >= 4 && l.stage <= 10) ||
      (k === "Requirement confirmed" && l.info.service) ||
      (k === "Meeting confirmed" && l.stage === 6),
  );
  const n = Math.max(
    0,
    Math.min(
      100,
      reasons.reduce((a, k) => a + signals[k], Number(l.info.adjustment || 0)),
    ),
  );
  return {
    n,
    reasons,
    label:
      n >= 90 ? "High priority" : n >= 75 ? "Hot" : n >= 50 ? "Warm" : "Cold",
  };
}
export const day = (d: any = Date.now()) =>
  new Date(+new Date(d) + 19800000).toISOString().slice(0, 10);
export const stamp = (d: any) =>
  new Date(+new Date(d) + 19800000).toISOString().slice(0, 16);
export const display = (d: any) =>
  new Date(d).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
const inr = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
export const money = (x: number) => "₹" + inr.format(Number(x));
export const phone = (s = "") =>
  s.replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "");
const tel = z
  .string()
  .refine(
    (x) => !x || (/^[+()\d .-]+$/.test(x) && /^\d{7,15}$/.test(phone(x))),
  );
export const infoSchema = z
  .object({
    email: z.union([z.literal(""), z.email()]).optional(),
    phone: tel.optional(),
    whatsapp: tel.optional(),
    adjustment: z.coerce.number().min(-100).max(100).optional(),
    cost: z.union([z.literal(""), z.coerce.number().nonnegative()]).optional(),
    progress: z.coerce.number().min(0).max(100).optional(),
    maintenance: z.coerce.number().nonnegative().optional(),
    agreed: z.coerce.number().nonnegative().optional(),
  })
  .catchall(
    z.union([
      z.string().max(50000),
      z.boolean(),
      z.number(),
      z.record(z.string(), z.string()),
    ]),
  );
export const schema = z.object({
  name: z.string().trim().min(1).max(250),
  value: z.coerce.number().nonnegative().max(999999999999).default(0),
  stage: z.coerce.number().int().min(0).max(12).default(0),
  info: infoSchema.default({}),
});
export function identity(a: any, b: any) {
  return !!(
    (a.info.email &&
      a.info.email.toLowerCase() === b.info.email?.toLowerCase()) ||
    (phone(a.info.phone) && phone(a.info.phone) === phone(b.info.phone)) ||
    (a.name.trim().toLowerCase() === b.name.trim().toLowerCase() &&
      (!a.info.address ||
        !b.info.address ||
        a.info.address.toLowerCase() === b.info.address.toLowerCase()))
  );
}
export const total = (rows: any[], key = "amount") =>
  Math.round(rows.reduce((a, r) => a + Number(r[key]), 0) * 100) / 100;
export function report(d: any, span = 1, offset = 0) {
  const end = day(Date.now() + (1 - offset) * 86400000),
    start = day(Date.now() + (1 - offset - span) * 86400000);
  const within = (v: any) => v && day(v) >= start && day(v) < end;
  const inRange = (k: string) => d[k].filter((r: any) => within(r.created_at));
  const count = (k: string) =>
    inRange("activities").filter((a: any) => a.info.type === k).length;
  return {
    Calls: count("Call"),
    Emails: count("Email"),
    DMs: count("DM"),
    "New leads": inRange("leads").length,
    Interested: new Set(
      inRange("lead_status_history")
        .filter((a: any) => [4, 5].includes(a.info.to))
        .map((a: any) => a.lead),
    ).size,
    Meetings: inRange("meetings").length,
    Completed: d.followups.filter((r: any) => within(r.completed)).length,
    Missed: d.followups.filter(
      (r: any) =>
        within(r.due) &&
        +new Date(r.due) < Date.now() &&
        (!r.completed || new Date(r.completed) > new Date(r.due)),
    ).length,
    Quotations: inRange("quotations").length,
    Converted: inRange("clients").length,
    Revenue: total(inRange("payments")),
  };
}
export function accounts(d: any) {
  const receipts = new Map<string, number>();
  for (const p of d.payments)
    receipts.set(p.lead, (receipts.get(p.lead) ?? 0) + Number(p.amount));
  return d.leads
    .filter((l: any) => l.stage === 10)
    .map((l: any) => {
      let paid = Math.round((receipts.get(l.id) ?? 0) * 100) / 100,
        agreed = Number(l.info.agreed ?? l.value);
      return {
        ...l,
        paid,
        agreed,
        balance: Math.round((agreed - paid) * 100) / 100,
      };
    });
}
export function intelligence(d: any) {
  const queue = d.followups
    .filter(
      (f: any) => !f.completed && day(f.due) === day(Date.now() + 86400000),
    )
    .map((f: any) => ({
      ...f,
      score: score(d.leads.find((l: any) => l.id === f.lead)).n,
    }))
    .sort((a: any, b: any) => b.score - a.score);
  return {
    today: report(d),
    week: report(d, 7),
    previousWeek: report(d, 7, 7),
    month: report(d, 30),
    previousMonth: report(d, 30, 30),
    tomorrow: queue,
    stalled: d.leads
      .filter(
        (l: any) =>
          l.stage < 10 && Date.now() - +new Date(l.updated_at) > 604800000,
      )
      .map((l: any) => ({ id: l.id, name: l.name, stage: stages[l.stage] })),
  };
}
