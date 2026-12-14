import "server-only";
import { z } from "zod";
import type { ToolDefinition } from "./types";
import { ToolError } from "./types";
import { KiteOffline, kiteGtts, kiteHoldings, kiteMargins, kiteOrders, kitePositions, kiteRedirect, kiteStatus, kiteSyncTrades } from "@/lib/kite";
import { marketSymbol } from "@/lib/market/analysis";
import { marketReport } from "@/lib/market/report";
import { coach, riskPlan, roundTrips } from "@/lib/market/trading";

/** Zerodha, READ-ONLY: status / connect / holdings / positions / today's orders and trades. No order is ever placed. */
const zSchema = z.object({ action: z.enum(["status", "connect", "holdings", "positions", "orders", "trades", "funds"]) });
const offline = (e: unknown) => { if (e instanceof KiteOffline) throw new ToolError(e.message); throw new ToolError(`Zerodha: ${String((e as Error).message).slice(0, 160)}`); };

export const zerodhaTool: ToolDefinition<z.infer<typeof zSchema>> = {
  name: "zerodha",
  description:
    "The user's Zerodha (Kite) account, READ-ONLY: status | connect (opens Zerodha's login — needed once each morning, it expires at 6 AM) | holdings | positions | orders | trades | funds. " +
    "'what do I hold', 'my portfolio', 'how are my stocks doing', 'my P&L today', 'connect Zerodha'. JARVIS never places, modifies or cancels orders — the user trades in Kite.",
  schema: zSchema,
  inputSchema: { type: "object", properties: { action: { type: "string", enum: ["status", "connect", "holdings", "positions", "orders", "trades", "funds"] } }, required: ["action"] },
  agentScope: "jarvis",
  activityLabel: "Checking Zerodha",
  async execute(i, ctx) {
    const st = await kiteStatus(ctx.userId);
    if (i.action === "status") return { data: st, summary: !st.configured ? "Zerodha keys aren't set yet (KITE_API_KEY / KITE_API_SECRET)." : st.connected ? `Zerodha connected${st.userName ? ` as ${st.userName}` : ""} until 6 AM.` : "Zerodha needs today's login — say 'connect Zerodha'." };
    if (i.action === "connect") {
      if (!st.configured) throw new ToolError("Set the keys first, in Command Prompt on the laptop: setx KITE_API_KEY \"…\" and setx KITE_API_SECRET \"…\" (from developers.kite.trade), with redirect URL http://localhost:3000/api/kite.");
      return { data: { openUrl: kiteRedirect, label: "Zerodha login" }, summary: "Opening Zerodha's login — sign in there and I'll have your account until 6 AM." };
    }
    try {
      if (i.action === "holdings") {
        const hs = await kiteHoldings(ctx.userId);
        const rows = hs.map((h) => ({ symbol: h.tradingsymbol, qty: h.quantity + (h.t1_quantity ?? 0), avg: h.average_price, last: h.last_price, pnl: Math.round(h.pnl), pnlPct: h.average_price ? Math.round(((h.last_price - h.average_price) / h.average_price) * 10000) / 100 : 0, dayPct: h.day_change_percentage ?? null }));
        const value = rows.reduce((s, r) => s + r.qty * r.last, 0), pnl = rows.reduce((s, r) => s + r.pnl, 0);
        return { data: { holdings: rows, value: Math.round(value), pnl: Math.round(pnl) }, summary: rows.length ? `${rows.length} holdings worth ₹${Math.round(value).toLocaleString("en-IN")}, ${pnl >= 0 ? "up" : "down"} ₹${Math.abs(Math.round(pnl)).toLocaleString("en-IN")} overall.` : "No holdings in Zerodha." };
      }
      if (i.action === "positions") {
        const p = await kitePositions(ctx.userId);
        const day = p.day.filter((x) => x.quantity !== 0 || x.pnl !== 0);
        const pnl = p.net.reduce((s, x) => s + x.pnl, 0);
        return { data: { net: p.net, day }, summary: p.net.length ? `${p.net.length} positions, P&L ₹${Math.round(pnl).toLocaleString("en-IN")}.` : "No open positions today." };
      }
      if (i.action === "orders") {
        const o = await kiteOrders(ctx.userId);
        return { data: { orders: o.slice(-30) }, summary: `${o.length} orders today.` };
      }
      if (i.action === "funds") {
        const m = await kiteMargins(ctx.userId);
        return { data: { equity: m.equity ?? null }, summary: `Available: ₹${Math.round(m.equity?.net ?? 0).toLocaleString("en-IN")}.` };
      }
      const fills = await kiteSyncTrades(ctx.userId);
      const today = fills.filter((f) => Date.now() - f.at < 86_400_000);
      return { data: { today, closedTrades: roundTrips(fills).slice(-20) }, summary: `${today.length} trades today; ${fills.length} in JARVIS's journal.` };
    } catch (e) { return offline(e); }
  },
};

