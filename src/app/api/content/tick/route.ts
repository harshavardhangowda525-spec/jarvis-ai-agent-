import { callerUser } from "@/lib/calls/device-auth";
import { ok, handleError } from "@/lib/api";
import { contentTick } from "@/lib/content/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** The laptop checks every minute: new founder videos to queue, and anything due to post. */
export async function POST(req: Request) {
  try {
    const user = await callerUser(req);
    return ok(await contentTick(user.id));
  } catch (e) { return handleError(e); }
}
