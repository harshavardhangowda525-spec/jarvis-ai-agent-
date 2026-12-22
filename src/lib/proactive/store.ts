import "server-only";
import type { Notice, Prisma } from "@prisma/client";
import { getDb } from "@/lib/db";
import { INR_PER_USD, PAID, notePaid, paidAllowed } from "@/lib/ai/paid-budget";
import { recordActivity } from "@/lib/activity/record";
import type { AiConfig } from "@/lib/env";
import { completeDetailed } from "@/lib/ai/complete";
import { type DeliveryCtx, type ProactiveSettings, deliver, localDay, normalizeSettings, onlySafer } from "./policy";

/**
 * Proactive JARVIS: its settings, its notices (deduplicated, never repeated once delivered) and its AI meter
 * (every background AI call is counted against a daily budget and a monthly cap).
 */
const db = () => getDb();
const PROVIDER = "jarvis_proactive";

export async function getProactive(userId: string): Promise<ProactiveSettings> {
  const row = await db().integration.findUnique({ where: { userId_provider: { userId, provider: PROVIDER } }, select: { metadata: true } });
  return normalizeSettings(row?.metadata);
}
async function write(userId: string, s: ProactiveSettings) {
  const metadata = s as unknown as Prisma.InputJsonValue;
  await db().integration.upsert({ where: { userId_provider: { userId, provider: PROVIDER } }, update: { metadata }, create: { userId, provider: PROVIDER, status: "connected", metadata } });
  return s;
}
/**
 * Change settings. by "user" = you on the dashboard (anything); by "jarvis" = a voice/chat tool, which may
 * only make things safer (it can never raise its own permissions or budget).
 */
export async function setProactive(userId: string, patch: Omit<Partial<ProactiveSettings>, "levels"> & { levels?: Partial<ProactiveSettings["levels"]> }, by: "user" | "jarvis"): Promise<ProactiveSettings> {
  const cur = await getProactive(userId);
  const next = normalizeSettings({ ...cur, ...patch, levels: { ...cur.levels, ...(patch.levels ?? {}) } });
  if (by === "jarvis") { const ok = onlySafer(cur, next); if (!ok.ok) throw new ProactiveError(ok.why); }
  await write(userId, next);
  const what = Object.keys(patch).filter((k) => k !== "lastRuns" && k !== "interruptions");
  if (what.length) await recordActivity(userId, { category: "decision", agent: "JARVIS", action: next.paused && !cur.paused ? "EMERGENCY STOP: JARVIS paused" : "Autonomy settings changed", result: `${what.join(", ")} — by ${by === "user" ? "you" : "voice"}`, status: "info", importance: next.paused !== cur.paused ? 4 : 2, source: "proactive" }).catch(() => {});
  return next;
}
/** Checkpoints for the background checks (internal bookkeeping, never a permission change). */
export async function markRun(userId: string, name: string, at = new Date()) {
  const s = await getProactive(userId);
  const runs = Object.entries({ ...s.lastRuns, [name]: at.toISOString() }).sort((a, b) => b[1].localeCompare(a[1])).slice(0, 80); // old daily checkpoints fall off
  await write(userId, { ...s, lastRuns: Object.fromEntries(runs) });
}
export class ProactiveError extends Error {}

