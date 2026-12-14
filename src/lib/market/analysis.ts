import { atr, rsi, sma } from "@/lib/mike/indicators";
import type { Candle } from "@/lib/mike/types";

/**
 * The NIFTYBEES (or any Indian index / ETF / stock) "whole analysis" page:
 * trend, why it's moving, who's in control, and a BUY / WAIT / SELL read
 * with buy-below, target and stop-loss. Pure — every number comes from real
 * candles and real driver quotes passed in (tested). Never advice, never an order.
 */

export type Verdict = "BUY" | "WAIT" | "SELL";
export interface Driver { id: string; name: string; last: number; changePct: number; spark: number[]; unit?: "pct" | "price" | "rupee" }
export interface Flows { date: string; fii: number; dii: number }
export interface Reason { bold: string; text: string; tone: "up" | "down" | "flat" }
export interface MarketInput {
  symbol: string;
  name: string;
  daily: Candle[];        // ~1y of daily bars (oldest first)
  intraday: Candle[];     // last few sessions, 15-minute bars
  price?: number | null;  // live quote if fresher than the last bar
  prevClose?: number | null;
  drivers: Driver[];
  flows: Flows | null;
  asOf: number;
  freshness: string;
  note: string;
}
export interface MarketReport {
  symbol: string; name: string; asOf: number; freshness: string; note: string;
  price: number; change: number; changePct: number;
  move: "falling" | "rising" | "flat";
  trend: { label: "uptrend" | "downtrend" | "sideways"; score: number; line: string };
  chart: { t: number; c: number; v: number }[];
  levels: { support: number; resistance: number; vwap: number | null };
  signal: { verdict: Verdict; confidence: number; horizon: string; buyBelow: number; target: number; stopLoss: number; line: string };
  pressure: { sellers: number; buyers: number; volVsAvg: number | null };
  indicators: { rsi: number | null; sma20: number | null; sma50: number | null; sma200: number | null };
  reasons: Reason[];
  drivers: Driver[];
  flows: Flows | null;
  summary: string;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const fin = (n: number | undefined | null): n is number => typeof n === "number" && Number.isFinite(n);
const lastOf = (a: number[]) => { for (let i = a.length - 1; i >= 0; i--) if (fin(a[i])) return a[i]; return null; };
const pct = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toFixed(Math.abs(n) >= 10 ? 1 : 2).replace(/\.?0+$/, "") || "0"}%`;
export const crore = (n: number) => `${n < 0 ? "−" : "+"}₹${Math.abs(Math.round(n)).toLocaleString("en-IN")} cr`;
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));

/** Swing levels: the nearest pivot low under the price / pivot high above it (last ~60 sessions). */
export function levels(daily: Candle[], price: number): { support: number; resistance: number } {
  const bars = daily.slice(-60);
  const lows: number[] = [], highs: number[] = [];
  for (let i = 2; i < bars.length - 2; i++) {
    const b = bars[i];
    if (b.l <= Math.min(bars[i - 1].l, bars[i - 2].l, bars[i + 1].l, bars[i + 2].l)) lows.push(b.l);
    if (b.h >= Math.max(bars[i - 1].h, bars[i - 2].h, bars[i + 1].h, bars[i + 2].h)) highs.push(b.h);
  }
  const recent = bars.slice(-20);
  const minLow = Math.min(...recent.map((b) => b.l), price), maxHigh = Math.max(...recent.map((b) => b.h), price);
  const below = lows.filter((l) => l < price * 0.998);
  const above = highs.filter((h) => h > price * 1.002);
  const support = below.length ? Math.max(...below) : minLow < price ? minLow : price * 0.98;
  const resistance = above.length ? Math.min(...above) : maxHigh > price ? maxHigh : price * 1.02;
  return { support: r2(support), resistance: r2(resistance) };
}

/** Who's in control: up-day volume vs down-day volume over the last 10 sessions (today included). */
export function pressure(daily: Candle[]): { sellers: number; buyers: number; volVsAvg: number | null } {
  const last = daily.slice(-10);
  let up = 0, down = 0;
  for (let i = 0; i < last.length; i++) {
    const b = last[i], prev = i ? last[i - 1].c : b.o;
    const v = b.v || 1;
    if (b.c >= prev) up += v; else down += v;
  }
  const total = up + down || 1;
  const sellers = Math.round((down / total) * 100);
  const vols = daily.slice(-21, -1).map((b) => b.v).filter((v) => v > 0);
  const avg = vols.length ? vols.reduce((s, v) => s + v, 0) / vols.length : 0;
  const today = daily.at(-1)?.v ?? 0;
  return { sellers, buyers: 100 - sellers, volVsAvg: avg > 0 && today > 0 ? r2(today / avg) : null };
}

const DRIVER_WEIGHT: Record<string, number> = { nifty: 0, nasdaq: 1, spx: 0.8, bank: 1.1, it: 0.9, crude: 0.7, usdinr: 0.8, vix: 0.6, nikkei: 0.4 };

/** The 3 strongest reasons for today's move, in plain English, pointing the same way as the move. */
export function reasons(move: "falling" | "rising" | "flat", drivers: Driver[], flows: Flows | null, tech: { price: number; sma20: number | null; sma50: number | null; rsi: number | null; volVsAvg: number | null }): Reason[] {
  const out: (Reason & { w: number })[] = [];
  const against: (Reason & { w: number })[] = [];
  const d = (id: string) => drivers.find((x) => x.id === id);
  const dir = move === "falling" ? -1 : move === "rising" ? 1 : 0;
  // impact on Nifty: + helps, − hurts
  const add = (impact: number, w: number, r: Reason) => { (dir === 0 || Math.sign(impact) === dir ? out : against).push({ ...r, w: Math.abs(w) }); };
  if (flows) {
    if (Math.abs(flows.fii) >= 300) add(Math.sign(flows.fii), Math.abs(flows.fii) / 600, { bold: `FIIs ${flows.fii < 0 ? "sold" : "bought"} ₹${Math.abs(Math.round(flows.fii)).toLocaleString("en-IN")} cr`, text: flows.fii < 0 ? "— foreign funds pulling money out of Indian stocks." : "— foreign money coming in, fuelling the move.", tone: flows.fii < 0 ? "down" : "up" });
    if (Math.abs(flows.dii) >= 300) add(Math.sign(flows.dii), Math.abs(flows.dii) / 900, { bold: `DIIs ${flows.dii < 0 ? "sold" : "bought"} ₹${Math.abs(Math.round(flows.dii)).toLocaleString("en-IN")} cr`, text: flows.dii > 0 ? "— Indian funds (SIP money) buying and cushioning any fall." : "— even domestic funds were net sellers.", tone: flows.dii < 0 ? "down" : "up" });
  }
  const us = d("nasdaq") ?? d("spx");
  if (us && Math.abs(us.changePct) >= 0.4) add(Math.sign(us.changePct), Math.abs(us.changePct) * DRIVER_WEIGHT.nasdaq, { bold: `US tech ${us.changePct < 0 ? "fell" : "rose"} ${pct(Math.abs(us.changePct)).replace("+", "")}`, text: us.changePct < 0 ? "overnight — global mood weak, India opened under pressure." : "overnight — risk appetite up, India followed.", tone: us.changePct < 0 ? "down" : "up" });
  const bank = d("bank"), it = d("it");
  if (bank && it && Math.sign(bank.changePct) === Math.sign(it.changePct) && Math.abs(bank.changePct) + Math.abs(it.changePct) >= 0.8) {
    add(Math.sign(bank.changePct), (Math.abs(bank.changePct) + Math.abs(it.changePct)) * 0.8, { bold: `Banks ${pct(bank.changePct)}, IT ${pct(it.changePct)}`, text: `— together about half of Nifty, so they ${bank.changePct < 0 ? "dragged" : "lifted"} the whole index.`, tone: bank.changePct < 0 ? "down" : "up" });
  } else {
    if (bank && Math.abs(bank.changePct) >= 0.5) add(Math.sign(bank.changePct), Math.abs(bank.changePct) * DRIVER_WEIGHT.bank, { bold: `Bank Nifty ${pct(bank.changePct)}`, text: `— banks are the heaviest block in Nifty (~35%).`, tone: bank.changePct < 0 ? "down" : "up" });
    if (it && Math.abs(it.changePct) >= 0.6) add(Math.sign(it.changePct), Math.abs(it.changePct) * DRIVER_WEIGHT.it, { bold: `Nifty IT ${pct(it.changePct)}`, text: `— IT is ~13% of Nifty and tracks US tech.`, tone: it.changePct < 0 ? "down" : "up" });
  }
  const crude = d("crude");
  if (crude && Math.abs(crude.changePct) >= 1) add(-Math.sign(crude.changePct), Math.abs(crude.changePct) * DRIVER_WEIGHT.crude, { bold: `Crude ${pct(crude.changePct)}`, text: crude.changePct > 0 ? "— India imports most of its oil, so costlier crude hurts." : "— cheaper oil is good for India's import bill.", tone: crude.changePct > 0 ? "down" : "up" });
  const inr = d("usdinr");
  if (inr && Math.abs(inr.changePct) >= 0.2) add(-Math.sign(inr.changePct), Math.abs(inr.changePct) * 3 * DRIVER_WEIGHT.usdinr, { bold: `Rupee ${inr.changePct > 0 ? "weaker" : "stronger"} at ${inr.last.toFixed(2)}`, text: inr.changePct > 0 ? "— a falling rupee pushes foreign investors out." : "— a stronger rupee keeps foreign money comfortable.", tone: inr.changePct > 0 ? "down" : "up" });
  const vix = d("vix");
  if (vix && Math.abs(vix.changePct) >= 4) add(-Math.sign(vix.changePct), Math.abs(vix.changePct) / 6, { bold: `India VIX ${pct(vix.changePct)}`, text: vix.changePct > 0 ? "— fear gauge rising, traders are hedging." : "— fear cooling off, calmer market.", tone: vix.changePct > 0 ? "down" : "up" });
  // technical colour
  if (tech.sma20 != null) {
    const below = tech.price < tech.sma20;
    add(below ? -1 : 1, 0.5, { bold: below ? "Below its 20-day average" : "Above its 20-day average", text: below ? `(₹${tech.sma20.toFixed(2)}) — short-term sellers in charge.` : `(₹${tech.sma20.toFixed(2)}) — short-term buyers in charge.`, tone: below ? "down" : "up" });
  }
  if (tech.volVsAvg != null && tech.volVsAvg >= 1.3) add(dir || 1, 0.45, { bold: `Volume ${tech.volVsAvg.toFixed(1)}× normal`, text: dir < 0 ? "— heavy selling, not a quiet dip." : "— strong participation behind the move.", tone: dir < 0 ? "down" : "up" });
  if (tech.rsi != null && (tech.rsi < 35 || tech.rsi > 68)) add(tech.rsi < 35 ? -1 : 1, 0.4, { bold: `RSI ${Math.round(tech.rsi)}`, text: tech.rsi < 35 ? "— oversold; bounces often start around here." : "— overbought; the move is stretched.", tone: tech.rsi < 35 ? "down" : "up" });
  out.sort((a, b) => b.w - a.w);
  against.sort((a, b) => b.w - a.w);
  const seen = new Set<string>();
  const uniq = (r: Reason) => (seen.has(r.bold) ? false : (seen.add(r.bold), true));
  const picked: Reason[] = out.filter(uniq).slice(0, 3).map(({ w: _w, ...r }) => r);
  // fewer than 3 pushing the move → the strongest thing pushing back ("But DIIs bought …")
  if (picked.length < 3 && picked.length && dir !== 0) {
    const c = against.filter((r) => r.w >= 0.5).find(uniq);
    if (c) picked.push({ bold: `But ${c.bold.replace(/^[A-Z](?![A-Z])/, (x) => x.toLowerCase())}`, text: c.text, tone: c.tone });
  }
  if (!picked.length) picked.push({ bold: "No single big driver", text: "— a quiet, range-bound session; flows and global cues are mixed.", tone: "flat" });
  return picked;
}

export function analyse(i: MarketInput): MarketReport {
  const daily = i.daily.filter((b) => [b.o, b.h, b.l, b.c].every(fin));
  if (daily.length < 30) throw new Error("Not enough price history to analyse.");
  const closes = daily.map((b) => b.c);
  const price = fin(i.price) ? i.price : (i.intraday.at(-1)?.c ?? closes[closes.length - 1]);
  const prev = fin(i.prevClose) ? i.prevClose : closes[closes.length - 2];
  const change = r2(price - prev), changePct = r2(((price - prev) / prev) * 100);
  const move = changePct <= -0.2 ? "falling" : changePct >= 0.2 ? "rising" : "flat";
  const s20 = sma(closes, 20), s50 = sma(closes, 50), s200 = sma(closes, 200);
  const sma20 = lastOf(s20), sma50 = lastOf(s50), sma200 = lastOf(s200);
  const rsiNow = lastOf(rsi(closes, 14));
  const atrNow = lastOf(atr(daily, 14)) ?? price * 0.01;
  const slope20 = sma20 != null && fin(s20[s20.length - 6]) ? sma20 - s20[s20.length - 6] : 0;
  let score = 0;
  if (sma20 != null) score += price > sma20 ? 1 : -1;
  if (sma20 != null && sma50 != null) score += sma20 > sma50 ? 1 : -1;
  score += slope20 > 0 ? 1 : slope20 < 0 ? -1 : 0;
  if (sma200 != null) score += price > sma200 ? 0.5 : -0.5;
  const trendLabel = score >= 2 ? "uptrend" : score <= -2 ? "downtrend" : "sideways";
  const lv = levels(daily, price);
  const pr = pressure(daily);
  // the signal (an ETF: BUY = add, SELL = trim / stay out, WAIT = no edge right now)
  const nearSupport = (price - lv.support) / atrNow < 0.8;
  const nearResistance = (lv.resistance - price) / atrNow < 0.6;
  let edge = score;
  if (rsiNow != null) edge += rsiNow < 35 ? 1 : rsiNow > 70 ? -1 : 0;
  if (nearSupport && score > -3) edge += 1;
  if (nearResistance) edge -= 1;
  if (i.flows) edge += clamp(i.flows.fii / 3000, -1, 1) * 0.6;
  edge += pr.sellers >= 60 ? -0.5 : pr.buyers >= 60 ? 0.5 : 0;
  const verdict: Verdict = edge >= 2 ? "BUY" : edge <= -2.5 && sma50 != null && price < sma50 ? "SELL" : "WAIT";
  const confidence = Math.round(clamp(52 + Math.abs(edge) * 7, 52, 86));
  const buyBelow = r2(Math.min(lv.support + atrNow * 0.25, price));
  const target = r2(lv.resistance - price < atrNow ? lv.resistance + atrNow : lv.resistance);
  const stopLoss = r2(lv.support - atrNow * 0.9);
  const sigLine = verdict === "BUY"
    ? `Price is near support in ${trendLabel === "uptrend" ? "an" : "a"} ${trendLabel} — staggered buying below ₹${buyBelow} has a good risk-to-reward to ₹${target}.`
    : verdict === "SELL"
      ? `Below the 50-day average with sellers in control — protect gains; re-look near ₹${lv.support}.`
      : move === "falling"
        ? `Still falling — let it reach the ₹${lv.support} buy zone and hold there before adding.`
        : `No clean edge right now — add near ₹${buyBelow}, or on a close above ₹${lv.resistance}.`;
  const trendLine = trendLabel === "uptrend" ? "Higher highs, price above its rising averages." : trendLabel === "downtrend" ? "Lower highs, price under its falling averages." : "Chopping in a range between support and resistance.";
  // chart: the intraday path (5 sessions), else the last 60 daily closes
  const src = i.intraday.length >= 20 ? i.intraday : daily.slice(-60);
  const chart = src.map((b) => ({ t: b.t, c: r2(b.c), v: b.v }));
  let vwap: number | null = null;
  if (i.intraday.length) {
    const day = new Date(i.intraday.at(-1)!.t + 5.5 * 3600_000).toISOString().slice(0, 10);
    const today = i.intraday.filter((b) => new Date(b.t + 5.5 * 3600_000).toISOString().slice(0, 10) === day);
    const pv = today.reduce((s, b) => s + ((b.h + b.l + b.c) / 3) * (b.v || 0), 0), vv = today.reduce((s, b) => s + (b.v || 0), 0);
    vwap = vv > 0 ? r2(pv / vv) : null;
  }
  const why = reasons(move, i.drivers, i.flows, { price, sma20, sma50, rsi: rsiNow, volVsAvg: pr.volVsAvg });
  const summary = `${i.name} at ₹${price.toFixed(2)} (${pct(changePct)} today), ${trendLabel}. Signal: ${verdict} (${confidence}% confidence) — buy below ₹${buyBelow}, target ₹${target}, stop-loss ₹${stopLoss}. ` +
    `Why: ${why.map((r) => `${r.bold} ${r.text}`.replace(/\s+—\s+/, " — ")).join(" ")} Not financial advice.`;
  return {
    symbol: i.symbol, name: i.name, asOf: i.asOf, freshness: i.freshness, note: i.note,
    price: r2(price), change, changePct, move,
    trend: { label: trendLabel, score: r2(score), line: trendLine },
    chart, levels: { ...lv, vwap },
    signal: { verdict, confidence, horizon: "next 1–2 weeks", buyBelow, target, stopLoss, line: sigLine },
    pressure: pr,
    indicators: { rsi: rsiNow != null ? r2(rsiNow) : null, sma20: sma20 != null ? r2(sma20) : null, sma50: sma50 != null ? r2(sma50) : null, sma200: sma200 != null ? r2(sma200) : null },
    reasons: why, drivers: i.drivers, flows: i.flows, summary,
  };
}

/** What the user said → the Yahoo symbol and a display name. */
export function marketSymbol(raw: string | undefined | null): { symbol: string; yahoo: string; name: string } {
  const s = String(raw ?? "").trim().toUpperCase().replace(/\s+/g, "").replace(/\.(NS|BO)$/, "");
  if (!s || /^NIFTYB(EE|EA)S?$|^NIFTYBEES$|^NIFTYBEAST?$/.test(s)) return { symbol: "NIFTYBEES", yahoo: "NIFTYBEES.NS", name: "Nifty 50 ETF" };
  if (/^(\^?NSEI|NIFTY|NIFTY50)$/.test(s)) return { symbol: "NIFTY", yahoo: "^NSEI", name: "Nifty 50" };
  if (/^(\^?NSEBANK|BANKNIFTY)$/.test(s)) return { symbol: "BANKNIFTY", yahoo: "^NSEBANK", name: "Bank Nifty" };
  if (/^BANKBEES$/.test(s)) return { symbol: "BANKBEES", yahoo: "BANKBEES.NS", name: "Bank Nifty ETF" };
  if (/^GOLDBEES$/.test(s)) return { symbol: "GOLDBEES", yahoo: "GOLDBEES.NS", name: "Gold ETF" };
  const clean = s.replace(/[^A-Z0-9&-]/g, "").slice(0, 20) || "NIFTYBEES";
  return { symbol: clean, yahoo: `${clean}.NS`, name: clean };
}

/**
 * "pull up NiftyBees chart", "give me the whole analysis on Nifty beast", "NiftyBees analysis" → the symbol,
 * so the page opens at once without waiting for the brain. Trade-setup asks (entry / stop loss / 15 minute)
 * go to the brain's chart_prediction instead. Null otherwise. Pure (tested).
 */
export function marketShortcut(text: string): string | null {
  const s = String(text ?? "").toLowerCase().replace(/[^a-z0-9& ]+/g, " ").replace(/\s+/g, " ").trim();
  if (!s || s.length > 160) return null;
  if (/\b(entry|stop ?loss|prediction|predict|\d+ ?(min|minute|m|hour|h)\b|timeframe|backtest|order|buy it|sell it|place)\b/.test(s)) return null;
  const wantsPage = /\b(chart|charts|analysis|analyse|analyze|analytics|pull up|show me|open|bring up|how is|how s|hows|what s happening|whats happening)\b/.test(s);
  if (!wantsPage) return null;
  if (/\bnifty ?(bees|beas|bease|beast|beez|bes|bs|bee|b|bies|bis)\b|\bniftybees\b|\bnifty bee s\b/.test(s)) return "NIFTYBEES";
  if (/\bbank ?nifty\b/.test(s) && /\b(chart|analysis)\b/.test(s)) return "BANKNIFTY";
  if (/\bgold ?bees\b/.test(s)) return "GOLDBEES";
  if (/\bnifty( 50| fifty)?\b/.test(s) && /\b(chart|analysis)\b/.test(s)) return "NIFTY";
  return null;
}

/** The spoken version: price + move, the signal with its levels, the main reason. */
export function spokenReport(r: MarketReport): string {
  const name = r.symbol === "NIFTYBEES" ? "Nifty BeES" : r.name;
  const mv = r.move === "flat" ? `flat today at ₹${r.price.toFixed(2)}` : `${r.move === "falling" ? "down" : "up"} ${Math.abs(r.changePct).toFixed(2)}% at ₹${r.price.toFixed(2)}`;
  const main = r.reasons[0] ? ` Main reason: ${r.reasons[0].bold.replace(/₹([\d,]+) cr/, "₹$1 crore")}.` : "";
  return `${name} is ${mv}, in ${r.trend.label === "uptrend" ? "an" : "a"} ${r.trend.label}. My read: ${r.signal.verdict}, ${r.signal.confidence}% confidence — buy below ${r.signal.buyBelow}, target ${r.signal.target}, stop-loss ${r.signal.stopLoss}.${main} Analysis only, not financial advice.`;
}
