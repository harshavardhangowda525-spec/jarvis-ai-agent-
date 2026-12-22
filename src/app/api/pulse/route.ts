import { z } from "zod";
import { callerUser } from "@/lib/calls/device-auth";
import { ok, fail, handleError } from "@/lib/api";
import { approvePulse, declineDraft, pulseCycle, pulseOverview, setPulsePaused } from "@/lib/pulse/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Pulse CRM follow-ups: status, drafts waiting for your OK, and what was sent / replied / handed over. */
export async function GET(req: Request) {
  try { const user = await callerUser(req); return ok(await pulseOverview(user.id)); } catch (e) { return handleError(e); }
}

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("run") }),
  z.object({ action: z.literal("approve") }),
  z.object({ action: z.literal("decline"), id: z.string().max(40) }),
  z.object({ action: z.literal("pause") }),
  z.object({ action: z.literal("resume") }),
]);
/** The laptop key may only pause. Approving, declining, resuming and running are yours (signed in). */
export async function POST(req: Request) {
  try {
    const user = await callerUser(req);
    const b = Body.parse(await req.json());
    if (req.headers.get("authorization") && b.action !== "pause") return fail("Not allowed with the laptop key — do this on the dashboard.", 403);
    switch (b.action) {
      case "run": return ok(await pulseCycle(user.id));
      case "approve": return ok(await approvePulse(user.id, "dashboard"));
      case "decline": return ok({ declined: await declineDraft(user.id, b.id) });
      case "pause": await setPulsePaused(user.id, true); return ok({ paused: true });
      case "resume": await setPulsePaused(user.id, false); return ok({ paused: false });
    }
  } catch (e) { return handleError(e); }
}
