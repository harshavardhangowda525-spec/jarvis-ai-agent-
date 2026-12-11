import { callerUser } from "@/lib/calls/device-auth";
import { ok, handleError } from "@/lib/api";
import { recallYesterday, recallLine } from "@/lib/recall";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Yesterday, for the recall screen (signed in) or the corner orb (laptop key): the panels + what JARVIS says. */
export async function GET(req: Request) {
  try {
    const user = await callerUser(req);
    const r = await recallYesterday(user.id);
    return ok({ ...r, line: recallLine(r) });
  } catch (e) { return handleError(e); }
}
