import { z } from "zod";
import { callerUser } from "@/lib/calls/device-auth";
import { ok, handleError } from "@/lib/api";
import { tvCheckIn } from "@/lib/tv/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({
  connected: z.boolean(),
  error: z.string().max(300).nullable().optional(),
  results: z.array(z.object({ id: z.string().max(80), ok: z.boolean(), error: z.string().max(300).optional(), at: z.string().max(40) })).max(20).optional(),
});
/** The laptop's TV bridge checks in: adb state + results → the TV's address and commands to run. */
export async function POST(req: Request) {
  try {
    const user = await callerUser(req);
    return ok(await tvCheckIn(user.id, Body.parse(await req.json())));
  } catch (e) { return handleError(e); }
}
