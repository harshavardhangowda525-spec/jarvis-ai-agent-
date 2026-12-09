import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { ok, handleError } from "@/lib/api";
import { setRules } from "@/lib/autopilot/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({ enabled: z.boolean(), email: z.boolean(), instagram: z.boolean(), leads: z.boolean(), meetings: z.boolean() }).partial();

export async function PUT(req: Request) {
  try { const u = await requireUser(); return ok(await setRules(u.id, schema.parse(await req.json()))); }
  catch (e) { return handleError(e); }
}
