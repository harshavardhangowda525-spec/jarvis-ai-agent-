import "server-only";
import { loadWindowsUserEnv } from "@/lib/win-user-env";
import { paise, rupees, summarize, type PaymentLite, type PaymentSummary } from "./math";

/**
 * Razorpay over its REST API (no SDK). Keys come from .env.local on the PC:
 * RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET (test keys while trying it out).
 * Payouts use RazorpayX (RAZORPAYX_ACCOUNT_NUMBER) and run ONLY after the user
 * approves them in JARVIS.
 */

const API = "https://api.razorpay.com/v1";
const read = (n: string) => { const v = (process.env[n] ?? "").trim(); return /^\[sensitive\]$/i.test(v) ? "" : v; };

// keys saved with setx on the laptop work too, whichever window started JARVIS
export const razorpayConfig = () => (loadWindowsUserEnv(["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAYX_ACCOUNT_NUMBER"]), {
  keyId: read("RAZORPAY_KEY_ID"),
  keySecret: read("RAZORPAY_KEY_SECRET"),
  webhookSecret: read("RAZORPAY_WEBHOOK_SECRET"),
  payoutAccount: read("RAZORPAYX_ACCOUNT_NUMBER"),
});
export const razorpayReady = () => { const c = razorpayConfig(); return !!(c.keyId && c.keySecret); };
export const razorpayMode = () => (razorpayConfig().keyId.startsWith("rzp_live_") ? "live" : "test");

export class RazorpayError extends Error {
  constructor(message: string, public status = 400) { super(message); this.name = "RazorpayError"; }
}
export const NOT_CONNECTED = "Razorpay isn't connected yet. Add your keys on this PC: npm run set-key -- RAZORPAY_KEY_ID rzp_test_… and npm run set-key -- RAZORPAY_KEY_SECRET … (Razorpay Dashboard → Account & Settings → API Keys), then restart JARVIS.";

