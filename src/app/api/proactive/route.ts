import { z } from "zod";
import { callerUser } from "@/lib/calls/device-auth";
import { ok, fail, handleError } from "@/lib/api";
import { getDb } from "@/lib/db";
import { userTimezone } from "@/lib/autopilot/service";
import { listCenter } from "@/lib/approvals/center";
import { ProactiveError, acknowledge, dismiss, getProactive, nextToSpeak, recentNotices, setProactive, usageSummary } from "@/lib/proactive/store";
import { approveNotice, dailyBriefing, rejectNotice, runCycle } from "@/lib/proactive/cycle";
import { DOMAINS, LEVEL_NAMES } from "@/lib/proactive/policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const ORB_TITLE = "JARVIS · laptop orb";
const SCHEDULE = [["crm", "CRM check", "every 15 min"], ["comms", "Messages (email, Instagram DMs, WhatsApp)", "every 5 min"], ["meetings", "Meeting prep", "every 10 min"], ["projects", "Builds, failed tasks, errors", "every 10 min"], ["deadlines", "Deadlines", "hourly"], ["market", "Market opportunities", "every 4 hours"], ["budget", "AI budget", "every 30 min"], ["retention", "Data retention clean-up", "daily"], ["pulse", "Pulse CRM follow-ups (WhatsApp / email)", "every 15 min"]];

/** The intelligence centre: notices, prepared actions, approvals, schedule, AI cost, autonomy. */
export async function GET(req: Request) {
  try {
    const user = await callerUser(req);
    const tz = await userTimezone(user.id);
    const [s, notices, usage, center, activity] = await Promise.all([
      getProactive(user.id), recentNotices(user.id, 80), usageSummary(user.id, new Date(), tz), listCenter(user.id).catch(() => null),
      getDb().activityEvent.findMany({ where: { userId: user.id }, orderBy: { timestamp: "desc" }, take: 40, select: { id: true, timestamp: true, agent: true, action: true, result: true, status: true, importance: true, category: true } }),
    ]);
    return ok({
      settings: s, levelNames: LEVEL_NAMES, domains: DOMAINS, tz,
      notices: notices.map((n) => ({ id: n.id, kind: n.kind, priority: n.priority, title: n.title, body: n.body, spoken: n.spoken, status: n.status, createdAt: n.createdAt, deliveredAt: n.deliveredAt, data: n.data })),
      usage, approvals: center, activity,
      schedule: SCHEDULE.map(([k, label, every]) => ({ key: k, label, every, lastRun: s.lastRuns[k] ?? null })),
    });
  } catch (e) { return handleError(e); }
}

const Settings = z.object({
  paused: z.boolean().optional(), levels: z.record(z.enum(DOMAINS), z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)])).optional(),
  quietHours: z.string().max(10).optional(), focusUntil: z.string().max(40).nullable().optional(), speakThreshold: z.number().int().min(1).max(5).optional(),
  maxInterruptionsPerDay: z.number().int().min(0).max(50).optional(), morningBriefing: z.string().regex(/^\d{1,2}:\d{2}$/).optional(), eveningReport: z.string().regex(/^\d{1,2}:\d{2}$/).optional(),
  dailyAiBudgetUsd: z.number().min(0).max(1000).optional(), monthlyAiCapUsd: z.number().min(0).max(10000).optional(), retentionDays: z.number().int().min(7).max(3650).optional(),
  monthlySalesTarget: z.number().min(0).nullable().optional(),
  workflows: z.array(z.object({ id: z.string().max(40), domain: z.enum(DOMAINS), action: z.string().max(60), limitPerDay: z.number().int().min(1).max(100), conditions: z.string().max(300), approvedAt: z.string().max(40) })).max(20).optional(),
});
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("next"), inCall: z.boolean().optional(), busy: z.boolean().optional(), awayMin: z.number().nullable().optional() }),
  z.object({ action: z.literal("ack"), id: z.string().max(40).optional() }),
  z.object({ action: z.literal("dismiss"), id: z.string().max(40) }),
  z.object({ action: z.literal("pause") }),
  z.object({ action: z.literal("settings"), settings: Settings }),
  z.object({ action: z.literal("approve"), id: z.string().max(40) }),
  z.object({ action: z.literal("reject"), id: z.string().max(40), note: z.string().max(500).optional() }),
  z.object({ action: z.literal("run") }),
  z.object({ action: z.literal("briefing"), when: z.enum(["morning", "evening"]).default("morning") }),
]);
/** The laptop key may only ask what to say, acknowledge and pause. Settings, approvals and resuming are yours (signed in). */
const LAPTOP_OK = new Set(["next", "ack", "pause"]);

export async function POST(req: Request) {
  try {
    const user = await callerUser(req);
    const b = Body.parse(await req.json());
    const laptop = !!req.headers.get("authorization");
    if (laptop && !LAPTOP_OK.has(b.action)) return fail("Not allowed with the laptop key — do this on the dashboard.", 403);
    const tz = await userTimezone(user.id);
    switch (b.action) {
      case "next": {
        const n = await nextToSpeak(user.id, { now: new Date(), tz, inCall: b.inCall, busy: b.busy, awayMin: b.awayMin ?? null });
        if (!n) return ok({ notice: null });
        // so a spoken "yes" afterwards knows what it answers
        const db = getDb();
        const convo = await db.conversation.findFirst({ where: { userId: user.id, title: ORB_TITLE }, orderBy: { updatedAt: "desc" } }) ?? await db.conversation.create({ data: { userId: user.id, title: ORB_TITLE, agent: "jarvis" } });
        await db.message.create({ data: { conversationId: convo.id, userId: user.id, role: "assistant", content: `${n.spoken ?? n.title} [said by myself — notice ${n.id}${((n.data ?? {}) as { prepared?: unknown[] }).prepared?.length ? ", has prepared actions awaiting approval" : ""}]` } }).catch(() => {});
        return ok({ notice: { id: n.id, kind: n.kind, priority: n.priority, title: n.title, spoken: n.spoken ?? n.title, body: n.body.slice(0, 600) } });
      }
      case "ack": return ok({ acknowledged: await acknowledge(user.id, b.id) });
      case "dismiss": return ok({ dismissed: await dismiss(user.id, b.id) });
      case "pause": await setProactive(user.id, { paused: true }, "jarvis"); return ok({ paused: true });
      case "settings": return ok({ settings: await setProactive(user.id, b.settings, "user") });
      case "approve": return ok({ result: await approveNotice(user.id, b.id) });
      case "reject": return ok({ rejected: await rejectNotice(user.id, b.id, b.note) });
      case "run": return ok(await runCycle(user.id, tz));
      case "briefing": return ok(await dailyBriefing(user.id, tz, b.when));
    }
  } catch (e) { return e instanceof ProactiveError ? fail(e.message) : handleError(e); }
}
