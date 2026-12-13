import "server-only";
import { getDb } from "@/lib/db";
import { recordActivity } from "@/lib/activity/record";
import { completeWithFallback } from "@/lib/ai/complete";
import { getLiveBrain } from "@/lib/ai/brain";
import { agentConfigs } from "@/lib/ai/agent";
import { whatsappStatus, queueWhatsApp } from "@/lib/whatsapp/web";
import { asAdmin, portalConfigured, portalOverview, portalReply } from "@/lib/portal/service";
import { compassApi, compassCall } from "@/lib/tools/infinity-compass";
import { resolveIgCreds } from "@/lib/ev/instagram";
import { getGoogleAccessToken } from "@/lib/integrations/google";
import { groqSttAvailable } from "@/lib/voice/groq-stt";
import { localSttAvailable } from "@/lib/voice/local-stt";
import { quotationPdf } from "@/lib/robin/pdf";
import {
  addDays, repliesCard, briefCard, checkinText, dueJobs, healthCard, indianMobile, ist, milestoneText, paymentReminderText, renewalText, reportCard, reviewText,
  type Ask, type Card, type Check, type OpsState,
} from "./rules";

/**
 * JARVIS's business autopilot. The laptop orb calls tick() every few minutes:
 * - 08:55 health check · 09:00 morning brief · Monday 09:30 weekly report (cards the orb shows when you're there)
 * - 10:00–19:00, about hourly: payment reminders + maintenance renewals (they have amounts/dates → SEND / SKIP),
 *   follow-up check-ins, milestone updates and review requests (plain → sent by themselves). Each thing once, ever.
 */
const PROVIDER = "ops_state";
type Store = { state: OpsState; cards: Card[]; asks: Ask[]; log: { at: string; who: string; what: string }[] };

async function load(userId: string): Promise<Store> {
  const row = await getDb().integration.findUnique({ where: { userId_provider: { userId, provider: PROVIDER } }, select: { metadata: true } });
  const m = (row?.metadata as Partial<Store> | null) ?? {};
  return { state: { done: [], ...(m.state ?? {}) }, cards: m.cards ?? [], asks: m.asks ?? [], log: m.log ?? [] };
}
async function save(userId: string, s: Store) {
  const metadata = JSON.parse(JSON.stringify({ state: { ...s.state, done: s.state.done.slice(-800) }, cards: s.cards.slice(-10), asks: s.asks.slice(-60), log: s.log.slice(-100) }));
  await getDb().integration.upsert({ where: { userId_provider: { userId, provider: PROVIDER } }, create: { userId, provider: PROVIDER, status: "connected", metadata }, update: { metadata } });
}

const timed = async <T>(f: () => Promise<T>) => { const t = Date.now(); const v = await f(); return { v, ms: Date.now() - t }; };
const secs = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