async function rz<T>(path: string, init: { method?: string; body?: unknown; query?: Record<string, string | number> } = {}): Promise<T> {
  const c = razorpayConfig();
  if (!c.keyId || !c.keySecret) throw new RazorpayError(NOT_CONNECTED, 503);
  const url = new URL(API + path);
  for (const [k, v] of Object.entries(init.query ?? {})) url.searchParams.set(k, String(v));
  const res = await fetch(url, {
    method: init.method ?? "GET",
    headers: { Authorization: `Basic ${Buffer.from(`${c.keyId}:${c.keySecret}`).toString("base64")}`, ...(init.body ? { "Content-Type": "application/json" } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const j = (await res.json().catch(() => ({}))) as { error?: { description?: string } } & T;
  if (!res.ok) throw new RazorpayError(res.status === 401 ? "Razorpay refused the keys — check RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET." : j.error?.description ?? `Razorpay error ${res.status}`, res.status);
  return j;
}

/** Captured + other payments since `fromSec` (paged, newest first). */
export async function listPayments(fromSec: number, max = 500): Promise<PaymentLite[]> {
  const out: PaymentLite[] = [];
  for (let skip = 0; skip < max; skip += 100) {
    const j = await rz<{ items: PaymentLite[] }>("/payments", { query: { from: fromSec, count: 100, skip } });
    out.push(...j.items);
    if (j.items.length < 100) break;
  }
  return out;
}

export interface LinkLite { id: string; short_url: string; amount: number; amount_paid: number; status: string; description?: string; customer?: { name?: string; email?: string; contact?: string }; created_at: number; reference_id?: string }

export async function listPaymentLinks(count = 20): Promise<LinkLite[]> {
  const j = await rz<{ payment_links: LinkLite[] }>("/payment_links", { query: { count } });
  return j.payment_links ?? [];
}

export async function createPaymentLink(i: { amount: number; description: string; name?: string; email?: string; contact?: string; notify?: boolean; reference?: string }) {
  if (!(i.amount >= 1)) throw new RazorpayError("The amount must be at least ₹1.");
  const l = await rz<LinkLite>("/payment_links", {
    method: "POST",
    body: {
      amount: paise(i.amount), currency: "INR", description: i.description.slice(0, 2048), accept_partial: false,
      ...(i.reference ? { reference_id: i.reference.slice(0, 40) } : {}),
      customer: { ...(i.name ? { name: i.name } : {}), ...(i.email ? { email: i.email } : {}), ...(i.contact ? { contact: i.contact } : {}) },
      notify: { sms: !!(i.notify && i.contact), email: !!(i.notify && i.email) },
      reminder_enable: true,
    },
  });
  return { id: l.id, url: l.short_url, amount: rupees(l.amount), status: l.status };
}

export async function listSettlements(count = 10) {
  const j = await rz<{ items: { id: string; amount: number; status: string; created_at: number; utr?: string }[] }>("/settlements", { query: { count } });
  return j.items.map((s) => ({ id: s.id, amount: rupees(s.amount), status: s.status, at: s.created_at * 1000, utr: s.utr ?? null }));
}

/**
 * Whose UPI id is this? { name } when the bank says; { invalid: true } ONLY when Razorpay clearly says the id is wrong;
 * { unknown } when the lookup itself isn't available (Razorpay switches "VPA validation" on per account) — then the
 * payee can still be added, you're just told the name couldn't be checked.
 */
export async function upiName(vpa: string): Promise<{ name?: string; invalid?: boolean; unknown?: string }> {
  try {
    const r = await rz<{ success?: boolean; customer_name?: string }>("/payments/validate/vpa", { method: "POST", body: { vpa: vpa.trim() } });
    if (r.success === false) return { invalid: true };
    return { name: r.customer_name?.trim() || "(name not shared)" };
  } catch (e) {
    const msg = (e as Error).message || "";
    if (/invalid\s*(vpa|upi)|(vpa|upi)\s*(id\s*)?(is\s*)?invalid|does not exist|not a valid/i.test(msg)) return { invalid: true };
    return { unknown: msg.slice(0, 120) || "lookup unavailable" };
  }
}

/** People already saved in your RazorpayX Contacts with their (active) UPI id / bank account. */
export async function razorpayxPayees(): Promise<{ name: string; fa: string; to: string }[]> {
  const contacts = await rz<{ items: { id: string; name: string; active?: boolean }[] }>("/contacts", { query: { count: 100 } });
  const fas = await rz<{ items: { id: string; contact_id: string; active?: boolean; account_type: string; vpa?: { address: string }; bank_account?: { account_number: string } }[] }>("/fund_accounts", { query: { count: 100 } });
  const out: { name: string; fa: string; to: string }[] = [];
  for (const c of contacts.items ?? []) {
    if (c.active === false) continue;
    const mine = (fas.items ?? []).filter((f) => f.contact_id === c.id && f.active !== false);
    const f = mine.find((x) => x.account_type === "vpa") ?? mine.find((x) => x.account_type === "bank_account");
    if (f) out.push({ name: c.name, fa: f.id, to: f.vpa?.address ?? `bank ****${(f.bank_account?.account_number ?? "").slice(-4)}` });
  }
  return out;
}

/** A RazorpayX payee: a contact + its fund account (UPI id, or bank account + IFSC). */
export async function createFundAccount(i: { name: string; upi?: string; account?: string; ifsc?: string }) {
  if (!i.upi && !(i.account && i.ifsc)) throw new RazorpayError("Give their UPI id, or bank account number + IFSC.");
  // each step says where it stopped (RazorpayX's own words), so "prohibited" points at the right fix
  const step = <T,>(what: string, p: Promise<T>) => p.catch((e: Error) => { throw new RazorpayError(`RazorpayX refused ${what}: ${e.message}${/prohibited|not (enabled|activated|allowed)|access/i.test(e.message) ? " — usually RazorpayX payouts aren't activated for these live keys yet (RazorpayX dashboard → activation / Live mode), or an IP whitelist is on (Settings → Developer Controls)." : ""}`, (e as RazorpayError).status ?? 400); });
  const contact = await step("saving the contact", rz<{ id: string }>("/contacts", { method: "POST", body: { name: i.name.slice(0, 50), type: "vendor", reference_id: `jv_${Date.now()}` } }));
  const body = i.upi
    ? { contact_id: contact.id, account_type: "vpa", vpa: { address: i.upi.trim() } }
    : { contact_id: contact.id, account_type: "bank_account", bank_account: { name: i.name.slice(0, 50), ifsc: i.ifsc!.trim().toUpperCase(), account_number: i.account!.replace(/\s+/g, "") } };
  return step("adding their UPI id / bank account", rz<{ id: string }>("/fund_accounts", { method: "POST", body }));
}

/** RazorpayX payout to an existing fund account. Call ONLY after the user approved it. */
export async function createPayout(i: { fundAccountId: string; amount: number; purpose?: string; narration?: string; reference: string; mode?: "UPI" | "IMPS" }) {
  const c = razorpayConfig();
  if (!c.payoutAccount) throw new RazorpayError("Payouts need RazorpayX: add RAZORPAYX_ACCOUNT_NUMBER with npm run set-key, then approve again.", 503);
  const p = await rz<{ id: string; status: string; amount: number }>("/payouts", {
    method: "POST",
    body: { account_number: c.payoutAccount, fund_account_id: i.fundAccountId, amount: paise(i.amount), currency: "INR", mode: i.mode ?? "IMPS", purpose: i.purpose ?? "vendor bill", queue_if_low_balance: true, reference_id: i.reference.slice(0, 40), narration: (i.narration ?? "JARVIS payout").slice(0, 30) },
  });
  return { id: p.id, status: p.status, amount: rupees(p.amount) };
}

export interface PaymentsOverview {
  connected: boolean; mode: "live" | "test"; error?: string;
  summary?: PaymentSummary;
  links?: { id: string; url: string; amount: number; paid: number; status: string; name: string; description: string; at: number }[];
  owed?: number;
  settled?: number;
  recent?: { id: string; amount: number; method: string | null; status: string; who: string; at: number }[];
}

/** Everything the Payments page shows, from Razorpay itself. */
export async function paymentsOverview(tz: string): Promise<PaymentsOverview> {
  if (!razorpayReady()) return { connected: false, mode: "test", error: NOT_CONNECTED };
  try {
    const now = Date.now();
    const [payments, links, settlements] = await Promise.all([
      listPayments(Math.floor((now - 60 * 86_400_000) / 1000)),
      listPaymentLinks(20).catch(() => [] as LinkLite[]),
      listSettlements(20).catch(() => []),
    ]);
    const owed = links.filter((l) => ["created", "partially_paid"].includes(l.status)).reduce((s, l) => s + rupees(l.amount - (l.amount_paid ?? 0)), 0);
    return {
      connected: true, mode: razorpayMode(),
      summary: summarize(payments, now, tz),
      links: links.map((l) => ({ id: l.id, url: l.short_url, amount: rupees(l.amount), paid: rupees(l.amount_paid), status: l.status, name: l.customer?.name || l.customer?.email || l.customer?.contact || "—", description: l.description ?? "", at: l.created_at * 1000 })),
      owed,
      settled: settlements.filter((s) => s.status === "processed").reduce((a, s) => a + s.amount, 0),
      recent: payments.slice(0, 12).map((p) => ({ id: p.id, amount: rupees(p.amount), method: p.method ?? null, status: p.status, who: p.email || p.contact || "—", at: p.created_at * 1000 })),
    };
  } catch (e) {
    return { connected: true, mode: razorpayMode(), error: (e as Error).message };
  }
}
