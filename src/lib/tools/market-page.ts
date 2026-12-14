import "server-only";
import { z } from "zod";
import type { ToolDefinition } from "./types";
import { ToolError } from "./types";
import { marketSymbol } from "@/lib/market/analysis";
import { marketPageUrl, marketReport, myPosition } from "@/lib/market/report";

/**
 * "Pull up NiftyBees chart and give me the whole analysis" → the animated market page in its own
 * Edge window (live chart, trend, why it's moving, FII/DII, global cues, BUY / WAIT / SELL with
 * buy-below, target and stop-loss) — and the short version read out. Analysis, never advice, never an order.
 */
const schema = z.object({
  symbol: z.string().max(30).optional().describe("Default NIFTYBEES. Also NIFTY, BANKNIFTY, GOLDBEES, or an NSE stock like RELIANCE."),
});

export const marketPageTool: ToolDefinition<z.infer<typeof schema>> = {
  name: "market_page",
  description:
    "Open the full animated market analysis page in its own window: 'pull up NiftyBees chart', 'give me the whole analysis on Nifty bees', 'NiftyBees analysis', 'how is Nifty doing — show me'. " +
    "Shows the live chart, trend, why it's rising/falling (FII/DII flows, US markets, banks/IT, crude, rupee), buyers vs sellers, and a BUY / WAIT / SELL signal with buy-below, target and stop-loss. " +
    "Default symbol NIFTYBEES. After it opens, say in 2–3 short sentences: the price and move, the signal with its levels, and the main reason — and that it's analysis, not financial advice. " +
    "For a quick intraday trade setup on a timeframe (entry / stop / targets on 5m or 15m) use chart_prediction instead.",
  schema,
  inputSchema: { type: "object", properties: { symbol: { type: "string", description: "Default NIFTYBEES" } } },
  agentScope: "jarvis",
  activityLabel: "Pulling up the market",
  async execute(i, ctx) {
    const s = marketSymbol(i.symbol);
    const url = marketPageUrl(s.symbol);
    const r = await marketReport(s.symbol, fetch, { kiteUserId: ctx.userId }).catch((e) => { throw new ToolError(String((e as Error).message).slice(0, 200)); });
    return {
      data: {
        openUrl: url, label: `${s.symbol} analysis`, edgeApp: true,
        price: r.price, changePct: r.changePct, trend: r.trend.label,
        signal: r.signal, yourPosition: await myPosition(ctx.userId, s.symbol, r), reasons: r.reasons.map((x) => `${x.bold} ${x.text}`), flows: r.flows, note: "Analysis, not financial advice.",
      },
      summary: r.summary,
    };
  },
};