/** Every part, green / red / amber, with what to do. */
export async function healthChecks(userId: string): Promise<Check[]> {
  const out: Check[] = [];
  const add = async (name: string, f: () => Promise<Check["ok"] | [Check["ok"], string]>, okNote = "OK") => {
    try { const r = await timed(f); const [ok, note] = Array.isArray(r.v) ? r.v : [r.v, okNote]; out.push({ name, ok, note: ok === true && note === "OK" ? `OK · ${secs(r.ms)}` : note }); }
    catch (e) { out.push({ name, ok: false, note: String((e as Error).message ?? e).slice(0, 120) }); }
  };
  await add("Brain", async () => {
    const pick = agentConfigs("jarvis", await getLiveBrain(userId).catch(() => null));
    if (!pick.configs.length) return [false, "no brain set up"];
    const r = await completeWithFallback(pick.configs, "Reply with exactly: OK", "ping", { maxTokens: 5, timeoutMs: 20_000 });
    return /ok/i.test(r) ? true : [null, "answered oddly"];
  });
  await add("Speech-to-text", async () => (localSttAvailable() ? [true, "OK · offline on the laptop"] : groqSttAvailable() ? [null, "online only (Groq) — offline model not installed"] : [false, "none set up"]));
  const wa = await whatsappStatus(userId).catch(() => null);
  await add("Laptop link", async () => (wa?.online ? true : [false, "the laptop isn't connected — start JARVIS there"]));
  await add("WhatsApp Web", async () => (!wa ? [false, "unknown"] : wa.loggedIn ? true : wa.needsQr ? [false, "needs a QR scan on the laptop"] : [false, "not open on the laptop"]));
  await add("Client Portal", async () => { if (!portalConfigured()) return [false, "not connected"]; await asAdmin((tx) => tx`select 1`); return true; });
  await add("Infinity Compass", async () => { if (!compassApi()) return [false, "keys missing in .env.local"]; await compassCall("GET", "revenue"); return true; });
  await add("Instagram", async () => ((await resolveIgCreds(userId).catch(() => null)) ? true : [null, "not connected"]));
  await add("Google (Calendar, Gmail)", async () => ((await getGoogleAccessToken(userId).catch(() => null)) ? true : [null, "not connected"]));
  await add("Quotation PDF", async () => {
    const b = await quotationPdf({ number: "TEST", createdAt: new Date(), validUntil: null, status: "draft", currency: "INR", businessName: "Test", clientName: null, address: null, phone: null, email: null,
      items: [{ service: "Test", description: null, quantity: 1, unitPrice: 1, amount: 1 }], subtotal: 1, discount: 0, taxPct: 0, taxAmount: 0, total: 1, paymentTerms: null, notes: null,
      company: { companyName: "Infinity Web & Apps", companyPhone: "", companyEmail: "", companyAddress: "" } });
    return b.length > 1000 ? true : [false, "PDF came out empty"];
  });
  await add("Google review link", async () => (process.env.GOOGLE_REVIEW_LINK?.trim() ? true : [null, "add GOOGLE_REVIEW_LINK to .env.local for review requests"]));
  return out;
}

type Inv = { id: string; number: string; amount: number; due: string; paid: number; project: string; project_id: string; client: string; owner: string | null; phone: string | null };
async function openInvoices(): Promise<Inv[]> {
  if (!portalConfigured()) return [];
  return asAdmin((tx) => tx<Inv[]>`
    select i.id, i.number, i.amount::float8 amount, i.due_date::text due, p.name project, p.id project_id, cp.business_name client, cp.owner_name owner, cp.phone,
      coalesce((select sum(x.amount) from payments x where x.invoice_id = i.id and x.status = 'confirmed'), 0)::float8 paid
    from invoices i join projects p on p.id = i.project_id join client_profiles cp on cp.id = p.client_id
    where i.status in ('issued', 'partially_paid') and i.due_date is not null and not p.is_sample`);
}

async function meetingsToday(userId: string): Promise<string[]> {
  const token = await getGoogleAccessToken(userId).catch(() => null);
  if (!token) return [];
  const n = ist();
  const url = new URL("https://www.googleapis.com/calendar/v3/calendars/primary/events");
  url.searchParams.set("singleEvents", "true"); url.searchParams.set("orderBy", "startTime");
  url.searchParams.set("timeMin", new Date(`${n.date}T00:00:00+05:30`).toISOString());
  url.searchParams.set("timeMax", new Date(`${n.date}T23:59:59+05:30`).toISOString());
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(12_000) }).catch(() => null);
  if (!r?.ok) return [];
  const j = (await r.json()) as { items?: { summary?: string; start?: { dateTime?: string } }[] };
  return (j.items ?? []).filter((e) => e.start?.dateTime).map((e) => `${new Date(e.start!.dateTime!).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" })} · ${e.summary ?? "Meeting"}`);
}

type Fu = { id: string; lead: string; due: string; info: { note?: string } | string };
type CLead = { id: string; name: string; stage: number; value: string | number; info: Record<string, unknown> | string; created_at: string; updated_at: string };
const infoOf = (i: unknown): Record<string, unknown> => { if (typeof i === "string") { try { return JSON.parse(i) ?? {}; } catch { return {}; } } return (i as Record<string, unknown>) ?? {}; };

export async function morningBrief(userId: string): Promise<Card> {
  const n = ist();
  const [meetings, fus, inv, desk] = await Promise.all([
    meetingsToday(userId),
    compassApi() ? compassCall<Fu[]>("GET", "followups").catch(() => []) : Promise.resolve([] as Fu[]),
    openInvoices().catch(() => []),
    getDb().integration.findUnique({ where: { userId_provider: { userId, provider: "reply_desk" } }, select: { metadata: true } }),
  ]);
  const due = inv.filter((i) => i.due <= addDays(n.date, 1) && i.amount - i.paid > 0.5);
  const since = Date.now() - 14 * 3_600_000;
  const replied = ((desk?.metadata as { drafts?: { auto?: boolean; at: string }[] } | null)?.drafts ?? []).filter((d) => d.auto && Date.parse(d.at) > since).length;
  return briefCard({ meetings, followups: fus.length, dueAmount: due.reduce((s, i) => s + (i.amount - i.paid), 0), dueClients: new Set(due.map((i) => i.client)).size, replied });
}

