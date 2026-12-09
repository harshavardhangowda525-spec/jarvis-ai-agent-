import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { ok, fail, handleError } from "@/lib/api";
import { recordActivity } from "@/lib/activity/record";
import { createPaymentLink, RazorpayError } from "@/lib/razorpay/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({ amount: z.number().min(1).max(10_000_000), description: z.string().min(2).max(500), name: z.string().max(120).optional(), email: z.string().email().optional(), contact: z.string().max(20).optional() });

/** New Razorpay payment link (asking for money is safe — nothing is paid out). */
export async function POST(req: Request) {
  try {
    const u = await requireUser();
    const b = schema.parse(await req.json());
    try {
      const l = await createPaymentLink(b);
      void recordActivity(u.id, { category: "business", agent: "JARVIS", source: "payments", status: "success", action: `Payment link for ₹${b.amount.toLocaleString("en-IN")} — ${b.description}`, result: l.url });
      return ok(l);
    } catch (e) { if (e instanceof RazorpayError) return fail(e.message, e.status === 503 ? 503 : 400); throw e; }
  } catch (e) { return handleError(e); }
}
