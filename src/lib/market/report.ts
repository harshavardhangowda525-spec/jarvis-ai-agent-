import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Candle } from "@/lib/mike/types";
import { env } from "@/lib/env";
import { kiteCandles, kiteHoldings, kiteQuote } from "@/lib/kite";
import { analyse, marketSymbol, type Driver, type Flows, type MarketReport } from "./analysis";

/**
 * Live data for the market page: Yahoo Finance (free, may lag ~15 min) for the
 * ETF and its drivers, NSE's public FII/DII numbers when NSE answers. Nothing
 * is invented — a missing feed just drops out of the page.
 */

type FetchFn = typeof fetch;
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const HOSTS = ["https://query1.finance.yahoo.com", "https://query2.finance.yahoo.com"];

export const DRIVERS: { id: string; yahoo: string; name: string; unit?: Driver["unit"] }[] = [
  { id: "nifty", yahoo: "^NSEI", name: "Nifty 50" },
  { id: "bank", yahoo: "^NSEBANK", name: "Bank Nifty" },
  { id: "it", yahoo: "^CNXIT", name: "Nifty IT" },
  { id: "nasdaq", yahoo: "^IXIC", name: "US · Nasdaq" },
  { id: "spx", yahoo: "^GSPC", name: "US · S&P 500" },
  { id: "crude", yahoo: "BZ=F", name: "Brent crude", unit: "price" },
  { id: "usdinr", yahoo: "INR=X", name: "USD / INR", unit: "price" },
  { id: "vix", yahoo: "^INDIAVIX", name: "India VIX", unit: "price" },
  { id: "nikkei", yahoo: "^N225", name: "Nikkei" },
];

interface Chart { candles: Candle[]; price: number | null; prevClose: number | null; open: boolean; exchange: string }

