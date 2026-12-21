import { z } from "zod";
import { callerUser } from "@/lib/calls/device-auth";
import { ok, fail, handleError } from "@/lib/api";
import { getDb } from "@/lib/db";
import { CallError, callsConfigured, ownerFirstName, ownerPhone, placeCall } from "@/lib/calls/sarvam-agent";
import { quietNow } from "@/lib/calls/alert-calls";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({ title: z.string().min(1).max(200), at: z.string().max(10).optional() });
const GAP_MS = 10 * 60_000, MAX_PER_DAY = 15;

/**
 * You're away from the laptop when a schedule block / task is due: JARVIS phones you instead.
 * Never in quiet hours (JARVIS_CALL_QUIET, default 22–8), at least 10 minutes apart, at most 15 a day.
 */
export async function POST(req: Request) {
  try {
    const user = await callerUser(req);
    const b = Body.parse(await req.json());
    // you don't want a phone call just for your schedule — reminders stay on the laptop (SCHEDULE_CALLS=on to bring calls back)
    if (!/^(on|1|true|yes)$/i.test(process.env.SCHEDULE_CALLS ?? "")) return ok({ called: false, why: "schedule reminders don't phone you" });
    if (quietNow("Asia/Kolkata")) return ok({ called: false, why: "quiet hours" });
    if (!callsConfigured().ok || !ownerPhone()) return ok({ called: false, why: "calls aren't set up (Sarvam + JARVIS_OWNER_PHONE)" });
    const db = getDb();
    const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
    const row = await db.integration.findUnique({ where: { userId_provider: { userId: user.id, provider: "schedule_calls" } }, select: { metadata: true } });
    const m = (row?.metadata as { date?: string; n?: number; last?: number } | null) ?? {};
    const n = m.date === today ? m.n ?? 0 : 0;
    if (n >= MAX_PER_DAY || (m.last && Date.now() - m.last < GAP_MS)) return ok({ called: false, why: "too soon after the last reminder call" });
    const metadata = { date: today, n: n + 1, last: Date.now() };
    await db.integration.upsert({ where: { userId_provider: { userId: user.id, provider: "schedule_calls" } }, create: { userId: user.id, provider: "schedule_calls", status: "connected", metadata }, update: { metadata } });
    try {
      await placeCall(user.id, { kind: "me", to: ownerPhone()!, purpose: `${b.title}${b.at ? `, which starts at ${b.at}` : ""} — let's grind`, ownerName: await ownerFirstName(user.id) });
    } catch (e) { if (e instanceof CallError) return fail(e.message, 400); throw e; }
    return ok({ called: true });
  } catch (e) { return handleError(e); }
}
