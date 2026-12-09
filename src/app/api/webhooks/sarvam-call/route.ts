import { ok, fail, handleError } from "@/lib/api";
import { recordResult } from "@/lib/calls/sarvam-agent";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Sarvam's report after each call JARVIS placed (connected / no answer / busy / failed,
 * with the transcript). Sarvam doesn't sign these, so each call's address carries its
 * own one-time code (?c=&t=) and only that call's record can be updated with it.
 */
export async function POST(req: Request) {
  try {
    const u = new URL(req.url);
    const c = u.searchParams.get("c") ?? "", t = u.searchParams.get("t") ?? "";
    if (!c || !t) return fail("Unauthorized.", 401);
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return fail("Bad request.", 400);
    return (await recordResult(c, t, body)) ? ok({ received: true }) : fail("Unauthorized.", 401);
  } catch (err) {
    return handleError(err);
  }
}
