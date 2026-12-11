import { z } from "zod";
import { callerUser } from "@/lib/calls/device-auth";
import { ok, handleError } from "@/lib/api";
import { instagramCheckIn } from "@/lib/outreach/instagram";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({
  loggedIn: z.boolean(), needsLogin: z.boolean(),
  result: z.object({ id: z.string().min(1).max(40), ok: z.boolean(), error: z.string().max(300).optional() }).nullable().optional(),
});

/** The laptop's Instagram (JARVIS's browser, laptop key): its state + last DM's result → the next DM, if it's time. */
export async function POST(req: Request) {
  try { const user = await callerUser(req); return ok(await instagramCheckIn(user.id, Body.parse(await req.json()))); }
  catch (e) { return handleError(e); }
}
