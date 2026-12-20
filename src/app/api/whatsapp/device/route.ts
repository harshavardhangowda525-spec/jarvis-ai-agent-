import { z } from "zod";
import { callerUser } from "@/lib/calls/device-auth";
import { ok, handleError } from "@/lib/api";
import { deviceCheckIn } from "@/lib/whatsapp/web";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({
  loggedIn: z.boolean(), needsQr: z.boolean().default(false),
  sent: z.array(z.object({ id: z.string().max(80), to: z.string().max(20), name: z.string().max(120).optional(), ok: z.boolean(), error: z.string().max(300).optional(), at: z.string().max(40), text: z.string().max(4000), file: z.object({ kind: z.literal("quotation"), id: z.string().max(60), name: z.string().max(200) }).optional() })).max(20).optional(),
  inbox: z.array(z.object({ chat: z.string().max(200), text: z.string().max(1000), at: z.string().max(40), history: z.array(z.object({ me: z.boolean(), text: z.string().max(600) })).max(20).optional() })).max(50).optional(),
  replied: z.array(z.object({ chat: z.string().max(200), at: z.string().max(40) })).max(30).optional(),
});

/** WhatsApp Web on your laptop checks in: what it sent, new chats → the next messages to send. */
export async function POST(req: Request) {
  try {
    const user = await callerUser(req);
    const body = Body.parse(await req.json());
    const r = await deviceCheckIn(user.id, body);
    // you replied to a chat yourself → JARVIS stops asking you about it
    if (body.replied?.length) await import("@/lib/replies/service").then((m) => m.youReplied(user.id, body.replied!.map((x) => x.chat))).catch((e) => console.warn("[replies] replied:", (e as Error).message));
    // a new message just came in → start drafting its reply right now (not when the orb next asks)
    const g = globalThis as unknown as { __deskTickAt?: number };
    const due = Date.now() - (g.__deskTickAt ?? 0) > 30_000; // 30 s: each desk check reads the reply desk from the database
    if ((body.inbox?.length || due) && process.env.ORB_REPLIES !== "off") {
      g.__deskTickAt = Date.now();
      void import("@/lib/replies/service").then((m) => m.refreshDesk(user.id)).catch((e) => console.warn("[replies] drafting:", (e as Error).message));
    }
    return ok(r);
  } catch (e) { return handleError(e); }
}
