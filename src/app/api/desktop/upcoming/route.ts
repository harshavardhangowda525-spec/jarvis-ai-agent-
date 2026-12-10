import { callerUser } from "@/lib/calls/device-auth";
import { ok, handleError } from "@/lib/api";
import { getDb } from "@/lib/db";
import { getGoogleAccessToken } from "@/lib/integrations/google";
import { meetsStartingSoon } from "@/lib/desktop/meets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Google Meet calls on your calendar starting in the next 2 minutes (the laptop orb opens them). */
export async function POST(req: Request) {
  try {
    const user = await callerUser(req);
    const row = await getDb().integration.findUnique({ where: { userId_provider: { userId: user.id, provider: "google" } }, select: { status: true } });
    if (row?.status !== "connected") return ok({ meets: [] });
    const token = await getGoogleAccessToken(user.id).catch(() => null);
    if (!token) return ok({ meets: [] });
    const url = new URL("https://www.googleapis.com/calendar/v3/calendars/primary/events");
    url.searchParams.set("singleEvents", "true");
    url.searchParams.set("orderBy", "startTime");
    url.searchParams.set("timeMin", new Date(Date.now() - 5 * 60_000).toISOString());
    url.searchParams.set("timeMax", new Date(Date.now() + 10 * 60_000).toISOString());
    url.searchParams.set("maxResults", "5");
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(12_000) }).catch(() => null);
    if (!res?.ok) return ok({ meets: [] });
    const j = await res.json();
    return ok({ meets: meetsStartingSoon(j.items ?? [], Date.now()) });
  } catch (e) { return handleError(e); }
}
