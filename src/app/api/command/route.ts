import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { ok, handleError } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

type Fields = Record<string, string>;

/**
 * The command-centre home screen's cards, all real: calls the receptionist answered, WhatsApp replies waiting,
 * the pipeline, NIFTYBEES, what's next on the calendar and the latest activity.
 * Each part fails on its own — one slow source never blanks the screen.
 */
export async function GET() {
  try {
    const user = await requireUser();
    const db = getDb();
    const [calls, drafts, pipeline, activity, finder, market, upcoming] = await Promise.all([
      db.agentCall.findMany({ where: { userId: user.id, kind: "inbound", createdAt: { gte: new Date(Date.now() - 3 * 86_400_000) } }, orderBy: { createdAt: "desc" }, take: 4, select: { id: true, toName: true, toNumber: true, purpose: true, variables: true, createdAt: true } }).catch(() => []),
      import("@/lib/replies/service").then((m) => m.pendingDrafts(user.id)).catch(() => []),
      db.prospect.groupBy({ by: ["status"], where: { userId: user.id }, _count: { _all: true } }).catch(() => []),
      db.activityEvent.findMany({ where: { userId: user.id }, orderBy: { timestamp: "desc" }, take: 10, select: { id: true, action: true, status: true, timestamp: true } }).catch(() => []),
      db.mapsFinder.findUnique({ where: { userId: user.id }, select: { lastSeenAt: true } }).catch(() => null),
      niftybees().catch(() => null),
      nextEvents(user.id).catch(() => []),
    ]);
    return ok({
      laptopOnline: !!finder?.lastSeenAt && Date.now() - finder.lastSeenAt.getTime() < 3 * 60_000,
      calls: calls.map((c) => {
        const v = (c.variables ?? {}) as { fields?: Fields; priority?: string };
        const f = v.fields ?? {};
        return { id: c.id, name: c.toName ?? "Caller", business: f.BUSINESS ?? null, number: c.toNumber, needs: f.NEEDS ?? c.purpose, callback: f.CALLBACK_TIME ?? null, urgent: v.priority === "URGENT", personal: /personal/i.test(f.TYPE ?? ""), at: c.createdAt };
      }),
      drafts,
      pipeline: (pipeline as { status: string; _count: { _all: number } }[]).map((p) => ({ status: p.status, n: p._count._all })).sort((a, b) => b.n - a.n).slice(0, 4),
      activity: activity.map((a) => ({ id: a.id, text: a.action.slice(0, 90), status: a.status, at: a.timestamp })),
      market, upcoming,
    });
  } catch (e) { return handleError(e); }
}

async function niftybees() {
  const { marketReport } = await import("@/lib/market/report");
  const r = await Promise.race([marketReport("NIFTYBEES"), new Promise<null>((res) => setTimeout(() => res(null), 8000))]);
  if (!r) return null;
  return { price: r.price, change: r.change, changePct: r.changePct, note: r.note, points: r.chart.slice(-48).map((p) => p.c) };
}

async function nextEvents(userId: string) {
  const row = await getDb().integration.findUnique({ where: { userId_provider: { userId, provider: "google" } }, select: { status: true } });
  if (row?.status !== "connected") return [];
  const { getGoogleAccessToken } = await import("@/lib/integrations/google");
  const token = await getGoogleAccessToken(userId).catch(() => null);
  if (!token) return [];
  const url = new URL("https://www.googleapis.com/calendar/v3/calendars/primary/events");
  url.searchParams.set("singleEvents", "true");
  url.searchParams.set("orderBy", "startTime");
  url.searchParams.set("timeMin", new Date().toISOString());
  url.searchParams.set("timeMax", new Date(Date.now() + 3 * 86_400_000).toISOString());
  url.searchParams.set("maxResults", "3");
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) return [];
  const j = (await res.json()) as { items?: { summary?: string; start?: { dateTime?: string; date?: string } }[] };
  return (j.items ?? []).map((e) => ({ title: String(e.summary ?? "Event").slice(0, 60), at: e.start?.dateTime ?? e.start?.date ?? null }));
}
