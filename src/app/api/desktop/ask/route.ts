import { z } from "zod";
import { callerUser } from "@/lib/calls/device-auth";
import { getDb } from "@/lib/db";
import { ok, fail, handleError, rateLimit } from "@/lib/api";
import { manualTurn } from "@/lib/prospects/command";
import { runAgent } from "@/lib/ai/agent";
import { recordActivity } from "@/lib/activity/record";
import { isTrivialCommand } from "@/lib/activity/tool-events";
import { heardContext, recentHeard } from "@/lib/desktop/heard";
import { sayToSecondPc } from "@/lib/second-pc/hub";
import { summaryPopup, type Popup } from "@/lib/desktop/popups";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** The conversation the corner orb talks in (one per person, so it remembers what you just said). */
const ORB_TITLE = "JARVIS · laptop orb";
const Body = z.object({ text: z.string().trim().min(1).max(2000) });

/**
 * The corner orb on your laptop (signed in with the laptop key): one spoken command → the same
 * JARVIS brain and tools as the dashboard → the reply to speak, plus a short list of what it did.
 * Everything JARVIS's tools ask first for (sending, calling a client, paying) still asks first.
 */
export async function POST(req: Request) {
  try {
    const user = await callerUser(req);
    if (!rateLimit(`orb:${user.id}`, 30, 60_000).allowed) return fail("Slow down — too many commands.", 429);
    const { text } = Body.parse(await req.json());
    // "… on my second laptop": straight to that PC, before the database and the brain
    const there = await sayToSecondPc(text);
    if (there) {
      void recordActivity(user.id, { category: "command", agent: "JARVIS", source: "laptop", action: text, result: there.slice(0, 220), status: "info" }).catch(() => {});
      return ok({ reply: there, did: [], error: null, popup: null, navigate: null, openUrl: null });
    }
    const db = getDb();
    const [profile, found] = await Promise.all([
      db.profile.findUnique({ where: { userId: user.id } }),
      db.conversation.findFirst({ where: { userId: user.id, title: ORB_TITLE }, orderBy: { updatedAt: "desc" } }),
    ]);
    const convo = found ?? await db.conversation.create({ data: { userId: user.id, title: ORB_TITLE, agent: "jarvis" } });
    const rows = await db.message.findMany({ where: { conversationId: convo.id, userId: user.id, role: { in: ["user", "assistant"] } }, orderBy: { createdAt: "desc" }, take: 10 });
    const history = rows.reverse().map((m) => ({ role: m.role as "user" | "assistant", content: m.content }));
    await db.message.create({ data: { conversationId: convo.id, userId: user.id, role: "user", content: text } });
    // what the laptop heard around you in the last 90 minutes (a call, a chat) → JARVIS can summarise it and act on it
    const heard = heardContext(await recentHeard(user.id, 90).catch(() => []), profile?.timezone ?? "UTC");

    let reply = "", error: string | null = null;
    const did: string[] = [];
    let popup: Popup | null = null;
    let navigate: string | null = null;
    let openUrl: string | null = null;
    try {
      for await (const ev of manualTurn(req, user.id, text, req.signal, runAgent({
          signal: req.signal,
        userId: user.id, timezone: profile?.timezone ?? "UTC", assistantName: profile?.assistantName ?? "JARVIS",
        displayName: profile?.displayName ?? null, history, historyTotal: rows.length, message: text + heard, startedAt: Date.now(),
        preferredProvider: (profile as { aiProvider?: string | null } | null)?.aiProvider ?? null,
      }))) {
        if (ev.type === "done") reply = ev.text;
        // a page to show (calendar, map, studio, recall…): the orb opens it on the laptop
        if (ev.type === "navigate" && typeof ev.path === "string" && ev.path.startsWith("/dashboard")) navigate = ev.path;
        // a web page to open (search, YouTube, a link): the orb opens it on the laptop at once
        if (ev.type === "open" && /^https?:\/\//.test(ev.url) && !ev.opened) openUrl = ev.url; // already in Edge → don't open twice
        if (ev.type === "error") error = ev.message;
        if (ev.type === "tool" && ev.status === "ok" && ev.summary) did.push(ev.summary.slice(0, 160));
        if (ev.type === "tool" && ev.status === "ok" && ev.popup) popup = ev.popup; // the last job's pop-up
      }
    } catch (e) { error = String((e as Error)?.message ?? e).replace(/\s+/g, " ").slice(0, 200); }
    if (!reply) reply = error ? `Sorry — I couldn't do that: ${error}` : "Done.";
    await db.message.create({ data: { conversationId: convo.id, userId: user.id, role: "assistant", content: reply } }).catch(() => {});
    await db.conversation.update({ where: { id: convo.id }, data: { updatedAt: new Date() } }).catch(() => {});
    if (!isTrivialCommand(text)) {
      await recordActivity(user.id, {
        category: "command", agent: "JARVIS", source: "laptop", action: text,
        result: error ? `Failed: ${error}` : reply.slice(0, 220), status: error ? "failed" : did.length ? "success" : "info",
      }).catch(() => {});
    }
    if (!popup && !error) popup = summaryPopup(text, reply);
    return ok({ reply, did: did.slice(0, 6), error, popup, navigate, openUrl });
  } catch (e) { return handleError(e); }
}
