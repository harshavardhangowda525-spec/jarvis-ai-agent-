import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { ok, fail, handleError } from "@/lib/api";
import { decideItem } from "@/lib/autopilot/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({ decision: z.enum(["approve", "reject", "revise"]), note: z.string().max(4000).optional() });

/** Your decision on a held reply or payout: approve sends it, revise edits the draft, reject drops it. */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  try {
    const u = await requireUser();
    const b = schema.parse(await req.json());
    try { return ok({ detail: await decideItem(u.id, params.id, b.decision, b.note) }); }
    catch (e) { return fail((e as Error).message, 400); }
  } catch (e) { return handleError(e); }
}
