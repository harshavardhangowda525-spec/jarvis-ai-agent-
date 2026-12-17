import "server-only";
import { getDb } from "@/lib/db";

/**
 * The monthly rupee cap on the paid brain (AI Credits / Claude Haiku). Once this month's estimated spend
 * reaches JARVIS_MONTHLY_BUDGET_INR, JARVIS stops using it until the 1st and answers with the free brains.
 * Spend is estimated from text length (≈4 characters a token) at AICREDITS_PRICE_INR_IN / _OUT per million
 * tokens (defaults: Haiku list price at ~₹88 per $). Estimates — check the AI Credits dashboard for the bill.
 */
export const PAID = "aicredits";
const num = (k: string, d: number) => { const v = Number(process.env[k]); return Number.isFinite(v) && v >= 0 ? v : d; };
export const monthlyBudgetInr = () => num("JARVIS_MONTHLY_BUDGET_INR", 500);
export const maxOutputTokens = () => Math.max(64, Math.round(num("JARVIS_MAX_OUTPUT_TOKENS", 300)));
const priceInr = (): [number, number] => [num("AICREDITS_PRICE_INR_IN", 88), num("AICREDITS_PRICE_INR_OUT", 440)];
export const INR_PER_USD = 88;

const month = (d = new Date()) => d.toISOString().slice(0, 7);
const cache = new Map<string, { month: string; inr: number; at: number }>();

/** Pure: rupees for a call. */
export function costInr(inTok: number, outTok: number, p = priceInr()) { return (inTok * p[0] + outTok * p[1]) / 1e6; }

/** This month's estimated rupee spend on the paid brain (cached a minute; recording keeps it current). */
export async function paidSpentInr(userId: string): Promise<number> {
  const m = month(), c = cache.get(userId);
  if (c && c.month === m && Date.now() - c.at < 60_000) return c.inr;
  const rows = await getDb().aiUsage.findMany({ where: { userId, provider: PAID, day: { startsWith: m } }, select: { costUsd: true } }).catch(() => []);
  const inr = rows.reduce((a, r) => a + r.costUsd * INR_PER_USD, 0);
  cache.set(userId, { month: m, inr, at: Date.now() });
  return inr;
}
export async function paidAllowed(userId: string) { return (await paidSpentInr(userId)) < monthlyBudgetInr(); }

/** Record one paid call (stored in USD like every other AiUsage row). */
export async function recordPaid(userId: string, feature: string, inTok: number, outTok: number) {
  const inr = costInr(inTok, outTok), day = new Date().toISOString().slice(0, 10);
  const c = cache.get(userId);
  if (c && c.month === month()) c.inr += inr;
  await getDb().aiUsage.upsert({
    where: { userId_day_feature_provider: { userId, day, feature, provider: PAID } },
    update: { calls: { increment: 1 }, inTok: { increment: inTok }, outTok: { increment: outTok }, costUsd: { increment: inr / INR_PER_USD } },
    create: { userId, day, feature, provider: PAID, calls: 1, inTok, outTok, costUsd: inr / INR_PER_USD },
  }).catch(() => {});
}
