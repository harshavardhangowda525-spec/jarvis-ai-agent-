import { callerUser } from "@/lib/calls/device-auth";
import { ok, handleError } from "@/lib/api";
import { healthChecks, morningBrief, opsTick } from "@/lib/ops/service";
import { addonsTick } from "@/lib/addons/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** The laptop orb, every few minutes: run what's due (brief, report, health, hourly jobs) → cards + questions. */
export async function POST(req: Request) {
  try {
    const user = await callerUser(req);
    // the add-ons first (twice-daily check, today's brief, missed-call callbacks); one failing never stops the rest
    await addonsTick(user.id, { checks: () => healthChecks(user.id), brief: () => morningBrief(user.id) }).catch(() => null);
    return ok(await opsTick(user.id));
  } catch (e) { return handleError(e); }
}
