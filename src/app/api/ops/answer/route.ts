import { z } from "zod";
import { callerUser } from "@/lib/calls/device-auth";
import { ok, handleError } from "@/lib/api";
import { answerAsk, cardsShown } from "@/lib/ops/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({ id: z.string().max(200).optional(), action: z.enum(["send", "skip", "shown"]), count: z.number().int().min(0).max(20).optional() });
/** SEND / SKIP on a reminder or renewal, or "these cards were shown". */
export async function POST(req: Request) {
  try {
    const user = await callerUser(req);
    const b = Body.parse(await req.json());
    if (b.action === "shown") { await cardsShown(user.id, b.count ?? 0); return ok({ ok: true }); }
    if (!b.id) return ok({ ok: false, note: "Which one?" });
    return ok(await answerAsk(user.id, b.id, b.action));
  } catch (e) { return handleError(e); }
}
