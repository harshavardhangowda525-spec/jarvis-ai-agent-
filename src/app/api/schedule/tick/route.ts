import { callerUser } from "@/lib/calls/device-auth";
import { ok, handleError } from "@/lib/api";
import { getDb } from "@/lib/db";
import { dueNow, istParts } from "@/lib/schedule/plan";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The laptop asks every minute: which schedule reminders are due now (each one only once). */
export async function POST(req: Request) {
  try {
    const user = await callerUser(req);
    const now = new Date();
    const due = dueNow(now);
    if (!due.length) return ok({ due: [] });
    const db = getDb();
    const row = await db.integration.findUnique({ where: { userId_provider: { userId: user.id, provider: "schedule_sent" } }, select: { metadata: true } });
    const today = istParts(now).date;
    const prev = (row?.metadata as { date?: string; keys?: string[] } | null) ?? {};
    const sent = new Set(prev.date === today ? prev.keys ?? [] : []);
    const fresh = due.filter((d) => !sent.has(d.key));
    if (!fresh.length) return ok({ due: [] });
    fresh.forEach((d) => sent.add(d.key));
    const metadata = { date: today, keys: [...sent] };
    await db.integration.upsert({ where: { userId_provider: { userId: user.id, provider: "schedule_sent" } }, create: { userId: user.id, provider: "schedule_sent", status: "connected", metadata }, update: { metadata } });
    return ok({ due: fresh });
  } catch (e) { return handleError(e); }
}
