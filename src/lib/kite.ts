import "server-only";
import { createHash } from "node:crypto";
import { getDb } from "@/lib/db";
import { env } from "@/lib/env";
import { loadWindowsUserEnv } from "@/lib/win-user-env";
import { openSecret, sealSecret } from "@/lib/integrations/grants";
import type { Candle } from "@/lib/mike/types";
import type { Fill } from "@/lib/market/trading";

/**
 * Zerodha Kite Connect — READ-ONLY. Real-time quotes, candles, your holdings, positions,
 * today's trades/orders and GTT stops. There is deliberately no order call in this file:
 * JARVIS analyses, you place every trade in Kite yourself.
 *
 * Keys: KITE_API_KEY + KITE_API_SECRET (setx on the laptop, or .env.local). Kite's login lasts
 * until ~6 AM the next day, so each morning you tap "Connect Zerodha" once (your own Zerodha
 * login page — JARVIS never types your password or TOTP). Redirect URL in the Kite developer
 * console: http://localhost:3000/api/kite
 */

const API = "https://api.kite.trade";
const PROVIDER = "kite";
const JOURNAL = "kite_journal";

export function kiteKeys(): { key: string; secret: string } | null {
  loadWindowsUserEnv(["KITE_API_KEY", "KITE_API_SECRET"]);
  const key = (process.env.KITE_API_KEY ?? "").trim(), secret = (process.env.KITE_API_SECRET ?? "").trim();
  return key && secret ? { key, secret } : null;
}

export const kiteLoginUrl = (apiKey: string) => `https://kite.zerodha.com/connect/login?v=3&api_key=${encodeURIComponent(apiKey)}`;
/** Kite's checksum: sha256(api_key + request_token + api_secret). Pure (tested). */
export const kiteChecksum = (key: string, requestToken: string, secret: string) => createHash("sha256").update(key + requestToken + secret).digest("hex");

/** Kite tokens die at 6 AM IST the next morning. Pure (tested). */
export function kiteExpiry(now = Date.now()): Date {
  const ist = new Date(now + 5.5 * 3600_000);
  const six = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), 6, 0, 0) - 5.5 * 3600_000;
  return new Date(six > now ? six : six + 86_400_000);
}

