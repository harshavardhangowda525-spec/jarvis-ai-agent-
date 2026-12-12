import { callerUser } from "@/lib/calls/device-auth";
import { ok, handleError } from "@/lib/api";
import { env } from "@/lib/env";
import { makeTicket } from "@/lib/recall-ticket";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The corner orb (laptop key) gets a one-time pass to open the recall screen. */
export async function POST(req: Request) {
  try {
    const user = await callerUser(req);
    return ok({ ticket: makeTicket(user.id, env.authSecret) });
  } catch (e) { return handleError(e); }
}
