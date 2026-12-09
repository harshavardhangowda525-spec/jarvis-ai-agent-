import { requireUser } from "@/lib/auth/session";
import { ok, handleError } from "@/lib/api";
import { getDb } from "@/lib/db";
import { getRules } from "@/lib/autopilot/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The Conversations page: what the autopilot handled / holds, your rules and today's numbers. */
export async function GET(req: Request) {
  try {
    const u = await requireUser();
    const ch = new URL(req.url).searchParams.get("channel");
    const db = getDb();
    const since = new Date(Date.now() - 86_400_000);
    const where = { userId: u.id, status: { not: "ignored" }, ...(ch === "email" || ch === "instagram" || ch === "payout" ? { channel: ch } : {}), ...(ch === "waiting" ? { status: "pending" } : {}) };
    const [items, rules, counts, today, google] = await Promise.all([
      db.autopilotItem.findMany({ where, orderBy: { createdAt: "desc" }, take: 80 }),
      getRules(u.id),
      db.autopilotItem.groupBy({ by: ["channel"], where: { userId: u.id, status: { not: "ignored" } }, _count: true }),
      db.autopilotItem.groupBy({ by: ["status"], where: { userId: u.id, createdAt: { gte: since }, status: { not: "ignored" } }, _count: true }),
      db.integration.findUnique({ where: { userId_provider: { userId: u.id, provider: "google" } }, select: { status: true } }),
    ]);
    const c = (s: string) => today.find((t) => t.status === s)?._count ?? 0;
    const pending = await db.autopilotItem.count({ where: { userId: u.id, status: "pending" } });
    return ok({
      rules, items,
      counts: { all: counts.reduce((s, x) => s + x._count, 0), email: counts.find((x) => x.channel === "email")?._count ?? 0, instagram: counts.find((x) => x.channel === "instagram")?._count ?? 0, waiting: pending },
      today: { autoSent: c("auto_sent"), sent: c("sent"), pending: c("pending"), total: today.reduce((s, x) => s + x._count, 0) },
      sources: { gmail: google?.status === "connected", instagram: !!(process.env.INSTAGRAM_ACCESS_TOKEN || "").trim() || undefined },
    });
  } catch (e) { return handleError(e); }
}