export async function connectKite(userId: string, requestToken: string): Promise<{ userName: string }> {
  const k = kiteKeys();
  if (!k) throw new Error("Set KITE_API_KEY and KITE_API_SECRET first.");
  if (!/^[A-Za-z0-9]{8,64}$/.test(requestToken)) throw new Error("bad request token");
  const r = await fetch(`${API}/session/token`, {
    method: "POST", headers: { "X-Kite-Version": "3", "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ api_key: k.key, request_token: requestToken, checksum: kiteChecksum(k.key, requestToken, k.secret) }),
    signal: AbortSignal.timeout(12_000), cache: "no-store",
  });
  const j = await r.json().catch(() => null);
  const token = j?.data?.access_token;
  if (!r.ok || typeof token !== "string") throw new Error(String(j?.message ?? `Zerodha said HTTP ${r.status}`).slice(0, 160));
  const data = { status: "connected", accessToken: sealSecret(token, `kite:${userId}:access`), expiresAt: kiteExpiry(), scope: "read", metadata: { userName: String(j.data.user_name ?? ""), clientId: String(j.data.user_id ?? "") } };
  await getDb().integration.upsert({ where: { userId_provider: { userId, provider: PROVIDER } }, create: { userId, provider: PROVIDER, ...data }, update: data });
  return { userName: String(j.data.user_name ?? "") };
}

export interface KiteStatus { configured: boolean; connected: boolean; userName?: string; expiresAt?: string }
export async function kiteStatus(userId: string): Promise<KiteStatus> {
  const configured = !!kiteKeys();
  const row = await Promise.resolve().then(() => getDb().integration.findUnique({ where: { userId_provider: { userId, provider: PROVIDER } } })).catch(() => null);
  const live = !!row?.accessToken && row.status === "connected" && !!row.expiresAt && row.expiresAt.getTime() > Date.now();
  return { configured, connected: configured && live, userName: (row?.metadata as { userName?: string } | null)?.userName, expiresAt: row?.expiresAt?.toISOString() };
}

/** The single JARVIS user with a live Zerodha login (the market page opened from the laptop). */
export async function kiteUser(): Promise<string | null> {
  try {
    const row = await getDb().integration.findFirst({ where: { provider: PROVIDER, status: "connected", expiresAt: { gt: new Date() } }, select: { userId: true } });
    return row?.userId ?? null;
  } catch { return null; }
}

export class KiteOffline extends Error {}

async function token(userId: string): Promise<{ key: string; token: string }> {
  const k = kiteKeys();
  if (!k) throw new KiteOffline("Zerodha isn't set up — add KITE_API_KEY and KITE_API_SECRET.");
  const row = await getDb().integration.findUnique({ where: { userId_provider: { userId, provider: PROVIDER } } });
  if (!row?.accessToken || row.status !== "connected" || !row.expiresAt || row.expiresAt.getTime() <= Date.now()) throw new KiteOffline("Zerodha login expired — say 'connect Zerodha' (it lasts till 6 AM).");
  return { key: k.key, token: openSecret(row.accessToken, `kite:${userId}:access`) };
}

/** GET only — the client can't place, modify or cancel anything. */
async function get<T>(userId: string, path: string): Promise<T> {
  if (!/^\/(quote|instruments\/historical|portfolio\/(holdings|positions)|trades|orders|gtt\/triggers|user\/(profile|margins))/.test(path)) throw new Error("not a read-only Kite call");
  const t = await token(userId);
  const r = await fetch(API + path, { headers: { "X-Kite-Version": "3", Authorization: `token ${t.key}:${t.token}` }, signal: AbortSignal.timeout(10_000), cache: "no-store" });
  const j = await r.json().catch(() => null);
  if (r.status === 403 && /token/i.test(String(j?.error_type ?? j?.message ?? ""))) {
    await getDb().integration.update({ where: { userId_provider: { userId, provider: PROVIDER } }, data: { status: "expired" } }).catch(() => {});
    throw new KiteOffline("Zerodha login expired — say 'connect Zerodha'.");
  }
  if (!r.ok || j?.status !== "success") throw new Error(String(j?.message ?? `Zerodha HTTP ${r.status}`).slice(0, 160));
  return j.data as T;
}

export interface KiteQuote { instrument_token: number; last_price: number; volume?: number; net_change?: number; ohlc?: { open: number; high: number; low: number; close: number }; timestamp?: string }
export async function kiteQuote(userId: string, nseSymbol: string): Promise<KiteQuote | null> {
  const key = `NSE:${nseSymbol}`;
  const d = await get<Record<string, KiteQuote>>(userId, `/quote?i=${encodeURIComponent(key)}`);
  return d[key] ?? null;
}

const ist = (ms: number) => new Date(ms + 5.5 * 3600_000).toISOString().slice(0, 19).replace("T", " ");
export async function kiteCandles(userId: string, instrumentToken: number, interval: "minute" | "5minute" | "15minute" | "day", days: number): Promise<Candle[]> {
  const to = Date.now(), from = to - days * 86_400_000;
  const d = await get<{ candles: [string, number, number, number, number, number][] }>(userId, `/instruments/historical/${instrumentToken}/${interval}?from=${encodeURIComponent(ist(from))}&to=${encodeURIComponent(ist(to))}`);
  return (d.candles ?? []).map(([t, o, h, l, c, v]) => ({ t: Date.parse(t), o, h, l, c, v: v || 0 })).filter((c) => Number.isFinite(c.t));
}

export interface Holding { tradingsymbol: string; exchange: string; quantity: number; t1_quantity?: number; average_price: number; last_price: number; pnl: number; day_change_percentage?: number }
export interface Position { tradingsymbol: string; quantity: number; average_price: number; last_price: number; pnl: number; product: string }
export interface Gtt { id: number; condition?: { tradingsymbol?: string; trigger_values?: number[] }; orders?: { transaction_type?: string }[]; status?: string }
export const kiteHoldings = (u: string) => get<Holding[]>(u, "/portfolio/holdings");
export const kitePositions = (u: string) => get<{ net: Position[]; day: Position[] }>(u, "/portfolio/positions");
export const kiteGtts = (u: string) => get<Gtt[]>(u, "/gtt/triggers");
export const kiteOrders = (u: string) => get<{ order_id: string; tradingsymbol: string; transaction_type: string; status: string; quantity: number; average_price: number; order_type: string; order_timestamp: string }[]>(u, "/orders");
export const kiteMargins = (u: string) => get<{ equity?: { net?: number; available?: { cash?: number } } }>(u, "/user/margins");

/**
 * Today's fills, also kept in JARVIS's own trade journal (Kite only shows today's trades),
 * so the coach can look back over weeks. Deduped by trade id, last 1000 kept.
 */
export async function kiteSyncTrades(userId: string): Promise<Fill[]> {
  const raw = await get<{ trade_id: string; tradingsymbol: string; transaction_type: string; quantity: number; average_price: number; fill_timestamp?: string; exchange_timestamp?: string }[]>(userId, "/trades");
  const today: Fill[] = raw.map((t) => ({ id: String(t.trade_id), symbol: t.tradingsymbol, side: t.transaction_type === "SELL" ? "SELL" : "BUY", qty: Number(t.quantity) || 0, price: Number(t.average_price) || 0, at: Date.parse(String(t.fill_timestamp ?? t.exchange_timestamp ?? "").replace(" ", "T") + "+05:30") || Date.now() }));
  const all = await kiteJournal(userId);
  const seen = new Set(all.map((f) => f.id));
  const merged = [...all, ...today.filter((f) => !seen.has(f.id))].sort((a, b) => a.at - b.at).slice(-1000);
  if (merged.length !== all.length) {
    const metadata = { fills: merged } as unknown as object;
    await getDb().integration.upsert({ where: { userId_provider: { userId, provider: JOURNAL } }, create: { userId, provider: JOURNAL, status: "connected", metadata }, update: { metadata } });
  }
  return merged;
}
export async function kiteJournal(userId: string): Promise<Fill[]> {
  const row = await Promise.resolve().then(() => getDb().integration.findUnique({ where: { userId_provider: { userId, provider: JOURNAL } }, select: { metadata: true } })).catch(() => null);
  const f = (row?.metadata as { fills?: Fill[] } | null)?.fills;
  return Array.isArray(f) ? f : [];
}

export const kiteRedirect = `${env.appUrl.startsWith("http://localhost") ? env.appUrl : "http://localhost:3000"}/api/kite`;