// ---- notices -----------------------------------------------------------------------------------------------
export interface NoticeInput {
  /** dedup key: the same key is never raised twice once delivered */
  key: string;
  kind: string; priority: number; title: string; body: string; spoken?: string;
  data?: Record<string, unknown>; speakAfter?: Date | null; speakBy?: Date | null;
}
/** Raise a notice. Same key again → updated while still pending, ignored once delivered/acknowledged. */
export async function raise(userId: string, n: NoticeInput): Promise<{ notice: Notice; created: boolean }> {
  const existing = await db().notice.findUnique({ where: { userId_key: { userId, key: n.key } } });
  if (existing) {
    if (existing.status !== "pending" || (existing.title === n.title && existing.body === n.body)) return { notice: existing, created: false };
    const notice = await db().notice.update({ where: { id: existing.id }, data: { title: n.title.slice(0, 200), body: n.body.slice(0, 4000), spoken: n.spoken?.slice(0, 1200) ?? null, priority: n.priority, data: (n.data ?? undefined) as Prisma.InputJsonValue | undefined } });
    return { notice, created: false };
  }
  const notice = await db().notice.create({ data: {
    userId, key: n.key.slice(0, 200), kind: n.kind, priority: Math.min(Math.max(Math.round(n.priority), 1), 5), title: n.title.slice(0, 200), body: n.body.slice(0, 4000),
    spoken: n.spoken?.slice(0, 1200) ?? null, data: (n.data ?? undefined) as Prisma.InputJsonValue | undefined, speakAfter: n.speakAfter ?? null, speakBy: n.speakBy ?? null,
  } }).catch(async (e) => { // two checks raced on the same key: the other one won
    const again = await db().notice.findUnique({ where: { userId_key: { userId, key: n.key } } });
    if (again) return again; throw e;
  });
  return { notice, created: true };
}

/**
 * The laptop asks every minute: anything to say? Returns at most ONE notice to speak; notices that should
 * not interrupt become silent (dashboard / phone) right away. Every spoken one counts toward the daily limit.
 */
export async function nextToSpeak(userId: string, ctx: Omit<DeliveryCtx, "settings">): Promise<Notice | null> {
  const s = await getProactive(userId);
  const pending = await db().notice.findMany({ where: { userId, status: "pending" }, orderBy: [{ priority: "desc" }, { createdAt: "asc" }], take: 30 });
  let pick: Notice | null = null;
  for (const n of pending) {
    if (Date.now() - n.createdAt.getTime() > 3 * 86_400_000 && n.priority < 5) { await db().notice.update({ where: { id: n.id }, data: { status: "expired" } }); continue; }
    const d = deliver(n, { ...ctx, settings: s });
    if (d === "silent") await db().notice.update({ where: { id: n.id }, data: { status: "silent", deliveredAt: ctx.now } });
    else if (d === "speak" && !pick) pick = n;
  }
  if (!pick) return null;
  // claim it (a second laptop / a second poll can't say it again)
  const claimed = await db().notice.updateMany({ where: { id: pick.id, status: "pending" }, data: { status: "spoken", deliveredAt: ctx.now } });
  if (!claimed.count) return null;
  const today = localDay(ctx.tz, ctx.now);
  const fresh = await getProactive(userId);
  await write(userId, { ...fresh, interruptions: { day: today, count: (fresh.interruptions.day === today ? fresh.interruptions.count : 0) + 1 } });
  return pick;
}
export async function acknowledge(userId: string, id?: string) {
  const r = await db().notice.updateMany({ where: { userId, ...(id ? { id } : {}), status: { in: ["pending", "spoken", "silent"] } }, data: { status: "acknowledged" } });
  return r.count;
}
export async function dismiss(userId: string, id: string) {
  return (await db().notice.updateMany({ where: { userId, id }, data: { status: "dismissed" } })).count;
}
export const recentNotices = (userId: string, take = 50) =>
  db().notice.findMany({ where: { userId, status: { notIn: ["dismissed", "expired"] } }, orderBy: [{ createdAt: "desc" }], take });

