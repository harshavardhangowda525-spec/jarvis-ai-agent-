import { z } from "zod";
import { callerUser } from "@/lib/calls/device-auth";
import { ok, handleError } from "@/lib/api";
import { recordBeat } from "@/lib/addons/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Svc = z.object({ name: z.string().max(60), ok: z.boolean().nullable(), note: z.string().max(120), restartedAt: z.string().max(40).optional() });
const Body = z.object({ machine: z.string().min(1).max(60), role: z.string().max(80).default(""), services: z.array(Svc).max(12) });
/** #1 #2 a machine's watchdog checking in (every 5 min). Answers whether tonight's backup is due. */
export async function POST(req: Request) {
  try {
    const user = await callerUser(req);
    const b = Body.parse(await req.json());
    return ok(await recordBeat(user.id, b.machine, b.role, b.services));
  } catch (e) { return handleError(e); }
}
