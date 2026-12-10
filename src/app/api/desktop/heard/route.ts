import { z } from "zod";
import { callerUser } from "@/lib/calls/device-auth";
import { ok, handleError, rateLimit, fail } from "@/lib/api";
import { saveHeard } from "@/lib/desktop/heard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({ lines: z.array(z.object({ at: z.string().max(40), text: z.string().max(2000) })).max(100) });

/** The laptop orb sends what it heard around you (every ~45 s); JARVIS keeps it as background memory. */
export async function POST(req: Request) {
  try {
    const user = await callerUser(req);
    if (!rateLimit(`heard:${user.id}`, 20, 60_000).allowed) return fail("Too many.", 429);
    const { lines } = Body.parse(await req.json());
    const saved = await saveHeard(user.id, lines);
    return ok({ saved });
  } catch (e) { return handleError(e); }
}
