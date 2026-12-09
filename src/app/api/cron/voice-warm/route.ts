import { env } from "@/lib/env";
import { ok, fail, handleError } from "@/lib/api";
import { kokoroAvailable, localTts } from "@/lib/voice/local-tts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * `npm run local` calls this once at start: loads JARVIS's American voice into
 * memory (and downloads it the first time), so the first reply isn't slow.
 */
export async function GET(req: Request) {
  try {
    if (!env.cronSecret) return fail("CRON_SECRET is not configured.", 503);
    if (req.headers.get("authorization") !== `Bearer ${env.cronSecret}`) return fail("Unauthorized.", 401);
    if (!kokoroAvailable()) return ok({ warmed: false });
    const t0 = Date.now();
    await localTts("Ready.", "en");
    return ok({ warmed: true, ms: Date.now() - t0 });
  } catch (err) {
    return handleError(err);
  }
}
