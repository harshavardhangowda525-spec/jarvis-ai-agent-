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
let cache: { month: string; inr: number; at: number } | null = null; // one AI Credits wallet, so one total

/** Pure: rupees for a call. */
export function costInr(inTok: number, outTok: number, p = priceInr()) { return (inTok * p[0] + outTok * p[1]) / 1e6; }

/** This month's estimated rupee spend on the paid brain (cached a minute; recording keeps it current). */
export async function paidSpentInr(): Promise<number> {
  const m = month(), c = cache;
  if (c && c.month === m && Date.now() - c.at < 60_000) return c.inr;
  const known = c?.month === m ? c.inr : 0;
  let inr = known; // the database can't answer → what this server knows it spent
  try {
    const r = await getDb().aiUsage.aggregate({ where: { provider: PAID, day: { startsWith: m } }, _sum: { costUsd: true } });
    inr = Math.max(known, (r._sum.costUsd ?? 0) * INR_PER_USD);
  } catch { /* keep the known total */ }
  cache = { month: m, inr, at: Date.now() };
  return inr;
}
export async function paidAllowed() { return (await paidSpentInr()) < monthlyBudgetInr(); }
export const PAID_STOPPED = "AI Credits: this month's limit (JARVIS_MONTHLY_BUDGET_INR) is reached.";

/** Count spend that is stored elsewhere (the AI meter), so the total is current at once. */
export function notePaid(inr: number) {
  const m = month();
  cache = cache?.month === m ? { ...cache, inr: cache.inr + inr } : { month: m, inr, at: 0 };
}

/** Record one paid call (stored in USD like every other AiUsage row). No user known → the first account. */
export async function recordPaid(user: string | null, feature: string, inTok: number, outTok: number) {
  const inr = costInr(inTok, outTok), day = new Date().toISOString().slice(0, 10);
  notePaid(inr);
  try {
  const userId = user ?? (await getDb().user.findFirst({ orderBy: { createdAt: "asc" }, select: { id: true } }))?.id;
  if (!userId) return;
  await getDb().aiUsage.upsert({
    where: { userId_day_feature_provider: { userId, day, feature, provider: PAID } },
    update: { calls: { increment: 1 }, inTok: { increment: inTok }, outTok: { increment: outTok }, costUsd: { increment: inr / INR_PER_USD } },
    create: { userId, day, feature, provider: PAID, calls: 1, inTok, outTok, costUsd: inr / INR_PER_USD },
    select: { id: true },
  });
  } catch { /* the total above still counts it */ }
}
