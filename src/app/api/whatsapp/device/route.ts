import { z } from "zod";
import { callerUser } from "@/lib/calls/device-auth";
import { ok, handleError } from "@/lib/api";
import { deviceCheckIn } from "@/lib/whatsapp/web";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({
  loggedIn: z.boolean(), needsQr: z.boolean().default(false),
  sent: z.array(z.object({ id: z.string().max(80), to: z.string().max(20), name: z.string().max(120).optional(), ok: z.boolean(), error: z.string().max(300).optional(), at: z.string().max(40), text: z.string().max(4000), file: z.object({ kind: z.literal("quotation"), id: z.string().max(60), name: z.string().max(200) }).optional() })).max(20).optional(),
  inbox: z.array(z.object({ chat: z.string().max(200), text: z.string().max(1000), at: z.string().max(40) })).max(50).optional(),
});

/** WhatsApp Web on your laptop checks in: what it sent, new chats → the next messages to send. */
export async function POST(req: Request) {
  try {
    const user = await callerUser(req);
    return ok(await deviceCheckIn(user.id, Body.parse(await req.json())));
  } catch (e) { return handleError(e); }
}
