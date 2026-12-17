import { env } from "@/lib/env";
import { ok, fail, handleError } from "@/lib/api";
import { ownerUserId, userTimezone } from "@/lib/autopilot/service";
import { runCycle } from "@/lib/proactive/cycle";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** JARVIS's background intelligence cycle (`npm run local` calls this every 5 minutes; each check keeps its own pace). */
export async function GET(req: Request) {
  try {
    if (!env.cronSecret) return fail("CRON_SECRET is not configured.", 503);
    if (req.headers.get("authorization") !== `Bearer ${env.cronSecret}`) return fail("Unauthorized.", 401);
    const userId = await ownerUserId();
    if (!userId) return ok({ skipped: "no account" });
    return ok(await runCycle(userId, await userTimezone(userId)));
  } catch (e) { return handleError(e); }
}
