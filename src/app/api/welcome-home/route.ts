import { requireUser } from "@/lib/auth/session";
import { ok, handleError } from "@/lib/api";
import { dayReport } from "@/lib/autopilot/report";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** What happened yesterday (?days=0 for today so far). */
export async function GET(req: Request) {
  try {
    const u = await requireUser();
    const d = Number(new URL(req.url).searchParams.get("days") ?? 1);
    return ok(await dayReport(u.id, Number.isFinite(d) ? Math.min(Math.max(Math.round(d), 0), 7) : 1));
  } catch (e) { return handleError(e); }
}
