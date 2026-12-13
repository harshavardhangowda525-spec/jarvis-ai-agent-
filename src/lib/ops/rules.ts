/** Pure rules for JARVIS's business autopilot (tested): when each job runs, and the exact message wording. */

/** Now in India: { date: "2026-12-12", hm: 930 (09:30), dow: 1 = Monday }. */
export function ist(now = new Date()) {
  const t = new Date(now.getTime() + 5.5 * 3_600_000);
  return { date: t.toISOString().slice(0, 10), hm: t.getUTCHours() * 100 + t.getUTCMinutes(), dow: t.getUTCDay() };
}
export const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** ISO-ish week key (the Monday's date). */
export const weekKey = (date: string) => { const d = new Date(`${date}T00:00:00Z`); const back = (d.getUTCDay() + 6) % 7; return addDays(date, -back); };

export type OpsState = {
  brief?: string; report?: string; health?: string; hourly?: number; evening?: string;
  done: string[]; // keys of things already sent / asked (never twice)
  milestonesSince?: string;
};

/** Which scheduled jobs are due now (each once a day / week; the "hourly" ones 10:00–19:00 at most every 50 min; the day's replies at 21:00). */
export function dueJobs(s: OpsState, now = new Date()) {
  const n = ist(now);
  return {
    health: n.hm >= 855 && s.health !== n.date,
    brief: n.hm >= 900 && n.hm < 1300 && s.brief !== n.date,
    report: n.dow === 1 && n.hm >= 930 && s.report !== weekKey(n.date),
    hourly: n.hm >= 1000 && n.hm < 1900 && (!s.hourly || now.getTime() - s.hourly >= 50 * 60_000),
    evening: n.hm >= 2100 && s.evening !== n.date,
  };
}

const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const first = (name: string | null | undefined) => (String(name ?? "").trim().split(/\s+/)[0] || "there");
const nice = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

export function paymentReminderText(o: { owner?: string | null; number: string; balance: number; due: string; today: string }) {
  const when = o.due === o.today ? "is due today" : o.due > o.today ? `is due on ${nice(o.due)}` : `was due on ${nice(o.due)}`;
  return `Hi ${first(o.owner)}! A gentle reminder that invoice ${o.number} (${rupees(o.balance)}) ${when}. You can pay from your Client Portal. Thank you! — Infinity Web & Apps`;
}
export function milestoneText(o: { owner?: string | null; milestone: string; project: string }) {
  return `Hi ${first(o.owner)}! Update on ${o.project}: "${o.milestone}" is done ✅ You can see it in your Client Portal. Let us know your thoughts! — Infinity Web & Apps`;
}
export function reviewText(o: { owner?: string | null; link: string }) {
  return `Hi ${first(o.owner)}! Thank you for choosing Infinity Web & Apps 🙏 If you're happy with your website, a quick Google review would mean a lot to us: ${o.link}`;
}
export function renewalText(o: { owner?: string | null; ends: string; fee: number }) {
  return `Hi ${first(o.owner)}! Your free maintenance period ends on ${nice(o.ends)}. To keep updates and support going, it's ${rupees(o.fee)}/month — shall I set it up for you? — Infinity Web & Apps`;
}
export function checkinText(o: { name: string; note?: string | null }) {
  return `Hi! Just checking in from Infinity Web & Apps regarding ${o.name}${o.note && o.note.length < 80 && !/follow-?up/i.test(o.note) ? ` (${o.note})` : ""} — is now a good time to take this forward? Happy to answer any questions.`;
}

/** India mobile from what a client typed (portal / CRM), or null. */
export function indianMobile(raw: string | null | undefined): string | null {
  let d = String(raw ?? "").replace(/\D/g, "");
  if (/^0\d{10}$/.test(d)) d = d.slice(1);
  if (/^91\d{10}$/.test(d)) d = d.slice(2);
  return /^[6-9]\d{9}$/.test(d) ? `91${d}` : null;
}

export type Card = { kind: string; head: string; accent: string; title: string; say: string; items?: string[]; rows?: { k: string; v: string }[] };
export type Ask = { id: string; head: string; title: string; to: string; who: string; text: string; at: string; status: "pending" | "sent" | "skipped" };

export function briefCard(o: { meetings: string[]; followups: number; dueAmount: number; dueClients: number; replied: number }): Card {
  const parts = [
    `${o.meetings.length} meeting${o.meetings.length === 1 ? "" : "s"}`,
    `${o.followups} follow-up${o.followups === 1 ? "" : "s"}`,
    o.dueAmount > 0 ? `${rupees(o.dueAmount)} due from ${o.dueClients} client${o.dueClients === 1 ? "" : "s"}` : "no payments due",
  ];
  const say = `Good morning, boss. Today: ${parts.join(", ")}${o.replied ? `, and I answered ${o.replied} message${o.replied === 1 ? "" : "s"} overnight` : ""}.`;
  return { kind: "brief", head: "MORNING BRIEF", accent: "#ffb547", title: "Good morning, boss", say,
    rows: [{ k: "Meetings today", v: String(o.meetings.length) }, { k: "Follow-ups due", v: String(o.followups) }, { k: "Payments due", v: rupees(o.dueAmount) }, { k: "Replied overnight", v: String(o.replied) }],
    items: o.meetings.slice(0, 4) };
}
export function reportCard(o: { leads: number; quotations: number; won: number; wonValue: number; collected: number; owed: number }): Card {
  const say = `Last week: ${o.leads} new leads, ${o.quotations} quotations, ${o.won} won${o.wonValue ? ` worth ${rupees(o.wonValue)}` : ""}. Collected ${rupees(o.collected)}, still owed ${rupees(o.owed)}.`;
  return { kind: "report", head: "WEEKLY REPORT", accent: "#8b7bff", title: "Last week", say,
    rows: [{ k: "New leads", v: String(o.leads) }, { k: "Quotations sent", v: String(o.quotations) }, { k: "Won", v: `${o.won}${o.wonValue ? ` · ${rupees(o.wonValue)}` : ""}` }, { k: "Collected · Owed", v: `${rupees(o.collected)} · ${rupees(o.owed)}` }] };
}
export type Check = { name: string; ok: boolean | null; note: string };
export function healthCard(checks: Check[]): Card {
  const bad = checks.filter((c) => c.ok === false), warn = checks.filter((c) => c.ok === null);
  const say = bad.length ? `${checks.length - bad.length} of ${checks.length} are fine. ${bad.map((b) => `${b.name}: ${b.note}`).join(". ")}.` : `All ${checks.length} checks are fine${warn.length ? `, ${warn.length} to keep an eye on` : ""}.`;
  return { kind: "health", head: "HEALTH CHECK", accent: bad.length ? "#ff5a6e" : "#38e8ff", title: bad.length ? `${bad.length} need${bad.length === 1 ? "s" : ""} fixing` : "All good", say,
    rows: checks.map((c) => ({ k: `${c.ok === true ? "🟢" : c.ok === false ? "🔴" : "🟡"} ${c.name}`, v: c.note })) };
}

/** End of the day: how many messages JARVIS answered on its own (instead of telling you after each one). */
export function repliesCard(o: { replied: { who: string }[]; failed: { who: string }[] }): Card {
  const people = [...new Set(o.replied.map((r) => r.who))];
  const n = o.replied.length;
  const say = n
    ? `Today I replied to ${n} message${n === 1 ? "" : "s"} from ${people.length} ${people.length === 1 ? "person" : "people"}${people.length <= 4 ? ` — ${people.join(", ")}` : ""}.${o.failed.length ? ` ${o.failed.length} didn't go through.` : ""}`
    : `No messages needed a reply from me today.${o.failed.length ? ` ${o.failed.length} didn't go through.` : ""}`;
  return { kind: "replies", head: "TODAY'S REPLIES", accent: "#34d399", title: `${n} repl${n === 1 ? "y" : "ies"} today`, say,
    rows: [{ k: "Messages replied", v: String(n) }, { k: "People", v: String(people.length) }, ...(o.failed.length ? [{ k: "Didn't go through", v: String(o.failed.length) }] : [])],
    items: people.slice(0, 8) };
}
