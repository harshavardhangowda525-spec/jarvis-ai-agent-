import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { getDb } from "@/lib/db";
import { env } from "@/lib/env";
import { recordActivity } from "@/lib/activity/record";
import { publicBase } from "@/lib/public-url";
import { completeWithFallback } from "@/lib/ai/complete";
import { getLiveBrain } from "@/lib/ai/brain";
import { agentConfigs } from "@/lib/ai/agent";

/**
 * Real phone calls through Sarvam's voice agent (Samvaad): JARVIS's own phone
 * number rings you ("Jarvis, call me") or a business you asked it to call
 * ("call the nearest café and order a cappuccino").
 *
 * Settings (.env.local):
 *   SARVAM_AGENT_API_KEY (or a SARVAM_API_KEY that starts with sk_samvaad), SARVAM_ORG_ID, SARVAM_WORKSPACE_ID,
 *   SARVAM_APP_ID, SARVAM_APP_VERSION, SARVAM_CONNECTION_ID, SARVAM_AGENT_PHONE_NUMBER,
 *   JARVIS_OWNER_PHONE (your number; ICOS_MY_PHONE also works).
 * Sarvam reports the result of each call to /api/webhooks/sarvam-call with a one-time code.
 */
const db = () => getDb();
const API = "https://apps.sarvam.ai/api/outbounds/v1";
export class CallError extends Error {}

const v = (k: string) => (process.env[k] ?? "").trim();
export function agentKey(): string {
  const own = v("SARVAM_AGENT_API_KEY");
  if (own) return own;
  const main = v("SARVAM_API_KEY");
  return main.startsWith("sk_samvaad") ? main : "";
}

/** +91XXXXXXXXXX from anything a person types ("+91<63604 71652>", "063604-71652", "6360471652"). Pure (tested). */
export function e164(raw: string | null | undefined, country = "91"): string | null {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  let d = s.replace(/[^\d]/g, "");
  if (s.trim().startsWith("+")) return d.length >= 8 && d.length <= 15 ? `+${d}` : null;
  if (d.startsWith("00")) d = d.slice(2);
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  if (d.length === 10) return `+${country}${d}`;
  if (d.length >= 11 && d.length <= 15) return `+${d}`;
  return null;
}

export async function ownerFirstName(userId: string): Promise<string> {
  const p = await getDb().profile.findUnique({ where: { userId }, select: { displayName: true } }).catch(() => null);
  return p?.displayName?.split(/\s+/)[0] || "boss";
}
export function ownerPhone(): string | null { return e164(v("JARVIS_OWNER_PHONE") || v("ICOS_MY_PHONE")); }

export function callsConfigured(restaurant = false): { ok: true } | { ok: false; missing: string[] } {
  const missing = [
    !agentKey() && "SARVAM_AGENT_API_KEY",
    ...["SARVAM_ORG_ID", "SARVAM_WORKSPACE_ID", ...(restaurant ? [] : ["SARVAM_APP_ID", "SARVAM_APP_VERSION"]), "SARVAM_CONNECTION_ID", "SARVAM_AGENT_PHONE_NUMBER"].filter((k) => !v(k)),
  ].filter(Boolean) as string[];
  return missing.length ? { ok: false, missing } : { ok: true };
}

const hash = (t: string) => createHash("sha256").update(t).digest("hex");

/** What the agent says first. Always says it's an AI assistant. Pure (tested). */
export function opener(kind: "me" | "alert" | "business", o: { ownerName: string; purpose: string; toName?: string | null }): string {
  const purpose = o.purpose.trim().replace(/[.!?]+$/, "");
  if (kind !== "business") return `Hi ${o.ownerName}, it's JARVIS. ${purpose ? `I'm calling about ${purpose}.` : "This is your test call — I can hear you."}`;
  return `Hello${o.toName ? `, am I speaking with ${o.toName}` : ""}? I'm JARVIS, ${o.ownerName}'s AI personal assistant. ${purpose.charAt(0).toUpperCase()}${purpose.slice(1)}.`;
}

