import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { ok, fail, handleError } from "@/lib/api";
import { findNearby, focusPlace, geoState, saveHere, GeoError } from "@/lib/geo/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** The geo view's current state (where you are, what was found, which one is picked). */
export async function GET() {
  try {
    const user = await requireUser();
    return ok({ state: await geoState(user.id) });
  } catch (e) { return handleError(e); }
}

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("here"), lat: z.number(), lng: z.number(), accuracy: z.number().nullable().optional() }),
  z.object({ action: z.literal("nearby"), q: z.string().min(1).max(80) }),
  z.object({ action: z.literal("pick"), index: z.number().int().min(0).max(20) }),
]);

export async function POST(req: Request) {
  try {
    const user = await requireUser();
    const b = Body.parse(await req.json());
    if (b.action === "here") return ok({ here: await saveHere(user.id, b.lat, b.lng, b.accuracy) });
    if (b.action === "nearby") return ok({ state: await findNearby(user.id, b.q) });
    return ok({ state: (await focusPlace(user.id, b.index)).state });
  } catch (e) {
    if (e instanceof GeoError) return fail(e.message, 400);
    return handleError(e);
  }
}
