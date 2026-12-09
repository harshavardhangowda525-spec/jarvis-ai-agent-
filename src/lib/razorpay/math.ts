/** Razorpay helpers with no I/O (amounts, signatures, the dashboard's numbers). */
import { createHmac, timingSafeEqual } from "node:crypto";

/** Razorpay amounts are in paise. */
export const rupees = (paise: number | null | undefined) => Math.round(Number(paise ?? 0)) / 100;
export const paise = (rupee: number) => Math.round(rupee * 100);

/** X-Razorpay-Signature = HMAC-SHA256(rawBody, webhook secret), hex. */
export function verifyWebhookSignature(rawBody: string, signature: string | null, secret: string): boolean {
  if (!signature || !secret) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const a = Buffer.from(expected), b = Buffer.from(signature.trim());
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface PaymentLite { id: string; amount: number; status: string; method?: string | null; created_at: number; email?: string | null; contact?: string | null; description?: string | null; notes?: Record<string, unknown> | null }

export interface PaymentSummary {
  today: number; yesterday: number; last30: number; prev30: number; count30: number; avgPerDay: number;
  /** 30 points, oldest first (rupees per local day). */
  series: { date: string; amount: number }[];
  methods: { method: string; amount: number; share: number }[];
}

/** YYYY-MM-DD in a timezone. */
export function dayKey(ms: number, tz: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
}

/** Captured payments → today / 30-day series / method split. Amounts in paise in, rupees out. */
export function summarize(payments: PaymentLite[], now: number, tz: string): PaymentSummary {
  const ok = payments.filter((p) => p.status === "captured");
  const keys: string[] = [];
  for (let i = 29; i >= 0; i--) keys.push(dayKey(now - i * 86_400_000, tz));
  const byDay = new Map(keys.map((k) => [k, 0]));
  const methods = new Map<string, number>();
  let last30 = 0, prev30 = 0, count30 = 0;
  const cut30 = now - 30 * 86_400_000, cut60 = now - 60 * 86_400_000;
  for (const p of ok) {
    const ms = p.created_at * 1000, r = rupees(p.amount);
    if (ms >= cut30) {
      last30 += r; count30++;
      const k = dayKey(ms, tz);
      if (byDay.has(k)) byDay.set(k, byDay.get(k)! + r);
      const m = (p.method ?? "other").toLowerCase();
      methods.set(m, (methods.get(m) ?? 0) + r);
    } else if (ms >= cut60) prev30 += r;
  }
  const today = byDay.get(keys[29]) ?? 0, yesterday = byDay.get(keys[28]) ?? 0;
  const label: Record<string, string> = { upi: "UPI", card: "Cards", netbanking: "Netbanking", wallet: "Wallets", emi: "EMI" };
  const ms = [...methods.entries()].sort((a, b) => b[1] - a[1]).map(([m, a]) => ({ method: label[m] ?? m[0].toUpperCase() + m.slice(1), amount: a, share: last30 ? a / last30 : 0 }));
  return { today, yesterday, last30, prev30, count30, avgPerDay: last30 / 30, series: keys.map((k) => ({ date: k, amount: byDay.get(k)! })), methods: ms };
}