export type Order = { item: string; quantity?: string | null; notes?: string | null };
/** A phone number read out digit by digit ("6 3 6 0 4, 7 1 6 5 2"). Pure (tested). */
export function spokenNumber(n: string | null | undefined): string {
  const d = String(n ?? "").replace(/^\+91/, "").replace(/\D/g, "");
  if (!d) return "";
  const half = d.length === 10 ? [d.slice(0, 5), d.slice(5)] : [d];
  return half.map((p) => p.split("").join(" ")).join(", ");
}
const what = (o: Order) => `${o.quantity?.trim() || "one"} ${o.item.trim()}`.replace(/\s+/g, " ");

/** The first thing the agent says when it calls to order. Pure (tested). */
export function orderOpener(o: { ownerName: string; toName?: string | null; order: Order }): string {
  return `Hello${o.toName ? `, am I speaking with ${o.toName}` : ""}? Hi, I'm JARVIS, ${o.ownerName}'s AI personal assistant. I'd like to order ${what(o.order)} — is that available?`;
}

/** The agent's step-by-step ordering script (sent as {{task}}). Pure (tested). */
export function orderScript(o: { ownerName: string; toName?: string | null; order: Order; payTo?: string | null }): string {
  const item = what(o.order);
  const num = spokenNumber(o.payTo);
  return [
    `You are JARVIS, ${o.ownerName}'s AI personal assistant, phoning ${o.toName || "a business"} to order ${item}${o.order.notes ? ` (${o.order.notes})` : ""}. Be warm, polite and brief; reply in whatever language they use.`,
    `1. You've already asked if they have ${o.order.item}. Wait for the answer.`,
    `2. If it's available: "Great, I'd like to place an order for ${item}. How much will that be in total?" Note the price.`,
    num
      ? `3. Payment: "Could you please send your payment QR code or UPI ID on WhatsApp to ${num}? ${o.ownerName} will pay you right away." Repeat the number slowly if they ask.`
      : `3. Payment: "Could you tell me your UPI ID? I'll pass it to ${o.ownerName} to pay you right away."`,
    `4. Ask when it'll be ready, and confirm the order is under the name ${o.ownerName}.`,
    `5. Read the order back (item, quantity, price, time), thank them and end the call.`,
    `If it isn't available: ask what similar they have and the price, but don't order anything else — say ${o.ownerName} will get back to them.`,
    `Never give card or bank details and never pay on the call. If they ask whether you're a real person, say you're an AI assistant calling for ${o.ownerName}.`,
  ].join("\n");
}

