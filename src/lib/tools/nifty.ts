import "server-only";
import { z } from "zod";
import type { ToolDefinition } from "./types";
import { ToolError } from "./types";
import { resolveAsset } from "@/lib/mike/assets";
import { analyzeAsset } from "@/lib/mike/analyze";
import type { Timeframe } from "@/lib/mike/types";

/**
 * JARVIS reads a chart in front of you (default Nifty BeES, 15-minute) and gives a PREDICTION:
 * direction, entry zone, stop loss and targets — or "no trade" with the reasons. Built on MIKE's
 * chart analysis (MIKE himself is retired). Never advice, never an order.
 */
const schema = z.object({
  symbol: z.string().max(30).optional().describe("Default NIFTYBEES.NS (Nifty BeES). Also e.g. ^NSEI (Nifty 50), RELIANCE.NS."),
  timeframe: z.enum(["5m", "15m", "1h", "4h", "1d"]).optional().describe("Default 15m."),
});
const r2 = (n: number) => Math.round(n * 100) / 100;
export const niftyTradeTool: ToolDefinition<z.infer<typeof schema>> = {
  name: "chart_prediction",
  description:
    "A quick intraday trade PREDICTION on a timeframe (entry, stop loss, targets): 'analyse Nifty BeES 15 minute', 'entry, stop loss and target for Nifty on 5 minute'. " +
    "For 'pull up NiftyBees chart' / 'the whole analysis' use market_page (the full animated page in its own window). " +
    "Opens the chart. Read back: direction, entry zone, stop loss, target 1 and 2, risk:reward, and the 2–3 main reasons — or that there's no clean setup and why. Always say it's a prediction to test, not financial advice. Never place orders.",
  schema,
  inputSchema: { type: "object", properties: { symbol: { type: "string" }, timeframe: { type: "string", enum: ["5m", "15m", "1h", "4h", "1d"] } } },
  agentScope: "jarvis",
  activityLabel: "Reading the chart",
  async execute(i, ctx) {
    const sym = (i.symbol || "NIFTYBEES.NS").trim();
    const asset = resolveAsset(sym, /^\^/.test(sym) ? "index" : "etf") ?? resolveAsset(sym);
    if (!asset) throw new ToolError(`I couldn't find ${sym}.`);
    const tf = (i.timeframe ?? "15m") as Timeframe;
    const a = await analyzeAsset(ctx.userId, asset, tf).catch((e) => { throw new ToolError(`Couldn't read the chart: ${String((e as Error).message).slice(0, 160)}`); });
    const s = a.setup;
    const last = a.chart?.candles?.at(-1)?.c ?? null;
    return {
      data: {
        chart: { asset: asset.symbol, timeframe: tf, title: `${asset.name ?? asset.symbol} · ${tf}` },
        asset: asset.name ?? asset.symbol, timeframe: tf, lastPrice: last != null ? r2(last) : null, data: a.data.note,
        prediction: s ? {
          direction: s.direction, entry: `${r2(s.entryLow)} – ${r2(s.entryHigh)}`, stopLoss: r2(s.stop),
          targets: s.targets.map((t) => r2((t as { price: number }).price)), riskReward: r2(s.riskReward), invalidation: s.invalidation,
        } : null,
        confidence: a.confidence, reasons: (a.primary?.evidence ?? []).slice(0, 4), noTradeReasons: a.decision === "no_trade" ? a.noTradeReasons.slice(0, 3) : [],
        note: "Prediction only, to test — not financial advice.",
      },
      summary: s ? `${asset.name ?? asset.symbol} ${tf}: ${s.direction} — entry ${r2(s.entryLow)}–${r2(s.entryHigh)}, SL ${r2(s.stop)}.` : `${asset.name ?? asset.symbol} ${tf}: no clean setup right now.`,
    };
  },
};