/** Risk / reward for the units you buy — levels default to JARVIS's current signal for that symbol. */
const rSchema = z.object({
  symbol: z.string().max(30).optional().describe("Default NIFTYBEES"),
  units: z.number().positive().max(10_000_000).optional(),
  amount: z.number().positive().max(1e10).optional().describe("Rupees to invest, instead of units"),
  entry: z.number().positive().optional().describe("Default: current price"),
  stop: z.number().positive().optional().describe("Default: JARVIS's stop-loss"),
  target: z.number().positive().optional().describe("Default: JARVIS's target"),
  capital: z.number().positive().optional().describe("Total trading capital, if the user said it (else Zerodha funds + holdings)"),
});
export const tradeRiskTool: ToolDefinition<z.infer<typeof rSchema>> = {
  name: "trade_risk",
  description:
    "Risk-to-reward for a buy: 'if I buy 50 units of NiftyBees what's my risk', 'risk reward for ₹20,000 in Nifty bees', 'how many units should I buy'. " +
    "Gives ₹ at risk to the stop, ₹ to the target, R:R, % of capital, the win-rate needed to break even, and the max units for 1% / 2% risk. Levels default to JARVIS's current signal. Read back the line; it's analysis, not advice.",
  schema: rSchema,
  inputSchema: { type: "object", properties: { symbol: { type: "string" }, units: { type: "number" }, amount: { type: "number" }, entry: { type: "number" }, stop: { type: "number" }, target: { type: "number" }, capital: { type: "number" } } },
  agentScope: "jarvis",
  activityLabel: "Working out the risk",
  async execute(i, ctx) {
    const s = marketSymbol(i.symbol);
    const r = await marketReport(s.symbol, fetch, { kiteUserId: ctx.userId }).catch((e) => { throw new ToolError(String((e as Error).message).slice(0, 160)); });
    let capital = i.capital ?? null;
    if (!capital) {
      try {
        const [m, hs] = await Promise.all([kiteMargins(ctx.userId), kiteHoldings(ctx.userId)]);
        capital = Math.round((m.equity?.net ?? 0) + hs.reduce((t, h) => t + h.last_price * (h.quantity + (h.t1_quantity ?? 0)), 0)) || null;
      } catch { capital = null; }
    }
    const units = i.units ?? null;
    const plan = riskPlan({ units, amount: i.amount ?? null, entry: i.entry ?? r.price, stop: i.stop ?? r.signal.stopLoss, target: i.target ?? r.signal.target, capital });
    if (!units && !i.amount && plan.maxUnitsFor.length) {
      const two = plan.maxUnitsFor.find((m) => m.pct === 1)!;
      const p2 = riskPlan({ units: Math.max(1, two.units), entry: plan.entry, stop: plan.stop, target: plan.target, capital });
      return { data: { ...p2, signal: r.signal.verdict, note: "Analysis, not financial advice." }, summary: `For 1% risk of your ₹${capital!.toLocaleString("en-IN")}: up to ${two.units} units. ${p2.line}` };
    }
    // at today's price vs at JARVIS's buy zone — often the difference between a poor and a good trade
    const zone = !i.entry && r.price > r.signal.buyBelow ? riskPlan({ units: plan.units, entry: r.signal.buyBelow, stop: plan.stop, target: plan.target, capital }) : null;
    return {
      data: { ...plan, symbol: s.symbol, signal: r.signal.verdict, atBuyZone: zone, note: "Analysis, not financial advice." },
      summary: plan.line + (zone && zone.rr > plan.rr ? ` At the buy zone ₹${r.signal.buyBelow} it becomes ${zone.rr}:1 — risk ₹${Math.round(zone.risk)}, reward ₹${Math.round(zone.reward)}.` : ""),
    };
  },
};

/** Where the user is lacking — from their Zerodha journal, holdings and stops. */
export const tradeCoachTool: ToolDefinition<Record<string, never>> = {
  name: "trade_coach",
  description:
    "Review the user's own trading from Zerodha: win rate, average win vs loss, expectancy, over-trading, averaging down, concentration, missing stop-losses — 'where am I lacking in trading', 'how can I improve my trades', 'review my trading', 'am I a good trader'. " +
    "Discuss the top 2–3 notes honestly and specifically, with the fix for each; mention a strength if there is one. Coaching, not advice to buy or sell anything.",
  schema: z.object({}).strict() as unknown as z.ZodType<Record<string, never>>,
  inputSchema: { type: "object", properties: {} },
  agentScope: "jarvis",
  activityLabel: "Reviewing your trades",
  async execute(_i, ctx) {
    try {
      const [fills, hs, gtts, m] = await Promise.all([kiteSyncTrades(ctx.userId), kiteHoldings(ctx.userId), kiteGtts(ctx.userId).catch(() => []), kiteMargins(ctx.userId).catch(() => null)]);
      const holdings = hs.map((h) => ({ symbol: h.tradingsymbol, qty: h.quantity + (h.t1_quantity ?? 0), avg: h.average_price, last: h.last_price, pnl: h.pnl }));
      const stopsOn = gtts.filter((g) => g.status === "active" && g.orders?.some((o) => o.transaction_type === "SELL")).map((g) => String(g.condition?.tradingsymbol ?? ""));
      const capital = (m?.equity?.net ?? 0) + holdings.reduce((t, h) => t + h.qty * h.last, 0);
      const rep = coach({ fills, holdings, stopsOn, capital: capital || null });
      const top = rep.notes[0];
      return { data: rep, summary: top ? `${rep.notes.length} things to work on — biggest: ${top.area}: ${top.finding}` : "No weak spots found in your recent trades." };
    } catch (e) { return offline(e); }
  },
};
