import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { ok, handleError } from "@/lib/api";
import { getLive, type CallerLive } from "@/lib/calls/live";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ago = (d: Date | null | undefined) => (d ? Date.now() - d.getTime() : null);

/**
 * The JARVIS Core screen's side panels: what's happening in the background, all real —
 * the laptop helper, the call in progress, the CRM pipeline and the latest activity.
 * Each part fails on its own (one missing table never blanks the screen).
 */
export async function GET() {
  try {
    const user = await requireUser();
    const db = getDb();
    const [finder, phone, pipeline, activity, calls] = await Promise.all([
      db.mapsFinder.findUnique({ where: { userId: user.id }, select: { lastSeenAt: true, device: true } }).catch(() => null),
      db.phoneLink.findUnique({ where: { userId: user.id }, select: { enabled: true, mode: true, callMethod: true, callerStatus: true, callerSeenAt: true } }).catch(() => null),
      db.prospect.groupBy({ by: ["status"], where: { userId: user.id }, _count: { _all: true } }).catch(() => []),
      db.activityEvent.findMany({ where: { userId: user.id }, orderBy: { timestamp: "desc" }, take: 9, select: { id: true, agent: true, action: true, result: true, status: true, timestamp: true } }).catch(() => []),
      db.prospectCall.count({ where: { userId: user.id, createdAt: { gte: new Date(Date.now() - 86_400_000) } } }).catch(() => 0),
    ]);
    const seen = ago(finder?.lastSeenAt);
    // the call in progress: this server's memory, else what the laptop last saved (Vercel runs many copies)
    const mem = getLive(user.id);
    const saved = phone?.callerStatus as unknown as CallerLive | null;
    const fresh = phone?.callerSeenAt && Date.now() - phone.callerSeenAt.getTime() < 90_000;
    const live = mem ?? (fresh && saved ? saved : null);
    return ok({
      laptop: { online: seen != null && seen < 3 * 60_000, seenMsAgo: seen, device: finder?.device?.split(" (")[0] ?? null },
      calls: {
        enabled: !!phone?.enabled, via: phone?.callMethod ?? null, today: calls,
        running: !!live?.running, wait: live?.wait ?? null, error: live?.error ?? null,
        lines: (live?.lines ?? []).slice(-4).map((l) => ({ who: l.who, text: l.text.slice(0, 160) })),
      },
      pipeline: Object.fromEntries((pipeline as { status: string; _count: { _all: number } }[]).map((p) => [p.status, p._count._all])),
      activity: (activity as { id: string; agent: string; action: string; result: string | null; status: string; timestamp: Date }[]).map((a) => ({ id: a.id, agent: a.agent, action: a.action.slice(0, 120), result: a.result?.slice(0, 140) ?? null, status: a.status, at: a.timestamp.toISOString() })),
    });
  } catch (e) { return handleError(e); }
}
