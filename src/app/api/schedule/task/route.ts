import { z } from "zod";
import { callerUser } from "@/lib/calls/device-auth";
import { ok, fail, handleError } from "@/lib/api";
import { getDb } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({ id: z.string().min(1), action: z.enum(["done", "snooze", "skip"]), minutes: z.number().int().min(1).max(24 * 60).optional() });

/** The orb's answer to a task reminder: done, snooze N minutes, or skip. */
export async function POST(req: Request) {
  try {
    const user = await callerUser(req);
    const b = Body.parse(await req.json());
    const db = getDb();
    const t = await db.task.findFirst({ where: { id: b.id, userId: user.id }, select: { id: true, title: true } });
    if (!t) return fail("Task not found.", 404);
    if (b.action === "done") await db.task.update({ where: { id: t.id }, data: { status: "done", completedAt: new Date() } });
    else if (b.action === "snooze") await db.task.update({ where: { id: t.id }, data: { dueAt: new Date(Date.now() + (b.minutes ?? 10) * 60_000) } });
    else await db.task.update({ where: { id: t.id }, data: { dueAt: null } });
    return ok({ title: t.title, action: b.action, minutes: b.minutes ?? 10 });
  } catch (e) { return handleError(e); }
}
