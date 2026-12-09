import { requireUser } from "@/lib/auth/session";
import { ok, handleError } from "@/lib/api";
import { getDb } from "@/lib/db";
import { paymentsOverview } from "@/lib/razorpay/client";
import { userTimezone } from "@/lib/autopilot/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET() {
  try {
    const u = await requireUser();
    const [overview, payouts, live] = await Promise.all([
      paymentsOverview(await userTimezone(u.id)),
      getDb().autopilotItem.findMany({ where: { userId: u.id, channel: "payout", status: { in: ["pending", "failed"] } }, orderBy: { createdAt: "desc" }, take: 5 }),
      getDb().razorpayEvent.findMany({ where: { userId: u.id }, orderBy: { at: "desc" }, take: 5 }),
    ]);
    return ok({ ...overview, payouts, live });
  } catch (e) { return handleError(e); }
}
