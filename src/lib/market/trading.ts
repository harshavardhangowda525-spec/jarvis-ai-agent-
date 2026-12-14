/**
 * Your trades, measured: position risk / reward for the units you buy, round-trip results from
 * your fills, and a coach that says plainly where you're losing edge. Pure (tested) — no advice,
 * no orders; JARVIS explains, you decide.
 */

export interface Fill { id: string; symbol: string; side: "BUY" | "SELL"; qty: number; price: number; at: number }
export interface HoldingLite { symbol: string; qty: number; avg: number; last: number; pnl: number }

const r2 = (n: number) => Math.round(n * 100) / 100;
const inr = (n: number) => `₹${Math.round(Math.abs(n)).toLocaleString("en-IN")}`;

export interface RiskPlan {
  units: number; entry: number; stop: number; target: number;
  cost: number; risk: number; reward: number; rr: number; riskPct: number | null;
  breakEvenWinRate: number;
  maxUnitsFor: { pct: number; units: number }[];
  verdict: "good" | "ok" | "poor" | "invalid";
  line: string;
}

/**
 * Units (or a ₹ amount) at an entry, with a stop and target → ₹ at risk, ₹ to gain, R:R, and how many
 * units keep the loss at 1% / 2% of your capital. Costs ≈ 0.1% round trip (STT, charges) are included.
 */
export function riskPlan(i: { units?: number | null; amount?: number | null; entry: number; stop: number; target: number; capital?: number | null; costPct?: number }): RiskPlan {
  const { entry, stop, target } = i;
  const costPct = i.costPct ?? 0.1;
  const units = Math.max(0, Math.floor(i.units ?? (i.amount ? i.amount / entry : 0)));
  const bad = !(entry > 0) || !(stop > 0) || !(target > 0) || stop >= entry || target <= entry || units <= 0;
  const fees = (entry * units * costPct) / 100;
  const risk = r2((entry - stop) * units + fees), reward = r2((target - entry) * units - fees);
  const rr = bad ? 0 : r2(reward / Math.max(risk, 0.01));
  const capital = i.capital && i.capital > 0 ? i.capital : null;
  const perUnit = entry - stop + (entry * costPct) / 100;
  const maxUnitsFor = capital && perUnit > 0 ? [1, 2].map((pct) => ({ pct, units: Math.floor((capital * pct) / 100 / perUnit) })) : [];
  const verdict = bad ? "invalid" : rr >= 2 ? "good" : rr >= 1.3 ? "ok" : "poor";
  const riskPct = capital && !bad ? r2((risk / capital) * 100) : null;
  const line = bad
    ? (units <= 0 ? "Tell me how many units (or how much money)." : "The stop must be below the entry and the target above it.")
    : `${units} units at ₹${entry}: you risk ${inr(risk)} to make ${inr(reward)} — ${rr}:1. ` +
      (verdict === "good" ? "Good trade shape." : verdict === "ok" ? "Acceptable, but tighten the entry or wait for a lower price." : "Poor — the downside is too big for the upside; wait for a better price.") +
      (riskPct != null ? ` That's ${riskPct}% of your capital${riskPct > 2 ? " — more than the 2% most traders cap a single trade at" : ""}.` : "");
  return { units, entry, stop, target, cost: r2(entry * units), risk, reward, rr, riskPct, breakEvenWinRate: bad ? 0 : Math.round((1 / (1 + rr)) * 100), maxUnitsFor, verdict, line };
}

export interface RoundTrip { symbol: string; qty: number; buy: number; sell: number; pnl: number; pct: number; heldDays: number; openedAt: number; closedAt: number }

