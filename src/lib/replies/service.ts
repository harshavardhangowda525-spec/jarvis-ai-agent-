import "server-only";
import { getDb } from "@/lib/db";
import { completeWithFallback } from "@/lib/ai/complete";
import { getLiveBrain } from "@/lib/ai/brain";
import { agentConfigs } from "@/lib/ai/agent";
import { whatsappStatus, queueWhatsAppChat } from "@/lib/whatsapp/web";
import { portalConfigured, portalInbox, portalReply } from "@/lib/portal/service";
import { CLIENT_PRICES } from "@/lib/company/knowledge";
import { autoOk, draftKey, realIncoming, FRESH_MS, parsePlan, safeAck, busyNow, busyText, isAlert, type Draft, type Desk, type Plan } from "./rules";
import { buildBrief } from "./company";
import { portalPriceList } from "@/lib/portal/proposals";

/**
 * JARVIS's reply desk: new WhatsApp messages (read from WhatsApp Web on the laptop) and new client messages /
 * change requests in the Client Portal get a reply DRAFTED straight away. The orb shows each one when you're at
 * the laptop — "Ravi said …, I'll reply …, send?" — and it goes out on your yes. Nothing is sent without it.
 */
const PROVIDER = "reply_desk";

async function load(userId: string): Promise<Desk> {
  const row = await getDb().integration.findUnique({ where: { userId_provider: { userId, provider: PROVIDER } }, select: { metadata: true } });
  const m = (row?.metadata as Partial<Desk> | null) ?? {};
  return { ...m, drafts: m.drafts ?? [], seen: m.seen ?? [], portalSince: m.portalSince ?? new Date(Date.now() - 30 * 60_000).toISOString() };
}
async function save(userId: string, d: Desk) {
  const busyNoted = Object.fromEntries(Object.entries(d.busyNoted ?? {}).filter(([, t]) => Date.now() - t < 6 * 3600_000));
  const metadata = JSON.parse(JSON.stringify({ ...d, drafts: d.drafts.slice(-300), seen: d.seen.slice(-400), busyNoted })) as never;
  await getDb().integration.upsert({ where: { userId_provider: { userId, provider: PROVIDER } }, create: { userId, provider: PROVIDER, status: "connected", metadata }, update: { metadata } });
}

const SYSTEM = (brief: string) => `You handle incoming messages for the owner of Infinity Web & Apps and write replies AS the owner.

${brief}

Every ack and reply is in plain English only (never Hindi/Hinglish/Kannada), for family too.

For the message you're given, answer ONLY with JSON: {"kind": "...", "ack": "...", "reply": "..."}
- kind: "business" (a client, a lead, ANY business enquiry — and anyone NEW or UNKNOWN writing to the owner directly, even if they're not in any list: a stranger saying "Hello Harshavardhan, how are you?" or asking about a website is someone to answer, never to skip), "personal" (friends, family, personal chats) or "skip" ONLY for: OTPs, bank/delivery/automated alerts, promotions, obvious spam or scams, group-chat chatter, and messages that are just "ok"/"thanks"/an emoji with nothing to answer.
- Never skip or refuse someone because they aren't a known client or lead — every real person who writes to the owner directly gets a polite, warm reply. A greeting from someone new: greet them back by name if given and ask how you can help. Someone asking about websites/apps/services: answer from the brief (what we do, established prices) and invite them to share details or book a call.
- ack: for business only — a short, warm acknowledgement that can go out instantly with nobody checking it: NO prices, numbers, dates, deadlines, discounts or promises (e.g. "Thanks for reaching out! Noted — I'll get back to you with the details shortly."). Empty for personal/skip.
- reply: the full proper answer if the message needs more than an acknowledgement (prices from the brief, next steps, questions back); empty if the ack already covers it. For personal messages, a natural reply in the owner's voice.
Never invent anything that isn't in the brief or the message.

When the conversation so far is given, your reply is the NEXT message in that same chat:
- Continue it naturally, in the same tone and topic. Use what was already said — names, the project, what was promised, what they asked earlier.
- Never restart it: no "Hi, who is this?", "May I know who's speaking?", "What is this regarding?" or a fresh introduction when the chat already shows who they are and what it's about.
- Don't repeat something the owner already told them. If they're answering a question the owner asked, acknowledge their answer and move to the next step.
- Only ask who they are / what it's about when there are no earlier messages AND their message doesn't say.`;

async function rules(userId: string): Promise<string[]> {
  const row = await getDb().integration.findUnique({ where: { userId_provider: { userId, provider: "reply_rules" } }, select: { metadata: true } });
  return ((row?.metadata as { rules?: string[] } | null)?.rules ?? []).slice(0, 50);
}

