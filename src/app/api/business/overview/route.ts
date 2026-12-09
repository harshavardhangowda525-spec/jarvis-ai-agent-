import { requireUser } from "@/lib/auth/session";
import { ok, handleError } from "@/lib/api";
import { businessOverview } from "@/lib/autopilot/business";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET() {
  try { const u = await requireUser(); return ok(await businessOverview(u.id)); }
  catch (e) { return handleError(e); }
}