/** FIFO-matched buy → sell round trips from your fills (oldest first). */
export function roundTrips(fills: Fill[]): RoundTrip[] {
  const lots = new Map<string, { qty: number; price: number; at: number }[]>();
  const out: RoundTrip[] = [];
  for (const f of [...fills].sort((a, b) => a.at - b.at)) {
    const q = lots.get(f.symbol) ?? [];
    if (f.side === "BUY") { q.push({ qty: f.qty, price: f.price, at: f.at }); lots.set(f.symbol, q); continue; }
    let left = f.qty;
    while (left > 0 && q.length) {
      const lot = q[0], take = Math.min(left, lot.qty);
      out.push({ symbol: f.symbol, qty: take, buy: lot.price, sell: f.price, pnl: r2((f.price - lot.price) * take), pct: r2(((f.price - lot.price) / lot.price) * 100), heldDays: r2((f.at - lot.at) / 86_400_000), openedAt: lot.at, closedAt: f.at });
      lot.qty -= take; left -= take;
      if (lot.qty <= 0) q.shift();
    }
  }
  return out;
}

export interface CoachNote { area: string; finding: string; fix: string; severity: 1 | 2 | 3 }
export interface CoachReport {
  stats: { trades: number; wins: number; losses: number; winRate: number | null; avgWinPct: number | null; avgLossPct: number | null; expectancy: number | null; netPnl: number; holdingsValue: number; unrealised: number };
  notes: CoachNote[];
  strengths: string[];
}