export async function yahooChart(symbol: string, interval: string, range: string, f: FetchFn = fetch): Promise<Chart | null> {
  for (const host of HOSTS) {
    try {
      const r = await f(`${host}/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${interval}&range=${range}&includePrePost=false`, {
        headers: { "User-Agent": UA, Accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(8000),
      });
      if (!r.ok) { if (r.status === 404) return null; continue; }
      const res = (await r.json())?.chart?.result?.[0];
      if (!res) continue;
      const ts: number[] = res.timestamp ?? [];
      const q = res.indicators?.quote?.[0] ?? {};
      const candles: Candle[] = [];
      for (let i = 0; i < ts.length; i++) {
        const o = q.open?.[i], h = q.high?.[i], l = q.low?.[i], c = q.close?.[i];
        if ([o, h, l, c].some((x) => typeof x !== "number" || !Number.isFinite(x))) continue;
        candles.push({ t: ts[i] * 1000, o, h, l, c, v: Number(q.volume?.[i]) || 0 });
      }
      const m = res.meta ?? {};
      const p = m.currentTradingPeriod?.regular;
      const now = Date.now() / 1000;
      return {
        candles,
        price: Number.isFinite(m.regularMarketPrice) ? m.regularMarketPrice : null,
        prevClose: Number.isFinite(m.previousClose) ? m.previousClose : null,
        open: p ? now >= p.start && now <= p.end : false,
        exchange: String(m.fullExchangeName ?? m.exchangeName ?? "NSE"),
      };
    } catch { /* next host */ }
  }
  return null;
}

/** A driver's day move from its daily bars (last close vs the one before). */
export function driverFrom(d: (typeof DRIVERS)[number], c: Chart | null): Driver | null {
  const bars = c?.candles ?? [];
  if (bars.length < 2) return null;
  const last = c?.price ?? bars[bars.length - 1].c;
  // Yahoo's last daily bar is today's (live) bar — compare with the previous session's close
  const prev = bars[bars.length - 2].c;
  return { id: d.id, name: d.name, last: Math.round(last * 100) / 100, changePct: Math.round(((last - prev) / prev) * 10000) / 100, spark: bars.slice(-15).map((b) => Math.round(b.c * 100) / 100), ...(d.unit ? { unit: d.unit } : {}) };
}

/** NSE's provisional FII / DII cash numbers (₹ crore). Needs NSE's cookies first; null when NSE refuses. */
let flowsCache: { at: number; v: Flows | null } | null = null;
export function parseFlows(rows: unknown): Flows | null {
  if (!Array.isArray(rows)) return null;
  const num = (x: unknown) => Number(String(x ?? "").replace(/,/g, ""));
  const fii = rows.find((r) => /FII|FPI/i.test(String((r as { category?: unknown }).category)));
  const dii = rows.find((r) => /DII/i.test(String((r as { category?: unknown }).category)));
  if (!fii || !dii) return null;
  const a = num((fii as { netValue?: unknown }).netValue), b = num((dii as { netValue?: unknown }).netValue);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return { date: String((fii as { date?: unknown }).date ?? ""), fii: a, dii: b };
}
async function nseFlows(f: FetchFn = fetch): Promise<Flows | null> {
  if (flowsCache && Date.now() - flowsCache.at < 20 * 60_000) return flowsCache.v;
  let v: Flows | null = null;
  try {
    const home = await f("https://www.nseindia.com/", { headers: { "User-Agent": UA, Accept: "text/html" }, signal: AbortSignal.timeout(4000) });
    const raw = (home.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie?.() ?? [home.headers.get("set-cookie") ?? ""];
    const cookie = raw.map((c) => c.split(";")[0]).filter(Boolean).join("; ");
    const r = await f("https://www.nseindia.com/api/fiidiiTradeReact", { headers: { "User-Agent": UA, Accept: "application/json", Referer: "https://www.nseindia.com/", ...(cookie ? { Cookie: cookie } : {}) }, signal: AbortSignal.timeout(4000) });
    if (r.ok) v = parseFlows(await r.json());
  } catch { v = null; }
  flowsCache = { at: Date.now(), v };
  return v;
}

const cache = new Map<string, { at: number; r: MarketReport }>();

/** The whole analysis for a symbol (cached 45 s, so the page and the voice answer share one fetch). */
export async function marketReport(raw?: string | null, f: FetchFn = fetch, o: { kiteUserId?: string | null } = {}): Promise<MarketReport> {
  const s = marketSymbol(raw);
  const ck = `${s.symbol}:${o.kiteUserId ? "kite" : "free"}`;
  const hit = cache.get(ck);
  if (hit && Date.now() - hit.at < (o.kiteUserId ? 15_000 : 45_000)) return hit.r;
  const [daily, intra, flows, kite, ...drv] = await Promise.all([
    yahooChart(s.yahoo, "1d", "1y", f),
    yahooChart(s.yahoo, "15m", "5d", f),
    nseFlows(f),
    o.kiteUserId && !s.yahoo.startsWith("^") ? kiteLive(o.kiteUserId, s.symbol) : Promise.resolve(null),
    ...DRIVERS.map((d) => yahooChart(d.yahoo, "1d", "1mo", f)),
  ]);
  if (!daily || daily.candles.length < 30) throw new Error(`Couldn't get live prices for ${s.symbol} right now (Yahoo Finance didn't answer).`);
  const drivers = DRIVERS.map((d, i) => driverFrom(d, drv[i] as Chart | null)).filter((d): d is Driver => !!d && d.id !== (s.yahoo === "^NSEI" ? "nifty" : ""));
  // Zerodha (when connected): the real-time price and exchange-accurate 15-minute bars
  const intraday = kite?.intraday.length ? kite.intraday : intra?.candles ?? [];
  const r = analyse({
    symbol: s.symbol, name: s.name, daily: daily.candles, intraday,
    price: kite?.price ?? daily.price, prevClose: kite?.prevClose ?? (daily.candles.length >= 2 ? daily.candles[daily.candles.length - 2].c : daily.prevClose),
    drivers, flows, asOf: kite ? Date.now() : (intra?.candles.at(-1)?.t ?? daily.candles.at(-1)!.t),
    freshness: daily.open ? "live" : "closed",
    note: kite ? (daily.open ? "Zerodha · real-time" : "Zerodha · market closed") : daily.open ? `${daily.exchange} · free feed, may lag up to 15 min` : `${daily.exchange} closed · last session's prices`,
  });
  cache.set(ck, { at: Date.now(), r });
  return r;
}

async function kiteLive(userId: string, symbol: string): Promise<{ price: number; prevClose: number | null; intraday: Candle[] } | null> {
  try {
    const q = await kiteQuote(userId, symbol);
    if (!q || !(q.last_price > 0)) return null;
    const intraday = await kiteCandles(userId, q.instrument_token, "15minute", 7).catch(() => [] as Candle[]);
    return { price: q.last_price, prevClose: q.ohlc?.close && q.ohlc.close > 0 ? q.ohlc.close : null, intraday };
  } catch { return null; } // Zerodha logged out → the free feed, silently
}

/** Your own stake in this symbol (Zerodha), for the page and the voice answer. */
export interface MyPosition { units: number; avg: number; pnl: number; pnlPct: number; value: number; atStop: number; atTarget: number; rr: number | null }
export async function myPosition(userId: string, symbol: string, r: MarketReport): Promise<MyPosition | null> {
  try {
    const hs = await kiteHoldings(userId);
    const h = hs.find((x) => x.tradingsymbol === symbol);
    const units = h ? (h.quantity || 0) + (h.t1_quantity || 0) : 0;
    if (!h || units <= 0) return null;
    const price = r.price, avg = h.average_price;
    const atStop = Math.round((r.signal.stopLoss - price) * units), atTarget = Math.round((r.signal.target - price) * units);
    return { units, avg: Math.round(avg * 100) / 100, pnl: Math.round((price - avg) * units), pnlPct: Math.round(((price - avg) / avg) * 10000) / 100, value: Math.round(price * units), atStop, atTarget, rr: atStop < 0 ? Math.round((atTarget / -atStop) * 100) / 100 : null };
  } catch { return null; }
}

/** A read-only key for the page (market data only, valid today + tomorrow) so a fresh Edge window opens it without signing in. */
export function marketKey(symbol: string, secret: string, now = Date.now(), dayOffset = 0): string {
  const day = Math.floor(now / 86_400_000) + dayOffset;
  return createHmac("sha256", `market:${secret}`).update(`${symbol.toUpperCase()}:${day}`).digest("base64url").slice(0, 22);
}
export function marketKeyOk(symbol: string, key: string | null | undefined, secret: string, now = Date.now()): boolean {
  if (!key || secret.length < 16) return false;
  return [0, -1].some((o) => {
    const want = Buffer.from(marketKey(symbol, secret, now, o)), got = Buffer.from(key);
    return want.length === got.length && timingSafeEqual(want, got);
  });
}

/** The page's address, with today's key so a fresh Edge window opens it straight away. */
export function marketPageUrl(symbol: string): string {
  const s = marketSymbol(symbol).symbol;
  // on the laptop: the laptop's own JARVIS (fresh Zerodha data, works even if .env.local points APP_URL at the cloud)
  const base = process.platform === "win32" ? `http://localhost:${process.env.PORT || 3000}` : env.appUrl;
  return `${base}/market/${s}${env.authSecret.length >= 16 ? `?k=${marketKey(s, env.authSecret)}` : ""}`;
}
