import { z } from "zod";
import { callerUser } from "@/lib/calls/device-auth";
import { ok, handleError } from "@/lib/api";
import { dashboardAway, dashboardBeat, dashboardOpen } from "@/lib/desktop/presence";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({ action: z.enum(["beat", "away", "check"]) });

/** beat / away: the dashboard (open & visible, or gone) · check: the laptop orb asks whether to stay quiet. */
export async function POST(req: Request) {
  try {
    const user = await callerUser(req);
    const { action } = Body.parse(await req.json().catch(() => ({ action: "away" })));
    if (action === "beat") dashboardBeat(user.id);
    if (action === "away") dashboardAway(user.id);
    return ok({ dashboard: dashboardOpen(user.id) });
  } catch (e) { return handleError(e); }
}
