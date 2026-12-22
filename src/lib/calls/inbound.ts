import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { getDb } from "@/lib/db";
import { recordActivity } from "@/lib/activity/record";
import { ownerUserId } from "@/lib/autopilot/service";
import { completeWithFallback } from "@/lib/ai/complete";
import { getLiveBrain } from "@/lib/ai/brain";
import { agentConfigs } from "@/lib/ai/agent";
import { e164, transcriptText } from "./sarvam-agent";
import { callerOf, parseSummary, priorityOf, type InboundPayload } from "./inbound-parse";

/**
 * Calls the Sarvam receptionist agent answered on JARVIS's number (calls you missed, forwarded there).
 * Sarvam posts each finished call to /api/webhooks/sarvam-inbound?k=<SARVAM_INBOUND_SECRET>.
 * Saved as an AgentCall (kind "inbound"), logged in activity, and popped up on the laptop orb.
 *
 * Settings (.env.local / Vercel): SARVAM_INBOUND_SECRET (any long random text, also in the webhook address),
 * SARVAM_INBOUND_AGENT_ID (optional: only that agent's calls are accepted).
 */
const db = () => getDb();
const v = (k: string) => (process.env[k] ?? "").trim();

export function inboundKeyOk(given: string | null): boolean {
  const want = v("SARVAM_INBOUND_SECRET");
  if (want.length < 16 || !given) return false;
  const a = Buffer.from(given), b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** When SARVAM_INBOUND_AGENT_ID / SARVAM_INBOUND_DEPLOYMENT_ID are set, a call naming a different agent is ignored. Pure (tested). */
export function agentMatches(p: InboundPayload, want = [v("SARVAM_INBOUND_AGENT_ID"), v("SARVAM_INBOUND_DEPLOYMENT_ID")].filter(Boolean)): boolean {
  if (!want.length) return true;
  const got = [p.app_id, p.agent_id, p.application_id, p.deployment_id, p.inbound_id, (p.app as { id?: unknown } | undefined)?.id]
    .map((x) => (x == null ? "" : String(x))).filter(Boolean);
  return !got.length || got.some((x) => want.includes(x));
}

export async function recordInbound(p: InboundPayload): Promise<{ saved: boolean; id?: string }> {
  const userId = await ownerUserId();
  if (!userId) return { saved: false };
  const attempt = String(p.attempt_id ?? p.call_id ?? p.id ?? "").slice(0, 120) || null;
  if (attempt && (await db().agentCall.findUnique({ where: { attemptId: attempt } }))) return { saved: true }; // Sarvam retried
  const text = transcriptText({ interaction_transcript: p.interaction_transcript });
  const fields = parseSummary([text, typeof p.summary === "string" ? p.summary : "", JSON.stringify(p.final_agent_variables ?? {})].join("\n"));
  const number = e164(fields.CALLBACK_NUMBER) ?? callerOf(p) ?? "unknown";
  const name = fields.CALLER_NAME || null;
  const status = ["connected", "no_answer", "busy", "failed"].includes(String(p.status)) ? String(p.status) : text ? "connected" : "failed";
  const report = text ? await inboundReport(userId, p, fields).catch(() => null) : null;
  const call = await db().agentCall.create({
    data: {
      userId, kind: "inbound", toNumber: number, toName: name,
      purpose: (fields.NEEDS || "Incoming call answered by JARVIS").slice(0, 500),
      attemptId: attempt, tokenHash: createHash("sha256").update(randomBytes(24)).digest("hex"),
      status, durationSec: typeof p.duration === "number" ? p.duration : null,
      transcript: Array.isArray(p.interaction_transcript) ? p.interaction_transcript.slice(0, 200).map((t) => ({ role: String(t.role), en_text: String(t.en_text ?? "").slice(0, 1000) })) : undefined,
      variables: { ...((p.final_agent_variables as object) ?? {}), fields, report, priority: priorityOf(fields), shown: false },
      finishedAt: new Date(),
    },
  });
  void recordActivity(userId, {
    category: "communication", agent: "JARVIS", source: "calls",
    action: `Answered a call from ${name ?? number}${priorityOf(fields) === "URGENT" ? " (URGENT)" : ""}`,
    result: (report ?? fields.NEEDS ?? "").slice(0, 900) || null, status: "success",
  });
  return { saved: true, id: call.id };
}

async function inboundReport(userId: string, p: InboundPayload, fields: Record<string, string>): Promise<string | null> {
  const pick = agentConfigs("jarvis", await getLiveBrain(userId).catch(() => null));
  if (!pick.configs.length) return null;
  const out = await completeWithFallback(pick.configs,
    "You brief the boss on a call his AI receptionist answered while he was busy. Use only the transcript — never invent names, numbers, prices or promises. Format: 'Who: …' then 'Wants: …' then 'Next: …' (one line each).",
    `Fields the agent noted: ${JSON.stringify(fields).slice(0, 1200)}\nTranscript:\n${transcriptText({ interaction_transcript: p.interaction_transcript })}`, { maxTokens: 220, timeoutMs: 30_000 });
  return out.trim() || null;
}

/** Answered calls the orb hasn't shown yet (newest last), as pop-up cards. */
export async function unseenInbound(userId: string) {
  // asked every 15 s: only calls not shown yet, and never their transcripts
  const rows = await db().agentCall.findMany({ where: { userId, kind: "inbound", createdAt: { gt: new Date(Date.now() - 3 * 86_400_000) }, variables: { path: ["shown"], equals: false } }, orderBy: { createdAt: "asc" }, take: 3, select: { id: true, toName: true, toNumber: true, variables: true } });
  return rows.filter((r) => (r.variables as { shown?: boolean } | null)?.shown === false).slice(0, 3).map((r) => {
    const vars = (r.variables ?? {}) as { fields?: Record<string, string>; report?: string | null; priority?: string };
    const f = vars.fields ?? {};
    return {
      id: r.id, urgent: vars.priority === "URGENT",
      say: `While you were busy, I took a call from ${r.toName ?? "a caller"}${f.BUSINESS ? ` of ${f.BUSINESS}` : ""}. ${f.NEEDS ? `They need ${f.NEEDS}.` : ""}${f.CALLBACK_TIME ? ` Call back ${f.CALLBACK_TIME}.` : " I said you'd call back."}`.slice(0, 400),
      popup: {
        kind: "CALL", head: vars.priority === "URGENT" ? "Urgent call answered" : "Call answered for you", accent: vars.priority === "URGENT" ? "#f87171" : "#7df9ff",
        title: `${r.toName ?? "Caller"}${f.BUSINESS ? ` · ${f.BUSINESS}` : ""}`,
        rows: [{ k: "Number", v: r.toNumber }, { k: "Needs", v: f.NEEDS ?? "" }, { k: "Call back", v: f.CALLBACK_TIME ?? "" }, { k: "Type", v: (f.TYPE ?? "").replace(/_/g, " ") }],
        items: vars.report ? vars.report.split("\n").filter(Boolean).slice(0, 4) : [],
      },
    };
  });
}

export async function markInboundShown(userId: string, ids: string[]) {
  for (const id of ids.slice(0, 20)) {
    const r = await db().agentCall.findFirst({ where: { id, userId, kind: "inbound" } });
    if (r) await db().agentCall.update({ where: { id }, data: { variables: { ...((r.variables as object) ?? {}), shown: true } } });
  }
}