export async function weeklyReport(userId: string): Promise<Card> {
  const weekAgo = new Date(Date.now() - 7 * 86_400_000);
  const [leads, quotations, inv, collected] = await Promise.all([
    compassApi() ? compassCall<CLead[]>("GET", "leads").catch(() => []) : Promise.resolve([] as CLead[]),
    getDb().robinQuotation.count({ where: { userId, createdAt: { gte: weekAgo } } }),
    openInvoices().catch(() => []),
    portalConfigured() ? asAdmin((tx) => tx<{ s: number }[]>`select coalesce(sum(amount), 0)::float8 s from payments where status = 'confirmed' and coalesce(confirmed_at, created_at) >= ${weekAgo}`).then((r) => r[0]?.s ?? 0).catch(() => 0) : Promise.resolve(0),
  ]);
  const fresh = leads.filter((l) => Date.parse(l.created_at) >= weekAgo.getTime());
  const won = leads.filter((l) => l.stage === 10 && Date.parse(l.updated_at) >= weekAgo.getTime());
  return reportCard({ leads: fresh.length, quotations, won: won.length, wonValue: won.reduce((s, l) => s + (Number(l.value) || 0), 0), collected, owed: inv.reduce((s, i) => s + Math.max(0, i.amount - i.paid), 0) });
}