// ---- the AI meter ----------------------------------------------------------------------------------------
/** USD per million tokens (in, out). Plan-based CLI brains (Claude / Gemini / Codex on your plans) and local models cost nothing extra. Estimates. */
export function priceOf(provider: string, model: string): [number, number] {
  const m = model.toLowerCase();
  if (["claude", "antigravity", "codex", "ollama"].includes(provider)) return [0, 0];
  if (provider === "anthropic") return /opus/.test(m) ? [15, 75] : /haiku/.test(m) ? [1, 5] : [3, 15];
  if (provider === "aicredits") return [1, 5]; // Claude Haiku via AI Credits (estimate; JARVIS_MONTHLY_BUDGET_INR caps it)
  if (provider === "groq") return [0.1, 0.3];
  if (provider === "cerebras") return [0.1, 0.3];
  if (provider === "gemini") return /pro/.test(m) ? [1.25, 10] : [0.1, 0.4];
  if (provider === "openai") return /mini|nano/.test(m) ? [0.15, 0.6] : [2.5, 10];
  return [0.5, 1.5];
}
export const estTokens = (text: string) => Math.ceil(text.length / 4);

export class BudgetError extends Error {}
export async function usageSummary(userId: string, now = new Date(), tz = "Asia/Kolkata") {
  const day = localDay(tz, now), month = day.slice(0, 7);
  const rows = await db().aiUsage.findMany({ where: { userId, day: { startsWith: month } } });
  const sum = (rs: typeof rows) => rs.reduce((a, r) => ({ calls: a.calls + r.calls, cost: a.cost + r.costUsd, inTok: a.inTok + r.inTok, outTok: a.outTok + r.outTok }), { calls: 0, cost: 0, inTok: 0, outTok: 0 });
  const today = rows.filter((r) => r.day === day);
  const byFeature: Record<string, { calls: number; cost: number }> = {};
  for (const r of rows) { const f = (byFeature[r.feature] ??= { calls: 0, cost: 0 }); f.calls += r.calls; f.cost += r.costUsd; }
  return { day, today: sum(today), month: sum(rows), byFeature, estimated: true };
}
/** Is there budget left for a background AI call? Pure given the numbers (tested). */
export function budgetLeft(s: Pick<ProactiveSettings, "dailyAiBudgetUsd" | "monthlyAiCapUsd">, today: number, month: number): { ok: boolean; why: string } {
  if (month >= s.monthlyAiCapUsd) return { ok: false, why: `the monthly AI cap ($${s.monthlyAiCapUsd}) is used up` };
  if (today >= s.dailyAiBudgetUsd) return { ok: false, why: `today's AI budget ($${s.dailyAiBudgetUsd}) is used up` };
  return { ok: true, why: "" };
}

/**
 * A background AI call that respects the budget and is counted. Out of budget → BudgetError (the caller
 * carries on with its deterministic result and says the AI part was skipped). Free (plan) brains are tried first.
 */
export async function metered(userId: string, feature: string, configs: AiConfig[], system: string, user: string, opts: { maxTokens?: number; timeoutMs?: number } = {}): Promise<string> {
  const s = await getProactive(userId);
  const u = await usageSummary(userId);
  const b = budgetLeft(s, u.today.cost, u.month.cost);
  if (configs.some((c) => c.provider === "aicredits") && !(await paidAllowed())) configs = configs.filter((c) => c.provider !== "aicredits");
  const free = configs.filter((c) => priceOf(c.provider, c.model)[0] === 0);
  const order = b.ok ? [...free, ...configs.filter((c) => !free.includes(c))] : free;
  if (!order.length) throw new BudgetError(`AI skipped: ${b.why}.`);
  const r = await completeDetailed(order, system, user, { ...opts, metered: true });
  const inTok = r.inTok ?? estTokens(system + user), outTok = r.outTok ?? estTokens(r.text);
  const [pi, po] = priceOf(r.provider, r.model);
  const costUsd = (inTok * pi + outTok * po) / 1e6;
  if (r.provider === PAID) notePaid(costUsd * INR_PER_USD);
  await db().aiUsage.upsert({
    where: { userId_day_feature_provider: { userId, day: u.day, feature, provider: r.provider } },
    update: { calls: { increment: 1 }, inTok: { increment: inTok }, outTok: { increment: outTok }, costUsd: { increment: costUsd } },
    create: { userId, day: u.day, feature, provider: r.provider, calls: 1, inTok, outTok, costUsd },
  }).catch(() => {});
  return r.text;
}
