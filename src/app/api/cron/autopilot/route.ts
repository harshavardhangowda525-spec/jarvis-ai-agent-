import { env } from "@/lib/env";
import { ok, fail, handleError } from "@/lib/api";
import { getDb } from "@/lib/db";
import { emailTick } from "@/lib/autopilot/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Business autopilot: check Gmail for every user who set it up (`npm run local` calls this every 2 minutes). */
export async function GET(req: Request) {
  try {
    if (!env.cronSecret) return fail("CRON_SECRET is not configured.", 503);
    if (req.headers.get("authorization") !== `Bearer ${env.cronSecret}`) return fail("Unauthorized.", 401);
    const users = await getDb().autopilotSettings.findMany({ select: { userId: true } });
    const results = [];
    for (const u of users) results.push({ userId: u.userId, ...(await emailTick(u.userId).catch((e) => ({ checked: 0, autoSent: 0, drafted: 0, skipped: (e as Error).message }))) });
    return ok({ results });
  } catch (e) { return handleError(e); }
}