/** The hourly jobs. Returns new asks (need your yes) and what went out by itself. */
async function hourly(userId: string, st: Store) {
  const n = ist();
  const sent: string[] = [];
  const done = new Set(st.state.done);
  const mark = (k: string) => { done.add(k); st.state.done.push(k); };
  const ask = (key: string, head: string, title: string, who: string, to: string, text: string) => {
    if (done.has(key)) return; mark(key);
    st.asks.push({ id: key, head, title, who, to, text, at: new Date().toISOString(), status: "pending" });
  };
  const auto = async (key: string, who: string, to: string | null, text: string, portalProject?: string) => {
    if (done.has(key)) return; mark(key);
    try {
      if (to) await queueWhatsApp(userId, { to, text, name: who });
      if (portalProject) await portalReply(portalProject, text).catch(() => null);
      if (to || portalProject) { sent.push(`${who}: "${text.slice(0, 80)}…"`); st.log.push({ at: new Date().toISOString(), who, what: text }); }
    } catch (e) { console.warn(`[ops] couldn't send to ${who}:`, (e as Error).message); }
  };

  if (portalConfigured()) {
    // 1. payment reminders: the day before it's due, and 3 days after if still unpaid → SEND / SKIP
    for (const i of await openInvoices().catch(() => [])) {
      const bal = i.amount - i.paid, to = indianMobile(i.phone);
      if (bal < 1 || !to) continue;
      if (i.due === addDays(n.date, 1)) ask(`pay:${i.id}:before`, "PAYMENT REMINDER", `Invoice due tomorrow — ${i.client}`, i.client, to, paymentReminderText({ owner: i.owner, number: i.number, balance: bal, due: i.due, today: n.date }));
      else if (i.due === addDays(n.date, -3)) ask(`pay:${i.id}:after`, "PAYMENT REMINDER", `Invoice 3 days overdue — ${i.client}`, i.client, to, paymentReminderText({ owner: i.owner, number: i.number, balance: bal, due: i.due, today: n.date }));
    }
    // 2. milestones just completed → the client is told (WhatsApp + portal message) by itself
    const since = st.state.milestonesSince ?? new Date(Date.now() - 2 * 3_600_000).toISOString();
    const ms = await asAdmin((tx) => tx<{ id: string; title: string; project: string; owner: string | null; phone: string | null }[]>`
      select m.id, m.title, p.name project, cp.owner_name owner, cp.phone from milestones m join projects p on p.id = m.project_id join client_profiles cp on cp.id = p.client_id
      where m.status = 'completed' and m.completed_at > ${since} and not p.is_sample order by m.completed_at limit 10`).catch(() => []);
    st.state.milestonesSince = new Date().toISOString();
    for (const m of ms) await auto(`ms:${m.id}`, m.project, indianMobile(m.phone), milestoneText({ owner: m.owner, milestone: m.title, project: m.project }), m.project);
    // 3. Google review request 3–10 days after a project is completed (needs GOOGLE_REVIEW_LINK)
    const link = process.env.GOOGLE_REVIEW_LINK?.trim();
    if (link) {
      const doneP = await asAdmin((tx) => tx<{ id: string; client: string; owner: string | null; phone: string | null }[]>`
        select p.id, cp.business_name client, cp.owner_name owner, cp.phone from projects p join client_profiles cp on cp.id = p.client_id
        where p.completed_at between now() - interval '10 days' and now() - interval '3 days' and not p.is_sample`).catch(() => []);
      for (const p of doneP) await auto(`rev:${p.id}`, p.client, indianMobile(p.phone), reviewText({ owner: p.owner, link }));
    }
    // 4a. the 6 free months run from COMPLETION (not from when the project was created) — dates you set by hand stay
    await asAdmin((tx) => tx`
      update projects set free_maintenance_start_date = completed_at::date,
        free_maintenance_end_date = (completed_at::date + interval '6 months')::date
      where status = 'completed' and completed_at is not null and not coalesce(maintenance_dates_overridden, false) and not is_sample
        and (free_maintenance_start_date is distinct from completed_at::date or free_maintenance_end_date is distinct from (completed_at::date + interval '6 months')::date)`).catch((e) => console.warn("[ops] maintenance dates:", (e as Error).message));
    // 4. free maintenance (of a COMPLETED project) ending within 7 days → renewal message (has an amount) → your yes
    //    (SEND on the orb, or "yes" on the call JARVIS makes you about it)
    const ren = await asAdmin((tx) => tx<{ id: string; client: string; owner: string | null; phone: string | null; ends: string; fee: number | null }[]>`
      select p.id, cp.business_name client, cp.owner_name owner, cp.phone, p.free_maintenance_end_date::text ends, p.monthly_maintenance_fee::float8 fee
      from projects p join client_profiles cp on cp.id = p.client_id
      where p.status = 'completed' and p.free_maintenance_end_date between current_date and current_date + 7 and coalesce(p.maintenance_status, '') <> 'active'
        and not coalesce(p.maintenance_exempt, false) and not p.is_sample`).catch(() => []);
    for (const p of ren) {
      const to = indianMobile(p.phone);
      if (!to || done.has(`ren:${p.id}:${p.ends}`)) continue;
      const fee = p.fee && p.fee > 0 ? p.fee : 300;
      ask(`ren:${p.id}:${p.ends}`, "MAINTENANCE RENEWAL", `Free maintenance ends ${p.ends} — ${p.client}`, p.client, to, renewalText({ owner: p.owner, ends: p.ends, fee }));
      // …and JARVIS phones you about it (the alert call); a "yes" on that call sends it
      await recordActivity(userId, { category: "business", agent: "JARVIS", source: "autopilot", importance: 4, status: "info",
        action: `${p.client}'s free maintenance ends on ${p.ends}. Shall I send them the renewal at ₹${fee} a month? Say yes to send it, or no`,
        result: null }).catch(() => null);
    }
  }
  // 5. follow-up autopilot: today's Compass follow-ups get a check-in (at most 10 a day); no WhatsApp → suggest a call
  const callThem: string[] = [];
  if (compassApi()) {
    const [fus, leads] = await Promise.all([compassCall<Fu[]>("GET", "followups").catch(() => []), compassCall<CLead[]>("GET", "leads").catch(() => [])]);
    const byId = new Map(leads.map((l) => [l.id, l]));
    let today = st.state.done.filter((k) => k.startsWith(`fu:${n.date}:`)).length;
    for (const f of fus) {
      const l = byId.get(f.lead); if (!l) continue;
      const i = infoOf(l.info), to = indianMobile(String(i.whatsapp ?? i.phone ?? ""));
      const key = `fu:${n.date}:${f.id}`;
      if (done.has(key)) continue;
      if (!to) { mark(key); callThem.push(l.name); continue; }
      if (today >= 10) break;
      today++;
      await auto(key, l.name, to, checkinText({ name: l.name, note: typeof f.info === "string" ? null : f.info?.note }));
    }
  }
  return { sent, callThem };
}