async function plan(userId: string, brief: string, who: string, where: string, text: string, portal: boolean, history = ""): Promise<Plan> {
  const pick = agentConfigs("jarvis", await getLiveBrain(userId).catch(() => null));
  if (!pick.configs.length) return { kind: "skip", ack: null, reply: null };
  // background work: on the PC bridges it takes the "build" lane, so your own chat with JARVIS always has a free slot
  pick.configs = pick.configs.map((c) => ({ ...c, headers: { ...(c.headers ?? {}), "x-jarvis-lane": "build" } }));
  const out = await completeWithFallback(pick.configs, SYSTEM(brief), `From: ${who} (${where})${portal ? " — a client in our Client Portal" : ""}\n${history ? `The conversation so far (oldest first) — your reply CONTINUES it:\n${history}\n\n` : "No earlier messages in this chat.\n\n"}Their new message:\n${text.slice(0, 2000)}`, { maxTokens: 500, timeoutMs: 25_000 }).catch(() => null);
  const p = parsePlan(out);
  return portal && p.kind !== "business" ? { ...p, kind: "business" } : p;
}

/** Send it; WhatsApp returns the job id (to confirm later that WhatsApp really delivered it). */
async function deliver(userId: string, kind: Draft["kind"], target: string, text: string): Promise<string | undefined> {
  if (kind === "whatsapp") return (await queueWhatsAppChat(userId, { chat: target, text })).job.id;
  await portalReply(target, text);
  return undefined;
}

/** Pick up new messages and draft replies — one run at a time, so nothing is ever answered twice. */
export async function refreshDesk(userId: string): Promise<Awaited<ReturnType<typeof refreshOnce>>> {
  const g = globalThis as unknown as { __deskRun?: Promise<unknown> };
  const run = (g.__deskRun ?? Promise.resolve()).catch(() => {}).then(() => refreshOnce(userId));
  g.__deskRun = run;
  return run;
}

