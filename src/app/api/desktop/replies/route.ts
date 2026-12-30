import { z } from "zod";
import { callerUser } from "@/lib/calls/device-auth";
import { ok, handleError } from "@/lib/api";
import { refreshDesk, answerDraft, markReported, setPresence } from "@/lib/replies/service";
import { awaySummary } from "@/lib/replies/rules";
import { quietCheck, wake } from "@/lib/db-saver";
import { unseenInbound, markInboundShown } from "@/lib/calls/inbound";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** The reply desk + calls the Sarvam receptionist answered for you, not yet shown on the orb. */
async function look(userId: string) {
  const { pending, autoSent, failed } = await refreshDesk(userId);
  return { pending, autoSent, failed, calls: await unseenInbound(userId).catch(() => []) };
}

/** The orb (laptop key): new messages with drafted replies waiting for your yes. */
export async function GET(req: Request) {
  try {
    const user = await callerUser(req);
    // the orb says how long since you last touched the laptop → "away" (busy notes go out by themselves)
    const idle = Number(new URL(req.url).searchParams.get("idle"));
    if (Number.isFinite(idle) && idle >= 0) await setPresence(user.id, idle).catch(() => {});
    // a Zepto order on its way: checked about once a minute → JARVIS phones you ~2 minutes before it arrives
    void import("@/lib/zepto").then((m) => m.zeptoArrivalTick(user.id)).catch(() => {});
    // nothing waiting and no new WhatsApp message on this laptop: the database is asked about every 45 s, not every 15 s
    const nothing = { pending: [], autoSent: [], failed: [], calls: [] };
    const { pending, autoSent, failed, calls } = await quietCheck<Awaited<ReturnType<typeof look>>>(`replies:${user.id}`, { state: String(idle >= 60), busy: false, ms: 40_000, idle: () => nothing }, async () => {
      const r = await look(user.id);
      if (r.pending.length || r.autoSent.length || r.failed.length || r.calls.length) wake(`replies:${user.id}`); // something is open: keep looking
      return r;
    });
    // replies that went out are no longer announced one by one (the 21:00 card counts them); failures still are
    if (autoSent.length) await markReported(user.id, autoSent.map((x) => x.id));
    const both = [...failed];
    return ok({ calls, pending: pending.slice(0, 5), autoSent: both.map((x) => ({ id: x.id, who: x.who, where: x.where, incoming: x.incoming, reply: x.status === "failed" ? `NOT SENT (${x.error ?? "failed"}): ${x.reply}` : x.reply })), summary: awaySummary([], failed) });
  } catch (err) { return handleError(err); }
}

const Body = z.object({ id: z.string().min(1).max(100).optional(), ids: z.array(z.string().max(100)).max(100).optional(), action: z.enum(["send", "skip", "seen", "calls_seen"]), text: z.string().max(4000).optional() });
/** Your answer: send (the exact text you saw, or your edit) or skip. */
export async function POST(req: Request) {
  try {
    const user = await callerUser(req);
    const b = Body.parse(await req.json());
    if (b.action === "seen") { await markReported(user.id, b.ids ?? []); return ok({ ok: true }); }
    if (b.action === "calls_seen") { await markInboundShown(user.id, b.ids ?? []); return ok({ ok: true }); }
    if (!b.id) return ok({ ok: false, note: "Which reply?" });
    return ok(await answerDraft(user.id, b.id, b.action, b.text));
  } catch (err) { return handleError(err); }
}
