import { getCurrentUser } from "@/lib/auth/session";
import { rateLimit } from "@/lib/api";
import { connectKite, kiteKeys, kiteLoginUrl } from "@/lib/kite";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
const page = (title: string, body: string, status = 200) =>
  new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><body style="margin:0;display:grid;place-items:center;height:100vh;background:#04060d;color:#eaf6ff;font-family:system-ui"><div style="text-align:center;max-width:520px;padding:24px"><h2>${title}</h2><p style="color:#a9c6dd">${body}</p></div>`, { status, headers: { ...headers, "Content-Type": "text/html; charset=utf-8" } });

/**
 * Connect Zerodha (read-only): no request_token → Zerodha's own login page (you type your password / TOTP there);
 * Zerodha sends you back here with a request_token, which becomes today's access token (valid till ~6 AM).
 */
export async function GET(req: Request) {
  const user = await getCurrentUser().catch(() => null);
  if (!user) return page("Sign in to JARVIS first", "Open JARVIS on the laptop (http://localhost:3000), sign in, then say “connect Zerodha”.", 401);
  if (!rateLimit("kite:" + user.id, 20, 60_000).allowed) return page("Slow down", "Too many tries — wait a minute.", 429);
  const k = kiteKeys();
  if (!k) return page("Zerodha keys missing", "Run on the laptop: setx KITE_API_KEY \"your_api_key\" and setx KITE_API_SECRET \"your_api_secret\", then try again.", 400);
  const q = new URL(req.url).searchParams;
  const rt = q.get("request_token");
  if (!rt) return new Response(null, { status: 302, headers: { ...headers, Location: kiteLoginUrl(k.key) } });
  if (q.get("status") && q.get("status") !== "success") return page("Zerodha login cancelled", "Nothing was connected.", 400);
  try {
    const r = await connectKite(user.id, rt);
    return page("Zerodha connected ✓", `Hi ${r.userName || "there"} — JARVIS now has real-time prices, your holdings and trades (read-only, never orders) until 6 AM tomorrow. You can close this window.`);
  } catch (e) {
    return page("Couldn't connect Zerodha", String((e as Error).message).replace(/[<>&]/g, "").slice(0, 200), 400);
  }
}
