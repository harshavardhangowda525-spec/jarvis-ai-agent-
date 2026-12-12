import { z } from "zod";
import { callerUser } from "@/lib/calls/device-auth";
import { ok, handleError } from "@/lib/api";
import { refreshDesk, answerDraft } from "@/lib/replies/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** The orb (laptop key): new messages with drafted replies waiting for your yes. */
export async function GET(req: Request) {
  try {
    const user = await callerUser(req);
    const pending = await refreshDesk(user.id);
    return ok({ pending: pending.slice(0, 5) });
  } catch (err) { return handleError(err); }
}

const Body = z.object({ id: z.string().min(1).max(100), action: z.enum(["send", "skip"]), text: z.string().max(4000).optional() });
/** Your answer: send (the exact text you saw, or your edit) or skip. */
export async function POST(req: Request) {
  try {
    const user = await callerUser(req);
    const b = Body.parse(await req.json());
    return ok(await answerDraft(user.id, b.id, b.action, b.text));
  } catch (err) { return handleError(err); }
}
