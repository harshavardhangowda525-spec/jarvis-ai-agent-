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
    const db = getDb();
    // your own tasks with a time (set by voice or in Tasks): due now, not done yet
    const tasks = await db.task.findMany({ where: { userId: user.id, status: "pending", dueAt: { gte: new Date(now.getTime() - 10 * 60_000), lte: new Date(now.getTime() + 60_000) } }, select: { id: true, title: true, dueAt: true }, take: 5 });
    const due = [...dueNow(now), ...tasks.map((t) => ({ key: `task|${t.id}|${t.dueAt!.getTime()}`, title: t.title, at: "", taskId: t.id,
      text: `Hey buddy, it's time for: ${t.title}. Is it done, or shall I snooze it?` }))];
    if (!due.length) return ok({ due: [] });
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