async function refreshOnce(userId: string) {
  const d = await load(userId);
  const fresh: { key: string; kind: Draft["kind"]; who: string; where: string; target: string; text: string; history?: { me: boolean; text: string }[] }[] = [];
  const wa = await whatsappStatus(userId).catch(() => null);
  // what WhatsApp really did with what we queued: delivered → confirmed; failed → failed (and you're told)
  let changed = false;
  for (const x of d.drafts) {
    if (!x.jobId || x.confirmed || x.status !== "sent") continue;
    const r = wa?.sent.find((s) => s.id === x.jobId);
    if (!r) continue;
    if (r.ok) x.confirmed = true; else { x.status = "failed"; x.error = r.error; }
    changed = true;
  }
  const ours = d.drafts.filter((x) => x.kind === "whatsapp" && x.status === "sent").map((x) => ({ chat: x.target, text: x.reply }));
  for (const m of [...(wa?.inbox ?? [])].reverse()) {
    // only messages that just arrived: anything older was already dealt with (or you answered it yourself)
    if (!(Date.now() - Date.parse(m.at) < FRESH_MS) || !realIncoming(m, ours, d.busyText)) continue;
    // one key per message (its arrival time included): a repeated "hello" on another day is answered again
    const key = draftKey("whatsapp", m.chat, `${m.text}|${m.at.slice(0, 16)}`);
    if (!d.seen.includes(key)) fresh.push({ key, kind: "whatsapp", who: m.chat, where: "WhatsApp", target: m.chat, text: m.text, history: m.history });
  }
  // the portal is checked every 8 s
  const g = globalThis as unknown as { __deskPortalAt?: number };
  if (portalConfigured() && Date.now() - (g.__deskPortalAt ?? 0) > 8_000) {
    g.__deskPortalAt = Date.now();
    const since = new Date(d.portalSince);
    const events = await portalInbox(new Date(since.getTime() - 60_000)).catch(() => []);
    for (const e of events) {
      if (e.kind !== "message" && e.kind !== "request") continue;
      const key = draftKey("portal", e.ref, "");
      if (!d.seen.includes(key)) fresh.push({ key, kind: "portal", who: e.client, where: `Client Portal · ${e.project || e.client}${e.kind === "request" ? " · change request" : ""}`, target: e.project || e.client, text: e.text });
    }
    d.portalSince = new Date().toISOString();
  }
  // busy / away: everyone (clients AND family) gets the busy note at once — fixed text, no drafting, so it's seconds
  const noted = new Set<string>();
  const busy = busyNow(d);
  // back from busy: what was drafted meanwhile goes out now if it's recent and safe; older ones are just dropped
  if (!busy && d.autoSend !== false) for (const x of d.drafts) {
    if (x.status !== "pending" || !x.held) continue;
    x.held = false; changed = true;
    if (Date.now() - Date.parse(x.at) > 30 * 60_000) { x.status = "skipped"; continue; }
    if (!autoOk(x.reply, !!x.personal)) continue; // a price/date reply still waits for your yes
    try { x.jobId = await deliver(userId, x.kind, x.target, x.reply); x.status = "sent"; x.auto = true; x.reported = false; x.confirmed = !x.jobId; }
    catch (e) { console.warn(`[replies] couldn't send the held reply to ${x.who}:`, (e as Error).message); }
  }
  if (fresh.length && busy) {
    d.busyNoted ??= {};
    for (const f of fresh) {
      if (isAlert(f.who, f.text)) continue;
      const k = `${f.kind}:${f.target}`;
      if (Date.now() - (d.busyNoted[k] ?? 0) < 2 * 3600_000) { noted.add(f.key); continue; }
      const text = busyText(d.busyText);
      try {
        const jobId = await deliver(userId, f.kind, f.target, text);
        d.busyNoted[k] = Date.now(); noted.add(f.key);
        d.drafts.push({ id: `${f.key}:busy`, kind: f.kind, who: f.who, where: f.where, target: f.target, incoming: f.text.slice(0, 1000), reply: text, at: new Date().toISOString(), status: "sent", auto: true, reported: false, jobId, confirmed: !jobId });
      } catch (e) { console.warn(`[replies] couldn't send the busy note to ${f.who}:`, (e as Error).message); }
    }
    changed = true;
  }
  let made = 0;
  if (fresh.length) {
    const [extra, prices] = await Promise.all([rules(userId), portalConfigured() ? portalPriceList().catch(() => []) : Promise.resolve([])]);
    // amounts a reply may name without your yes: your portal price list + the handbook's established prices
    const known = [...prices.flatMap((p) => [p.min_price, p.max_price]).filter((n) => n != null).map(Number), ...CLIENT_PRICES.map((p) => p.amount)];
    const brief = buildBrief(extra, prices.map((p) => ({ category: p.category, name: p.name, min: p.min_price == null ? null : Number(p.min_price), max: p.max_price == null ? null : Number(p.max_price) })));
    for (const f of fresh) {
      if (made >= 5) break;
      d.seen.push(f.key);
      made++;
      const p = await plan(userId, brief, f.who, f.where, f.text, f.kind === "portal", chatHistory(f.history, d.drafts.filter((x) => x.target === f.target && x.kind === f.kind)));
      if (p.kind === "skip") continue;
      const at = new Date().toISOString();
      // business: a safe acknowledgement goes out instantly; the full answer (if any) waits for your yes
      let acked = false;
      if (p.kind === "business" && safeAck(p.ack) && !noted.has(f.key) && !busy && !(d.autoSend !== false && autoOk(p.reply || p.ack, false, known))) {
        try {
          const jobId = await deliver(userId, f.kind, f.target, p.ack!);
          d.drafts.push({ id: `${f.key}:ack`, kind: f.kind, who: f.who, where: f.where, target: f.target, incoming: f.text.slice(0, 1000), reply: p.ack!, at, status: "sent", auto: true, reported: false, jobId, confirmed: !jobId });
          acked = true;
        } catch (e) { console.warn(`[replies] couldn't send the instant reply to ${f.who}:`, (e as Error).message); }
      }
      // auto-send (default): the full reply goes out now with no approval — family and clients alike —
      // unless it names a price that isn't on your list, a discount, a date or a deadline (then it waits for your yes)
      const reply = p.reply || p.ack;
      if (!busy && d.autoSend !== false && reply && autoOk(reply, p.kind === "personal", known)) {
        try {
          const jobId = await deliver(userId, f.kind, f.target, reply);
          d.drafts.push({ id: `${f.key}:auto`, kind: f.kind, who: f.who, where: f.where, target: f.target, incoming: f.text.slice(0, 1000), reply, at, status: "sent", auto: true, reported: false, jobId, confirmed: !jobId });
          continue;
        } catch (e) { console.warn(`[replies] couldn't auto-send to ${f.who}:`, (e as Error).message); }
      }
      const full = p.reply && p.reply !== p.ack ? p.reply : acked || noted.has(f.key) ? null : p.ack;
      // busy: nothing asks you for permission — the draft waits and is asked once you're back
      if (full) d.drafts.push({ id: f.key, kind: f.kind, who: f.who, where: f.where, target: f.target, incoming: f.text.slice(0, 1000), reply: full, at, status: "pending", personal: p.kind === "personal", ...(busy ? { held: true } : {}) });
    }
  }
  if (fresh.length || changed) await save(userId, d);
  return {
    pending: d.drafts.filter((x) => x.status === "pending" && !(busy && x.held)),
    autoSent: d.drafts.filter((x) => x.auto && !x.reported && x.status === "sent" && x.confirmed),
    failed: d.drafts.filter((x) => !x.reported && x.status === "failed"),
  };
}