/** The day's replies (21:00): counted from the reply desk, in India time. */
export async function dayReplies(userId: string, date: string): Promise<Card> {
  const desk = await getDb().integration.findUnique({ where: { userId_provider: { userId, provider: "reply_desk" } }, select: { metadata: true } });
  const today = ((desk?.metadata as { drafts?: { auto?: boolean; at: string; who: string; status: string }[] } | null)?.drafts ?? []).filter((d) => d.auto && ist(new Date(d.at)).date === date);
  return repliesCard({ replied: today.filter((d) => d.status === "sent"), failed: today.filter((d) => d.status === "failed") });
}

/** The laptop's regular check: run what's due, return cards to show and questions waiting for your yes. */
export async function opsTick(userId: string, now = new Date()) {
  const st = await load(userId);
  const due = dueJobs(st.state, now);
  const n = ist(now);
  if (due.health) { st.state.health = n.date; st.cards.push(healthCard(await healthChecks(userId))); }
  if (due.brief) { st.state.brief = n.date; st.cards.push(await morningBrief(userId)); }
  if (due.report) { st.state.report = n.date; st.cards.push(await weeklyReport(userId)); }
  if (due.hourly) {
    st.state.hourly = now.getTime();
    const r = await hourly(userId, st);
    if (r.sent.length || r.callThem.length) st.cards.push({ kind: "autopilot", head: "AUTOPILOT", accent: "#4dffa6", title: `Sent ${r.sent.length} update${r.sent.length === 1 ? "" : "s"}`,
      say: `${r.sent.length ? `I sent ${r.sent.length} update${r.sent.length === 1 ? "" : "s"} and check-ins.` : ""}${r.callThem.length ? ` ${r.callThem.slice(0, 3).join(", ")} ${r.callThem.length === 1 ? "has" : "have"} no WhatsApp — want me to call?` : ""}`.trim(),
      items: [...r.sent.slice(0, 6), ...r.callThem.slice(0, 3).map((c) => `Call: ${c} (no WhatsApp)`)] });
  }
  // overnight (01:00–09:00): fresh leads from Google Places into Compass, a few searches each time
  await import("@/lib/prospects/places").then((m) => m.placesTick(userId, now)).catch((e) => console.warn("[leads] places:", (e as Error).message));
  if (due.evening) { st.state.evening = n.date; st.cards.push(await dayReplies(userId, n.date)); }
  if (due.health || due.brief || due.report || due.hourly || due.evening) await save(userId, st);
  return { cards: st.cards, asks: st.asks.filter((a) => a.status === "pending") };
}

/** Cards shown → cleared. */
export async function cardsShown(userId: string, count: number) {
  const st = await load(userId);
  st.cards = st.cards.slice(count);
  await save(userId, st);
}

/** Your SEND / SKIP on a reminder or renewal. */
export async function answerAsk(userId: string, id: string, action: "send" | "skip") {
  const st = await load(userId);
  const a = st.asks.find((x) => x.id === id && x.status === "pending");
  if (!a) return { ok: false, note: "That one was already handled." };
  if (action === "skip") { a.status = "skipped"; await save(userId, st); return { ok: true, note: "Skipped." }; }
  const r = await queueWhatsApp(userId, { to: a.to, text: a.text, name: a.who });
  a.status = "sent"; st.log.push({ at: new Date().toISOString(), who: a.who, what: a.text });
  await save(userId, st);
  return { ok: true, note: r.loggedIn ? `Sent to ${a.who} on WhatsApp.` : `Queued for ${a.who} — it goes as soon as WhatsApp Web is linked.` };
}

/** Portal overview, re-exported for tools (keeps this module the one place the autopilot reads from). */
export { portalOverview };

/** Your answer on a call about renewals: "yes" sends every renewal that call asked about; "no" (or unclear) sends nothing. */
export async function renewalsAnsweredOnCall(userId: string, purpose: string, yes: boolean) {
  if (!yes) return 0;
  const st = await load(userId);
  let n = 0;
  for (const a of st.asks.filter((x) => x.status === "pending" && x.id.startsWith("ren:") && purpose.includes(x.who))) {
    const r = await answerAsk(userId, a.id, "send").catch(() => null);
    if (r?.ok) n++;
  }
  return n;
}
