import { callerUser } from "@/lib/calls/device-auth";
import { ok, handleError } from "@/lib/api";
import { opsTick } from "@/lib/ops/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** The laptop orb, every few minutes: run what's due (brief, report, health, hourly jobs) → cards + questions. */
export async function POST(req: Request) {
  try {
    const user = await callerUser(req);
    return ok(await opsTick(user.id));
  } catch (e) { return handleError(e); }
}
