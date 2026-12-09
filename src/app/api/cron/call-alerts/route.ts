import { env } from "@/lib/env";
import { ok, fail, handleError } from "@/lib/api";
import { alertTick } from "@/lib/calls/alert-calls";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** JARVIS rings you when something important happened (`npm run local` calls this every 3 minutes). */
export async function GET(req: Request) {
  try {
    if (!env.cronSecret) return fail("CRON_SECRET is not configured.", 503);
    if (req.headers.get("authorization") !== `Bearer ${env.cronSecret}`) return fail("Unauthorized.", 401);
    return ok(await alertTick());
  } catch (e) { return handleError(e); }
}