/** You replied to these WhatsApp chats yourself: drop the replies JARVIS was waiting to ask you about. */
export async function youReplied(userId: string, chats: string[]) {
  const d = await load(userId);
  let n = 0;
  for (const x of d.drafts) if (x.kind === "whatsapp" && x.status === "pending" && chats.includes(x.target)) { x.status = "skipped"; n++; }
  if (n) await save(userId, d);
  return n;
}

/** You've seen the "while you were away" notice. */
export async function markReported(userId: string, ids: string[]) {
  const d = await load(userId);
  for (const x of d.drafts) if (ids.includes(x.id)) x.reported = true;
  await save(userId, d);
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
    // keep the text that really went out (you may have edited it), so it's recognised when it shows in the chat list
    x.reply = reply; x.status = "sent"; x.jobId = r.job.id; x.confirmed = false; await save(userId, d);
    return { ok: true, note: r.loggedIn ? `Sending to ${x.who} on WhatsApp now — I'll tell you if it doesn't go through.` : `Queued — it goes to ${x.who} as soon as WhatsApp Web is linked.` };
  }
  const r = await portalReply(x.target, reply);
  x.status = "sent"; await save(userId, d);
  return { ok: true, note: `Replied to ${r.client} in the portal${r.notified ? " (they're notified)" : ""}.` };
}

/** The orb tells JARVIS whether you're at the laptop (written only when it changes, or every minute). */
// what was last written, so an unchanged "here / away" costs no database read (the orb reports it every check)
const presenceSeen = new Map<string, { away: boolean; at: number }>();
export async function setPresence(userId: string, idleSec: number) {
  const away = idleSec >= 60;
  const last = presenceSeen.get(userId);
  if (last && last.away === away && Date.now() - last.at < 60_000) return;
  presenceSeen.set(userId, { away, at: Date.now() });
  const d = await load(userId);
  const awaySince = away ? (d.awaySince ?? new Date(Date.now() - idleSec * 1000).toISOString()) : null;
  const stale = !d.presenceAt || Date.now() - Date.parse(d.presenceAt) > 60_000;
  if (awaySince === (d.awaySince ?? null) && !stale) return;
  d.awaySince = awaySince; d.presenceAt = new Date().toISOString();
  await save(userId, d);
}

/** "Jarvis, I'm busy" / "I'm back" / "set my busy message to …". */
export async function setBusy(userId: string, o: { on?: boolean; text?: string | null; auto?: boolean }) {
  const d = await load(userId);
  if (o.on !== undefined) d.busyManual = o.on;
  if (o.text !== undefined) d.busyText = o.text?.trim() || undefined;
  if (o.on === false) d.busyNoted = {};
  if (o.auto !== undefined) d.autoSend = o.auto;
  await save(userId, d);
  return { busy: busyNow(d), manual: !!d.busyManual, text: busyText(d.busyText), autoSend: d.autoSend !== false };
}

/**
 * The chat so far, for the reply writer: what the laptop read from WhatsApp (both sides), else what JARVIS
 * itself saw and sent in this chat. Oldest first, last ~14 lines. Pure.
 */
export function chatHistory(read: { me: boolean; text: string }[] | undefined, mine: Pick<Draft, "incoming" | "reply" | "status">[]): string {
  const lines = read?.length
    ? read.map((m) => `${m.me ? "Owner" : "Them"}: ${m.text}`)
    : mine.slice(-7).flatMap((x) => [`Them: ${x.incoming}`, ...(x.status === "sent" ? [`Owner: ${x.reply}`] : [])]);
  return lines.slice(-14).map((l) => l.replace(/\s+/g, " ").slice(0, 400)).join("\n");
}

/** Clients asking about prices / a quote since `since` (WhatsApp or the portal) — worth a phone call. */
export const PRICE_ASK = /\b(price|pricing|prices|cost|costs|quote|quotation|estimate|how much|rate|rates|charges?|budget|package|fees?|rs\.?|inr)\b|₹/i;
export async function pricingAsks(userId: string, since: Date) {
  const d = await load(userId);
  return d.drafts.filter((x) => Date.parse(x.at) > since.getTime() && !x.id.endsWith(":busy") && PRICE_ASK.test(x.incoming))
    .slice(-5).map((x) => ({ id: x.id, who: x.who, where: x.where, text: x.incoming.slice(0, 120) }));
}

/** Replies waiting for your yes (newest first), for the dashboard's WhatsApp desk. */
export async function pendingDrafts(userId: string, take = 3) {
  const d = await load(userId);
  return d.drafts.filter((x) => x.status === "pending").slice(-take).reverse()
    .map((x) => ({ id: x.id, who: x.who, where: x.where, incoming: x.incoming.slice(0, 200), reply: x.reply.slice(0, 400) }));
}
