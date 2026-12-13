import { getCurrentUser } from "@/lib/auth/session";
import { connectZepto, zeptoCallback } from "@/lib/zepto";
import { rateLimit } from "@/lib/api";

export const dynamic = "force-dynamic";
const origin = new URL(zeptoCallback).origin;
const headers = { "Cache-Control": "no-store", "Referrer-Policy": "same-origin" };

/** Connect Zepto: opens Zepto's own sign-in (phone + OTP), and comes back here with the code. Laptop only (localhost). */
export async function GET(req: Request) {
  try {
    const user = await getCurrentUser();
    if (!user || req.headers.get("host") !== new URL(zeptoCallback).host || !rateLimit("zepto:" + user.id, 20, 60_000).allowed) throw new Error();
    const q = new URL(req.url).searchParams;
    if (q.has("error")) throw new Error();
    const url = await connectZepto(user.id, q.get("code"), q.get("state"));
    return url ? new Response(null, { status: 302, headers: { ...headers, Location: url } })
      : new Response(null, { status: 303, headers: { ...headers, Location: origin + "/dashboard/settings?integration=zepto&connected=1#integrations" } });
  } catch {
    return new Response("Couldn't connect Zepto. Open JARVIS on the laptop (http://localhost:3000), sign in, then Settings → Integrations → Connect Zepto.", { status: 400, headers });
  }
}