/** Names from Sarvam's "Agent variables '{'task', 'x'}' not found" error. Pure (tested). */
export function unknownVariables(details: string | null | undefined): string[] {
  const m = /Agent variables '\{(.+?)\}' not found/i.exec(String(details ?? ""));
  return m ? [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : [];
}

/**
 * Which Sarvam agent makes this call. Calls to YOU ("call me", alerts) use SARVAM_ME_APP_ID /
 * SARVAM_ME_APP_VERSION when set (your own "calls me" agent); everything else, and anything
 * without them, uses SARVAM_APP_ID / SARVAM_APP_VERSION. Pure (tested).
 */
export function agentApp(kind: "me" | "alert" | "business", e: NodeJS.ProcessEnv = process.env): { app_id: string; app_version: number } {
  const g = (k: string) => (e[k] ?? "").trim();
  // every call to YOU (alerts, Zepto arrival, renewal approvals, "call me") → always your "JARVIS calls me" agent
  if (kind !== "business") return CALL_ME_AGENT;
  return { app_id: g("SARVAM_APP_ID"), app_version: Number(g("SARVAM_APP_VERSION")) || 1 };
}
/** Your "JARVIS calls me" agent (says {{task}} and waits for your answer) — fixed, so a stale setting can't swap it. */
export const CALL_ME_AGENT = { app_id: "Conversatio-6c64dd55-51e6", app_version: 3 };

/** Your Sarvam ordering agent — used for every order call (and restaurant table calls). */
export const ORDER_AGENT = { app_id: "Conversatio-a91caafa-adee", app_version: 4 };
/** Which agent places orders: SARVAM_ORDER_APP_ID/VERSION (or the older SARVAM_RESTAURANT_*) if set, else ORDER_AGENT. Pure (tested). */
export function orderApp(e: NodeJS.ProcessEnv = process.env): { app_id: string; app_version: number } {
  const g = (k: string) => (e[k] ?? "").trim();
  const id = g("SARVAM_ORDER_APP_ID") || g("SARVAM_RESTAURANT_APP_ID");
  const ver = Number(g("SARVAM_ORDER_APP_VERSION") || g("SARVAM_RESTAURANT_APP_VERSION"));
  // no (valid) version set → 4, never Sarvam's version 1
  const version = Number.isSafeInteger(ver) && ver >= 1 ? ver : ORDER_AGENT.app_version;
  return { app_id: id || ORDER_AGENT.app_id, app_version: version };
}

/** Place a call now. Returns the call record. */
export async function placeCall(userId: string, i: { kind: "me" | "alert" | "business"; to: string; toName?: string | null; purpose: string; ownerName: string; language?: string; restaurant?: boolean; order?: Order | null }) {
  // placing an order (or a restaurant table call) → ONLY the ordering agent
  // every call to a business (orders, tables, enquiries) → ONLY your ordering agent, never Sarvam's default
  const ordering = i.kind === "business";
  const app = ordering ? orderApp() : agentApp(i.kind);
  console.info(`[calls] Sarvam agent ${app.app_id} version ${app.app_version} (${i.kind})`);
  const cfg = callsConfigured(ordering);
  if (!cfg.ok) throw new CallError(`Phone calls aren't set up yet — add ${cfg.missing.join(", ")} to .env.local (npm run set-key).`);
  const to = e164(i.to);
  if (!to) throw new CallError("That doesn't look like a phone number.");
  if (i.kind === "business") {
    // never more than 5 business calls an hour (a safety net against loops)
    const recent = await db().agentCall.count({ where: { userId, kind: "business", createdAt: { gte: new Date(Date.now() - 3600_000) } } });
    if (recent >= 5) throw new CallError("I've already made 5 calls in the last hour — let's wait a bit before the next one.");
  }
  const order = i.kind === "business" && i.order?.item?.trim() ? i.order : null;
  const token = randomBytes(24).toString("base64url");
  const data = { userId, kind: i.kind, toNumber: to, toName: i.toName ?? null, purpose: i.purpose.slice(0, 500), tokenHash: hash(token) };
  const call = i.kind !== "business" ? await db().agentCall.create({ data }) : await db().$transaction(async tx => {
    const duplicate = await tx.agentCall.findFirst({ where: { userId, kind: "business", toNumber: to,
      createdAt: { gte: new Date(Date.now() - 120000) } }, select: { id: true } });
    if (duplicate) throw new CallError("Already attempted this number in the last two minutes. Check call results first.");
    return tx.agentCall.create({ data });
  }, { isolationLevel: "Serializable" });
  // Sarvam reports the result to a public https address. On the laptop (localhost) that's the Vercel
  // copy of JARVIS (same database) — without it the call stayed "ringing" forever.
  const base = (env.appUrl.startsWith("https://") && !/localhost|127\.0\.0\.1/.test(env.appUrl) ? env.appUrl.replace(/\/$/, "") : "") || (await publicBase(userId).catch(() => null)) || "";
  const body = {
    app_config: {
      ...app,
      connection_config: { connection_id: v("SARVAM_CONNECTION_ID"), agent_phone_number: e164(v("SARVAM_AGENT_PHONE_NUMBER")) ?? v("SARVAM_AGENT_PHONE_NUMBER") },
      // your Sarvam agent can use these in its prompt: {{task}}, {{caller_for}}, {{call_kind}}, {{business_name}}
      agent_variables: {
        task: order ? orderScript({ ownerName: i.ownerName, toName: i.toName, order, payTo: ownerPhone() }) : i.purpose + (i.restaurant ? " Never accept charges, deposits, penalties or binding terms. Ask for details and stop if required." : ""),
        caller_for: i.ownerName, call_kind: order ? "order" : i.kind, business_name: i.toName ?? "",
        ...(order ? { order_item: what(order), pay_to_whatsapp: ownerPhone() ?? "" } : {}),
      },
      // calls to you always start in English
      app_overrides: { initial_bot_message: order ? orderOpener({ ownerName: i.ownerName, toName: i.toName, order }) : opener(i.kind, i), ...(i.kind !== "business" ? { initial_language_name: "English" } : i.language ? { initial_language_name: i.language } : {}) },
    },
    user_config: { user_phone_number: to },
    ...(base ? { webhook_config: { url: `${base}/api/webhooks/sarvam-call?c=${call.id}&t=${token}`, metadata: { call_id: call.id } } } : {}),
  };
  const url = `${API}/orgs/${encodeURIComponent(v("SARVAM_ORG_ID"))}/workspaces/${encodeURIComponent(v("SARVAM_WORKSPACE_ID"))}/outbounds`;
  const send = () => fetch(url, { method: "POST", headers: { "X-API-Key": agentKey(), "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
  let res: Response;
  let j: { attempt_id?: string; error?: { message?: string; data?: { details?: string } }; detail?: unknown } = {};
  try {
    res = await send();
    j = (await res.json().catch(() => ({}))) as typeof j;
    // Sarvam refuses variables your agent doesn't define — drop exactly those and try once more
    const unknown = res.status === 422 ? unknownVariables(j.error?.data?.details) : [];
    if (unknown.length && !(i.restaurant && unknown.includes("task"))) {
      const vars = body.app_config.agent_variables as Record<string, unknown>;
      for (const k of unknown) delete vars[k];
      if (!Object.keys(vars).length) delete (body.app_config as { agent_variables?: unknown }).agent_variables;
      res = await send();
      j = (await res.json().catch(() => ({}))) as typeof j;
    }
  } catch {
    await db().agentCall.updateMany({ where: { id: call.id, finishedAt: null }, data: { status: "failed", failure: "Sarvam was unreachable.", finishedAt: new Date() } });
    throw new CallError("I couldn't reach Sarvam to place the call — check the internet connection.");
  }
  if (!res.ok || !j.attempt_id) {
    const why = j.error?.data?.details || j.error?.message || `HTTP ${res.status}`;
    await db().agentCall.updateMany({ where: { id: call.id, finishedAt: null }, data: { status: "failed", failure: String(why).slice(0, 300), finishedAt: new Date() } });
    throw new CallError(res.status === 401 || res.status === 403 ? "Sarvam refused the call — the voice-agent API key looks wrong." : `Sarvam couldn't place the call: ${String(why).slice(0, 160)}`);
  }
  await db().agentCall.updateMany({ where: { id: call.id, finishedAt: null }, data: { attemptId: j.attempt_id, status: "ringing" } });
  const placed = await db().agentCall.findUniqueOrThrow({ where: { id: call.id } });
  void recordActivity(userId, { category: "communication", agent: "JARVIS", source: "calls", action: i.kind !== "business" ? "Called you" : `Called ${i.toName || to}`, result: `[Sarvam agent ${app.app_id} v${app.app_version}] ${i.purpose}`.slice(0, 260), status: "info" });
  return placed;
}

type Payload = {
  attempt_id?: string; status?: string; duration?: number | null; failure_reason?: string | null;
  final_agent_variables?: Record<string, unknown> | null; interaction_transcript?: { role: string; en_text: string }[] | null;
};

/** Sarvam's result for one call. Only accepted with that call's one-time code. */
export async function recordResult(callId: string, token: string, p: Payload) {
  const call = await db().agentCall.findUnique({ where: { id: callId } });
  if (!call || call.tokenHash !== hash(token)) return false;
  if (call.attemptId && p.attempt_id && call.attemptId !== p.attempt_id) return false;
  const status = ["connected", "no_answer", "busy", "failed"].includes(String(p.status)) ? String(p.status) : "failed";
  const saved = await db().agentCall.updateMany({
    where: { id: call.id, finishedAt: null, ...(p.attempt_id ? { OR: [{ attemptId: null }, { attemptId: p.attempt_id }] } : {}) },
    data: {
      attemptId: p.attempt_id || call.attemptId, status, durationSec: typeof p.duration === "number" ? p.duration : null, failure: p.failure_reason ? String(p.failure_reason).slice(0, 300) : null,
      transcript: Array.isArray(p.interaction_transcript) ? p.interaction_transcript.slice(0, 200).map((t) => ({ role: String(t.role), en_text: String(t.en_text).slice(0, 1000) })) : undefined,
      variables: p.final_agent_variables && typeof p.final_agent_variables === "object" ? (p.final_agent_variables as object) : undefined,
      finishedAt: new Date(),
    },
  });
  if (!saved.count) return false;
  // a call that asked you about maintenance renewals: your "yes" on the call sends them
  if (status === "connected" && call.kind !== "business" && /renewal/i.test(call.purpose)) {
    const yes = saidYes(p.interaction_transcript);
    void import("@/lib/ops/service").then((m) => m.renewalsAnsweredOnCall(call.userId, call.purpose, yes))
      .then((n) => { if (n) void recordActivity(call.userId, { category: "communication", agent: "JARVIS", source: "calls", action: `You said yes on the call — sent ${n} maintenance renewal${n === 1 ? "" : "s"}`, result: null, status: "success" }); })
      .catch((e) => console.warn("[calls] renewal answer:", (e as Error).message));
  }
  const who = call.kind !== "business" ? "you" : call.toName || call.toNumber;
  const report = status === "connected" ? await callReport(call.userId, call.purpose, p).catch(() => null) : null;
  if (report) await db().agentCall.update({ where: { id: call.id }, data: { variables: { ...((p.final_agent_variables as object) ?? {}), report } } }).catch(() => {});
  void recordActivity(call.userId, {
    category: "communication", agent: "JARVIS", source: "calls",
    action: status === "connected" ? `Call with ${who} finished` : `Call to ${who}: ${status.replace("_", " ")}`,
    result: status === "connected" ? (report ? report.slice(0, 900) : `${Math.round(p.duration ?? 0)}s — ${call.purpose.slice(0, 150)}`) : p.failure_reason ?? null,
    status: status === "connected" ? "success" : "failed",
  });
  return true;
}

/**
 * Did you say yes on the call? Only YOUR turns count; any "no / don't / wait / later / skip" wins over a yes,
 * so nothing goes out on an unclear answer. Pure (tested).
 */
export function saidYes(t: { role: string; en_text: string }[] | null | undefined): boolean {
  const mine = (t ?? []).filter((x) => /user|human|customer/i.test(String(x.role))).map((x) => String(x.en_text ?? "").toLowerCase());
  if (!mine.length) return false;
  if (mine.some((s) => /\b(no|nope|don'?t|do not|not now|wait|later|skip|cancel|stop|hold)\b/.test(s))) return false;
  return mine.some((s) => /\b(yes|yeah|yep|haan|ha|ok(ay)?|sure|send( it)?|go ahead|approve[d]?|do it|please do)\b/.test(s));
}

/** A call still "ringing" this long after it was placed never got a result from Sarvam. */
export const STALE_CALL_MS = 15 * 60_000;

/** "How the call went" from the transcript: outcome, what was agreed (item, price, time, payment), next steps. */
export function transcriptText(p: Payload): string {
  return (Array.isArray(p.interaction_transcript) ? p.interaction_transcript : []).slice(-60)
    .map((t) => `${/user|human|customer/i.test(String(t.role)) ? "Them" : "JARVIS"}: ${String(t.en_text ?? "").slice(0, 400)}`).join("\n");
}
async function callReport(userId: string, purpose: string, p: Payload): Promise<string | null> {
  const lines = transcriptText(p);
  if (!lines) return null;
  const pick = agentConfigs("jarvis", await getLiveBrain(userId).catch(() => null));
  if (!pick.configs.length) return null;
  const vars = p.final_agent_variables ? JSON.stringify(p.final_agent_variables).slice(0, 1500) : "";
  const out = await completeWithFallback(pick.configs,
    "You write a short report for the boss of how a phone call JARVIS made went. Use only what's in the transcript — never invent prices, times or confirmations. Format: one line 'Outcome: …', then 2–5 short bullets (what they said, item/price/time agreed, payment/UPI/QR, anything the boss must do). Under 90 words.",
    `Call purpose: ${purpose}\nDuration: ${Math.round(p.duration ?? 0)}s\n${vars ? `Agent notes: ${vars}\n` : ""}Transcript:\n${lines}`,
    { maxTokens: 300, timeoutMs: 30_000 });
  return out.trim() || null;
}

/** The last few calls, newest first (for "how did the call go?"). Calls that never reported stop showing "ringing". */
export async function recentCalls(userId: string, take = 5) {
  await db().agentCall.updateMany({
    where: { userId, finishedAt: null, createdAt: { lt: new Date(Date.now() - STALE_CALL_MS) } },
    data: { status: "failed", failure: "No result came back from Sarvam (the call ended without a report).", finishedAt: new Date() },
  }).catch(() => {});
  return db().agentCall.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take });
}
