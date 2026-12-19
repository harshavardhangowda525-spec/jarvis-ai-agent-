import { ok, fail, handleError } from "@/lib/api";
import { inboundKeyOk, agentMatches, recordInbound } from "@/lib/calls/inbound";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Sarvam's report after the receptionist agent answers a call on JARVIS's number.
 * Sarvam doesn't sign these, so the address carries a long secret: ?k=<SARVAM_INBOUND_SECRET>.
 */
export async function POST(req: Request) {
  try {
    if (!inboundKeyOk(new URL(req.url).searchParams.get("k"))) return fail("Unauthorized.", 401);
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return fail("Bad request.", 400);
    if (!agentMatches(body)) return ok({ received: false, note: "different agent" });
    return ok(await recordInbound(body));
  } catch (err) {
    return handleError(err);
  }
}
