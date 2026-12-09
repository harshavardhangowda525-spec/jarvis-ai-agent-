import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { recordActivity } from "@/lib/activity/record";
import { razorpayConfig } from "@/lib/razorpay/client";
import { rupees, verifyWebhookSignature } from "@/lib/razorpay/math";
import { ownerUserId } from "@/lib/autopilot/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Razorpay → JARVIS (Dashboard → Webhooks, URL …/api/webhooks/razorpay, secret
 * = RAZORPAY_WEBHOOK_SECRET). Only signed events are accepted; each is stored once.
 */
export async function POST(req: Request) {
  const raw = await req.text();
  const secret = razorpayConfig().webhookSecret;
  if (!secret) return NextResponse.json({ ok: false, error: "RAZORPAY_WEBHOOK_SECRET is not configured." }, { status: 503 });
  if (!verifyWebhookSignature(raw, req.headers.get("x-razorpay-signature"), secret)) return NextResponse.json({ ok: false, error: "Bad signature." }, { status: 401 });
  try {
    const body = JSON.parse(raw) as { event?: string; payload?: Record<string, { entity?: Record<string, any> }> };
    const event = body.event ?? "unknown";
    const ent = body.payload?.payment?.entity ?? body.payload?.payment_link?.entity ?? body.payload?.payout?.entity ?? null;
    const userId = await ownerUserId();
    if (!ent || !userId) return NextResponse.json({ ok: true, ignored: true });
    const amount = rupees(ent.amount_paid ?? ent.amount);
    await getDb().razorpayEvent.upsert({
      where: { userId_entityId_event: { userId, entityId: String(ent.id), event } },
      create: { userId, entityId: String(ent.id), event, amount, currency: ent.currency ?? "INR", status: String(ent.status ?? ""), method: ent.method ?? null, contact: ent.contact ?? ent.customer?.contact ?? null, email: ent.email ?? ent.customer?.email ?? null, description: ent.description ?? ent.notes?.description ?? null, at: ent.created_at ? new Date(ent.created_at * 1000) : new Date() },
      update: {},
    });
    if (event === "payment.captured" || event === "payment_link.paid")
      void recordActivity(userId, { category: "business", agent: "JARVIS", source: "razorpay", status: "success", importance: 3, action: `Received ₹${amount.toLocaleString("en-IN")}${ent.method ? ` by ${String(ent.method).toUpperCase()}` : ""}`, result: ent.email ?? ent.contact ?? ent.description ?? null });
    if (event === "payment.failed")
      void recordActivity(userId, { category: "business", agent: "JARVIS", source: "razorpay", status: "failed", action: `A payment of ₹${amount.toLocaleString("en-IN")} failed`, result: ent.error_description ?? null });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[razorpay webhook]", (e as Error).message);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
