import { NextResponse } from "next/server";
import { createHmac, timingSafeEqual } from "node:crypto";
import { handleIgWebhook, ownerUserId } from "@/lib/autopilot/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Instagram DMs → JARVIS (Meta app → Webhooks → Instagram → messages).
 * GET: Meta's verification handshake with IG_VERIFY_TOKEN.
 * POST: new messages; signed with the Meta app secret when META_APP_SECRET is set.
 */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const token = (process.env.IG_VERIFY_TOKEN ?? "").trim();
  if (token && u.searchParams.get("hub.mode") === "subscribe" && u.searchParams.get("hub.verify_token") === token)
    return new NextResponse(u.searchParams.get("hub.challenge") ?? "", { status: 200 });
  return new NextResponse("Forbidden", { status: 403 });
}

export async function POST(req: Request) {
  const raw = await req.text();
  const appSecret = (process.env.META_APP_SECRET ?? "").trim();
  if (appSecret) {
    const sig = (req.headers.get("x-hub-signature-256") ?? "").replace(/^sha256=/, "");
    const exp = createHmac("sha256", appSecret).update(raw).digest("hex");
    if (sig.length !== exp.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(exp))) return new NextResponse("Bad signature", { status: 401 });
  } else if (!(process.env.IG_VERIFY_TOKEN ?? "").trim()) {
    return new NextResponse("Instagram webhooks aren't set up (IG_VERIFY_TOKEN).", { status: 503 });
  }
  try {
    const userId = await ownerUserId();
    if (!userId) return NextResponse.json({ ok: true, ignored: true });
    const r = await handleIgWebhook(userId, JSON.parse(raw));
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    console.error("[instagram webhook]", (e as Error).message);
    return NextResponse.json({ ok: true }); // never make Meta retry forever
  }
}
