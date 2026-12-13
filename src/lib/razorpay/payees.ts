import "server-only";
import { randomBytes } from "node:crypto";
import { getDb } from "@/lib/db";
import { createFundAccount, createPayout, RazorpayError, razorpayxPayees, upiName } from "./client";

/**
 * JARVIS pays people itself — from your RazorpayX business account, never your personal bank.
 *  - Only PAYEES you added ("add Ravi as a payee, UPI ravi@okaxis"); never a new account on its own.
 *  - Limits: PAYOUT_MAX_EACH (default ₹5,000) and PAYOUT_MAX_DAY (default ₹15,000).
 *  - Two steps: it reads the payment back → only your yes sends it (a one-time code, 5 minutes).
 */
export type Payee = { name: string; fa: string; to: string; at: string };
type Sent = { at: string; payee: string; amount: number; id: string };
type Book = { payees: Payee[]; sent: Sent[] };
const PROVIDER = "payees";
const pending = new Map<string, { payee: string; amount: number; reason: string; nonce: string; expires: number }>();

export const limits = (e: NodeJS.ProcessEnv = process.env) => ({
  each: Number(e.PAYOUT_MAX_EACH) > 0 ? Number(e.PAYOUT_MAX_EACH) : 5000,
  day: Number(e.PAYOUT_MAX_DAY) > 0 ? Number(e.PAYOUT_MAX_DAY) : 15000,
});
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
/** The one payee a spoken name means (exact, then a unique partial match), or null. Pure (tested). */
export function findPayee(list: Payee[], name: string): Payee | null {
  const n = norm(name);
  const exact = list.filter((p) => norm(p.name) === n);
  if (exact.length === 1) return exact[0];
  const part = list.filter((p) => norm(p.name).includes(n) || n.includes(norm(p.name)));
  return part.length === 1 ? part[0] : null;
}
/** Is this payment inside your limits? Pure (tested). */
export function withinLimits(amount: number, sentToday: number, l = limits()): string | null {
  if (!(amount > 0)) return "The amount has to be more than ₹0.";
  if (amount > l.each) return `That's above your limit of ₹${l.each.toLocaleString("en-IN")} per payment (PAYOUT_MAX_EACH).`;
  if (sentToday + amount > l.day) return `That would go over today's limit of ₹${l.day.toLocaleString("en-IN")} (₹${sentToday.toLocaleString("en-IN")} already sent; PAYOUT_MAX_DAY).`;
  return null;
}

async function load(userId: string): Promise<Book> {
  const row = await getDb().integration.findUnique({ where: { userId_provider: { userId, provider: PROVIDER } }, select: { metadata: true } });
  const m = (row?.metadata ?? {}) as Partial<Book>;
  return { payees: m.payees ?? [], sent: m.sent ?? [] };
}
async function save(userId: string, b: Book) {
  const metadata = { payees: b.payees.slice(-200), sent: b.sent.slice(-300) } as never;
  await getDb().integration.upsert({ where: { userId_provider: { userId, provider: PROVIDER } }, create: { userId, provider: PROVIDER, status: "connected", metadata }, update: { metadata } });
}
const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
const sentOn = (b: Book, day: string) => b.sent.filter((s) => new Date(Date.parse(s.at) + 5.5 * 3600_000).toISOString().slice(0, 10) === day).reduce((a, s) => a + s.amount, 0);

export async function listPayees(userId: string) { return (await load(userId)).payees; }

/** Add someone you'll pay (UPI id, or bank account + IFSC). Only when you ask for it. */
export async function addPayee(userId: string, i: { name: string; upi?: string; account?: string; ifsc?: string }) {
  const b = await load(userId);
  if (findPayee(b.payees, i.name) && norm(findPayee(b.payees, i.name)!.name) === norm(i.name)) throw new RazorpayError(`${i.name} is already a payee.`);
  // a UPI id is checked first: it must exist (and you were told whose it is before saying yes)
  if (i.upi && (await upiName(i.upi)).invalid) throw new RazorpayError(`Razorpay says ${i.upi} isn't a valid UPI id — check it and try again.`);
  const fa = await createFundAccount(i);
  const to = i.upi ? i.upi : `bank ****${(i.account ?? "").slice(-4)}`;
  b.payees.push({ name: i.name.trim(), fa: fa.id, to, at: new Date().toISOString() });
  await save(userId, b);
  return { name: i.name, to };
}

/** Step 1: read it back. */
export async function preparePayment(userId: string, i: { payee: string; amount: number; reason: string }) {
  const b = await load(userId);
  let p = findPayee(b.payees, i.payee);
  // not added through JARVIS → someone already saved in your RazorpayX Contacts (same unique-name rule)
  if (!p) {
    const x = findPayee((await razorpayxPayees().catch(() => [])).map((y) => ({ ...y, at: "" })), i.payee);
    if (x) { p = { ...x, at: new Date().toISOString() }; b.payees.push(p); await save(userId, b); }
  }
  if (!p) throw new RazorpayError(`${i.payee} isn't on your payee list or in your RazorpayX contacts${b.payees.length ? ` (you have: ${b.payees.map((x) => x.name).join(", ")})` : ""}. Add them first: "add ${i.payee} as a payee, UPI …".`);
  const why = withinLimits(i.amount, sentOn(b, today()));
  if (why) throw new RazorpayError(why);
  const nonce = randomBytes(16).toString("hex");
  pending.set(userId, { payee: p.name, amount: i.amount, reason: i.reason, nonce, expires: Date.now() + 300_000 });
  return { nonce, payee: p.name, to: p.to, amount: i.amount, reason: i.reason };
}

/** Step 2: your yes → JARVIS sends it (once). */
export async function sendPayment(userId: string, nonce: string) {
  const q = pending.get(userId);
  if (!q || q.nonce !== nonce || q.expires < Date.now()) throw new RazorpayError("That payment expired (5 minutes) — say it again.");
  pending.delete(userId);
  const b = await load(userId);
  const p = findPayee(b.payees, q.payee);
  if (!p) throw new RazorpayError("That payee is gone.");
  const why = withinLimits(q.amount, sentOn(b, today()));
  if (why) throw new RazorpayError(why);
  const out = await createPayout({ fundAccountId: p.fa, amount: q.amount, purpose: "payout", narration: `JARVIS ${q.reason}`.slice(0, 30), reference: `jv_${nonce.slice(0, 20)}`, mode: p.to.includes("@") ? "UPI" : "IMPS" });
  b.sent.push({ at: new Date().toISOString(), payee: p.name, amount: q.amount, id: out.id });
  await save(userId, b);
  return { ...out, payee: p.name, to: p.to };
}