/** Where you're lacking and how to fix it — from your round trips, holdings, stops and fills. */
export function coach(i: { fills: Fill[]; holdings: HoldingLite[]; stopsOn: string[]; capital?: number | null; now?: number }): CoachReport {
  const now = i.now ?? Date.now();
  const rt = roundTrips(i.fills);
  const wins = rt.filter((t) => t.pnl > 0), losses = rt.filter((t) => t.pnl <= 0);
  const avg = (a: number[]) => (a.length ? r2(a.reduce((s, x) => s + x, 0) / a.length) : null);
  const avgWin = avg(wins.map((t) => t.pct)), avgLoss = avg(losses.map((t) => t.pct));
  const winRate = rt.length ? Math.round((wins.length / rt.length) * 100) : null;
  const expectancy = winRate != null && avgWin != null && avgLoss != null ? r2((winRate / 100) * avgWin + (1 - winRate / 100) * avgLoss) : winRate != null ? avg(rt.map((t) => t.pct)) : null;
  const holdingsValue = r2(i.holdings.reduce((s, h) => s + h.qty * h.last, 0));
  const unrealised = r2(i.holdings.reduce((s, h) => s + h.pnl, 0));
  const notes: CoachNote[] = [];
  const strengths: string[] = [];

  if (rt.length >= 4 && avgWin != null && avgLoss != null && Math.abs(avgLoss) > avgWin * 1.2) {
    notes.push({ area: "Cutting losses", finding: `Your average loss (${avgLoss}%) is bigger than your average win (+${avgWin}%).`, fix: "Set the stop-loss before you buy (a GTT in Kite) and don't move it lower. Take partial profit at target instead of hoping for more.", severity: 3 });
  } else if (rt.length >= 4 && avgWin != null && avgLoss != null && avgWin >= Math.abs(avgLoss) * 1.5) strengths.push(`Winners (+${avgWin}%) are bigger than losers (${avgLoss}%) — good discipline.`);
  if (rt.length >= 6 && winRate != null && winRate < 40) notes.push({ area: "Entries", finding: `Only ${winRate}% of your trades closed in profit.`, fix: "Buy near support (the green buy zone), not after a big green day. Waiting for the WAIT → BUY signal usually lifts the hit rate.", severity: 2 });
  else if (rt.length >= 6 && winRate != null && winRate >= 55) strengths.push(`${winRate}% of your trades were winners.`);
  const quickLosses = losses.filter((t) => t.heldDays < 1).length;
  if (quickLosses >= 3 && quickLosses >= losses.length * 0.5) notes.push({ area: "Over-trading", finding: `${quickLosses} of your losing trades were closed the same day.`, fix: "Same-day in-and-out is where charges and noise eat you. Trade fewer, bigger-conviction setups; give a position room until stop or target.", severity: 2 });
  // buys on many separate days in the same falling stock = averaging down
  const bySym = new Map<string, Fill[]>();
  for (const f of i.fills) if (f.side === "BUY") bySym.set(f.symbol, [...(bySym.get(f.symbol) ?? []), f]);
  for (const [sym, buys] of bySym) {
    const s = [...buys].sort((a, b) => a.at - b.at);
    let down = 0;
    for (let k = 1; k < s.length; k++) if (s[k].price < s[k - 1].price * 0.98 && s[k].at - s[k - 1].at > 86_400_000 / 2) down++;
    if (down >= 3) { notes.push({ area: "Averaging down", finding: `You kept buying ${sym} as it fell (${down + 1} lower buys).`, fix: "Averaging down is fine for an index ETF on a plan (fixed amount, fixed dates) — risky for a single stock. Decide the levels in advance.", severity: sym.endsWith("BEES") ? 1 : 2 }); break; }
  }
  if (holdingsValue > 0) {
    const top = [...i.holdings].sort((a, b) => b.qty * b.last - a.qty * a.last)[0];
    const share = (top.qty * top.last) / holdingsValue;
    if (share > 0.5 && i.holdings.length > 1 && !/BEES$/.test(top.symbol)) notes.push({ area: "Concentration", finding: `${top.symbol} is ${Math.round(share * 100)}% of your holdings.`, fix: "One stock this big can sink the whole portfolio. Cap a single stock at ~20–25%; index ETFs like NIFTYBEES can be the core.", severity: 2 });
    const bleeding = i.holdings.filter((h) => h.avg > 0 && (h.last - h.avg) / h.avg < -0.08 && !i.stopsOn.includes(h.symbol));
    if (bleeding.length) notes.push({ area: "Stops", finding: `${bleeding.map((h) => `${h.symbol} (${r2(((h.last - h.avg) / h.avg) * 100)}%)`).join(", ")} ${bleeding.length > 1 ? "are" : "is"} down over 8% with no stop-loss set.`, fix: "Decide now: a GTT stop at the level that proves you wrong, or a written reason to hold. Don't let a loss drift.", severity: 3 });
    const noStops = i.holdings.filter((h) => !i.stopsOn.includes(h.symbol) && !/BEES$/.test(h.symbol));
    if (noStops.length && !bleeding.length) notes.push({ area: "Stops", finding: `No stop-loss (GTT) on ${noStops.slice(0, 4).map((h) => h.symbol).join(", ")}.`, fix: "A GTT stop in Kite protects you when you're away (gym, sleep, meetings).", severity: 1 });
    if (i.capital && i.capital > 0) {
      const big = i.holdings.find((h) => h.qty * h.last > i.capital! * 0.4 && !/BEES$/.test(h.symbol));
      if (big) notes.push({ area: "Position size", finding: `${big.symbol} is over 40% of your capital.`, fix: "Size so that hitting the stop costs at most 1–2% of capital — the risk calculator gives the exact units.", severity: 2 });
    }
  }
  const recent = i.fills.filter((f) => now - f.at < 30 * 86_400_000);
  if (recent.length >= 40) notes.push({ area: "Frequency", finding: `${recent.length} trades in 30 days.`, fix: "That's a lot of charges and decisions. Fewer, planned trades with R:R ≥ 2 usually do better.", severity: 1 });
  if (!rt.length && !i.holdings.length) notes.push({ area: "Data", finding: "No trades or holdings yet from Zerodha.", fix: "Once you trade, JARVIS keeps a journal (Kite only shows today) and this report fills in.", severity: 1 });
  notes.sort((a, b) => b.severity - a.severity);
  return {
    stats: { trades: rt.length, wins: wins.length, losses: losses.length, winRate, avgWinPct: avgWin, avgLossPct: avgLoss, expectancy, netPnl: r2(rt.reduce((s, t) => s + t.pnl, 0)), holdingsValue, unrealised },
    notes, strengths,
  };
}
