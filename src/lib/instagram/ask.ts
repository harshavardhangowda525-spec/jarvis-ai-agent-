import "server-only";
import { getLiveBrain } from "@/lib/ai/brain";
import { agentConfigs } from "@/lib/ai/agent";
import { BudgetError, metered } from "@/lib/proactive/store";
import { overview } from "./insights";

/** "Ask Jarvis why" on any chart: answered only from the stored numbers (never invented, missing = not available). */
export async function askWhy(userId: string, question: string, topic?: string, days = 30): Promise<string> {
  const o = await overview(userId, { days });
  const facts = {
    period: `${days} days`, growth: o.growth, funnel: o.funnel, bottleneck: o.bottleneck, median: o.median, bestSlot: o.bestSlot,
    reels: o.reels.slice(0, 20).map((r) => ({ file: r.file, hook: r.hook, hookType: r.hookType, postedAt: r.postedAt, latest: r.latest, latestAge: r.latestAge, vsMedian: r.vsMedian, leads: r.leads })),
    trends: o.trends.slice(0, 8), experiments: o.experiments.slice(0, 3),
  };
  const system = `You are JARVIS explaining the founder's Instagram numbers. Answer ONLY from the DATA below; if the data can't answer, say exactly what's missing. Null means "not available" — never treat it as zero, never invent numbers. With fewer than 10 posts call it an early signal. Plain words, 2–5 sentences, end with one concrete action. ${topic ? `They're asking about: ${topic}.` : ""}\nDATA:\n${JSON.stringify(facts).slice(0, 14000)}`;
  try { return (await metered(userId, "instagram_ask", agentConfigs("jarvis", await getLiveBrain(userId).catch(() => null)).configs, system, question, { maxTokens: 500 })).trim(); }
  catch (e) { return e instanceof BudgetError ? "Today's AI budget is used up, so I can't explain it right now — the numbers on screen are all real." : "I couldn't reach a brain to explain that right now."; }
}
