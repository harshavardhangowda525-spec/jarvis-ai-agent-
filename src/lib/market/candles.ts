import "server-only";
import type { Candle } from "@/lib/mike/types";
import { kiteCandles, kiteQuote } from "@/lib/kite";
import { marketSymbol } from "./analysis";
import { yahooChart } from "./report";

/**
 * Real candles for the market page's chart. Zerodha (Kite Connect) when you're logged in: exchange
 * real-time, the forming candle updated with the live price. Otherwise Yahoo's free feed, which NSE
 * delays (~15 min) — the page says so plainly, because an intraday trader can't use stale candles.
 */
export type Tf = "1m" | "5m" | "15m" | "1d";
export const TFS: Tf[] = ["1m", "5m", "15m", "1d"];
const KITE: Record<Tf, { interval: "minute" | "5minute" | "15minute" | "day"; days: number }> = {
  "1m": { interval: "minute", days: 3 }, "5m": { interval: "5minute", days: 10 }, "15m": { interval: "15minute", days: 25 }, "1d": { interval: "day", days: 400 },
};
const YAHOO: Record<Tf, { interval: string; range: string }> = {
  "1m": { interval: "1m", range: "2d" }, "5m": { interval: "5m", range: "5d" }, "15m": { interval: "15m", range: "1mo" }, "1d": { interval: "1d", range: "1y" },
};
const STEP: Record<Tf, number> = { "1m": 60_000, "5m": 300_000, "15m": 900_000, "1d": 86_400_000 };

export interface CandleFeed { symbol: string; tf: Tf; candles: Candle[]; ltp: number | null; source: "zerodha" | "yahoo"; realtime: boolean; note: string; asOf: number }

/** The live price folded into the newest candle (or a new one when its time bucket has started). Pure (tested). */
export function withLive(candles: Candle[], ltp: number | null, tf: Tf, now = Date.now()): Candle[] {
  if (!ltp || !candles.length || tf === "1d") return candles;
  const last = candles[candles.length - 1];
  const step = STEP[tf];
  const bucket = Math.floor((now + 5.5 * 3600_000) / step) * step - 5.5 * 3600_000; // IST-aligned buckets
  if (bucket > last.t && bucket - last.t < step * 3) return [...candles, { t: bucket, o: last.c, h: Math.max(last.c, ltp), l: Math.min(last.c, ltp), c: ltp, v: 0 }];
  return [...candles.slice(0, -1), { ...last, h: Math.max(last.h, ltp), l: Math.min(last.l, ltp), c: ltp }];
}

const cache = new Map<string, { at: number; f: CandleFeed }>();
export async function marketCandles(raw: string | null | undefined, tfRaw: string | null | undefined, o: { kiteUserId?: string | null } = {}): Promise<CandleFeed> {
  const s = marketSymbol(raw);
  const tf: Tf = (TFS as string[]).includes(String(tfRaw)) ? (tfRaw as Tf) : "5m";
  const key = `${s.symbol}:${tf}:${o.kiteUserId ? "k" : "y"}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < (o.kiteUserId ? 2500 : 30_000)) return hit.f;
  let f: CandleFeed | null = null;
  if (o.kiteUserId && !s.yahoo.startsWith("^")) {
    try {
      const q = await kiteQuote(o.kiteUserId, s.symbol);
      if (q?.instrument_token) {
        const k = KITE[tf];
        const raw = await kiteCandles(o.kiteUserId, q.instrument_token, k.interval, k.days);
        if (raw.length) f = { symbol: s.symbol, tf, candles: withLive(raw, q.last_price ?? null, tf), ltp: q.last_price ?? null, source: "zerodha", realtime: true, note: "Zerodha · real-time", asOf: Date.now() };
      }
    } catch { /* logged out / no historical-data access → the free feed below */ }
  }
  if (!f) {
    const y = YAHOO[tf];
    const c = await yahooChart(s.yahoo, y.interval, y.range);
    if (!c || !c.candles.length) throw new Error(`No ${tf} candles for ${s.symbol} right now.`);
    const lagMin = c.candles.length ? Math.round((Date.now() - c.candles[c.candles.length - 1].t) / 60_000) : 0;
    f = {
      symbol: s.symbol, tf, candles: c.candles, ltp: c.price, source: "yahoo", realtime: false, asOf: Date.now(),
      note: c.open ? `Free feed — DELAYED${tf !== "1d" && lagMin > 2 ? ` (~${lagMin} min behind)` : " (~15 min)"} · connect Zerodha for real-time` : "Market closed · last session",
    };
  }
  cache.set(key, { at: Date.now(), f });
  return f;
}
