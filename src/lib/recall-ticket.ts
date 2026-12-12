import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * A one-time pass for the recall screen: the paired laptop (the corner orb) asks for one with its
 * laptop key and opens /recall?t=… — so "Jarvis, what happened yesterday?" shows the day even when
 * that browser window isn't unlocked. Valid 2 minutes, once. Pure apart from the used-set (tested).
 */
export const TICKET_MS = 120_000;
const used = new Map<string, number>();

const b64 = (s: string | Buffer) => Buffer.from(s).toString("base64url");
function sign(body: string, secret: string) { return createHmac("sha256", `recall:${secret}`).update(body).digest("base64url"); }

export function makeTicket(userId: string, secret: string, now = Date.now()): string {
  if (secret.length < 16) throw new Error("AUTH_SECRET is missing.");
  const body = b64(JSON.stringify({ u: userId, e: now + TICKET_MS, n: randomBytes(9).toString("base64url") }));
  return `${body}.${sign(body, secret)}`;
}

/** The user the ticket is for, or null (bad signature, expired, or already used). */
export function redeemTicket(ticket: string | null | undefined, secret: string, now = Date.now()): string | null {
  const [body, sig] = String(ticket ?? "").split(".");
  if (!body || !sig || secret.length < 16) return null;
  const want = Buffer.from(sign(body, secret)), got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  let p: { u?: string; e?: number; n?: string };
  try { p = JSON.parse(Buffer.from(body, "base64url").toString()); } catch { return null; }
  if (!p.u || !p.e || !p.n || p.e < now || used.has(p.n)) return null;
  for (const [k, exp] of used) if (exp < now) used.delete(k);
  used.set(p.n, p.e);
  return p.u;
}
