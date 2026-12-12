import { requireUser } from "@/lib/auth/session";
import { ok, handleError } from "@/lib/api";
import { getGoogleAccessToken } from "@/lib/integrations/google";
import { WEEKDAY, WEEKEND } from "@/lib/schedule/plan";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ev = { title: string; start: string; end: string; kind: "google" | "schedule"; meet?: string | null; allDay?: boolean };
const IST = "+05:30";

/** This week (Mon–Sun, IST): your Google Calendar events + your daily schedule blocks. */
export async function GET(req: Request) {
  try {
    const user = await requireUser();
    const off = Number(new URL(req.url).searchParams.get("week") ?? 0) || 0;
    const now = new Date(Date.now() + 5.5 * 3600_000); // IST wall clock as UTC fields
    const dow = (now.getUTCDay() + 6) % 7; // Mon=0
    const mon = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - dow + off * 7));
    const days = Array.from({ length: 7 }, (_, i) => new Date(mon.getTime() + i * 86_400_000).toISOString().slice(0, 10));
    const events: Ev[] = [];
    let google: "ok" | "not_connected" | "error" = "ok";
    try {
      const token = await getGoogleAccessToken(user.id);
      const u = new URL("https://www.googleapis.com/calendar/v3/calendars/primary/events");
      u.searchParams.set("singleEvents", "true"); u.searchParams.set("orderBy", "startTime"); u.searchParams.set("maxResults", "250");
      u.searchParams.set("timeMin", new Date(`${days[0]}T00:00:00${IST}`).toISOString());
      u.searchParams.set("timeMax", new Date(`${days[6]}T23:59:59${IST}`).toISOString());
      const r = await fetch(u, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) });
      if (!r.ok) google = "error";
      else for (const e of ((await r.json()).items ?? []) as { summary?: string; start?: { dateTime?: string; date?: string }; end?: { dateTime?: string; date?: string }; hangoutLink?: string }[]) {
        const s = e.start?.dateTime ?? e.start?.date, en = e.end?.dateTime ?? e.end?.date;
        if (s && en) events.push({ title: e.summary ?? "(no title)", start: s, end: en, kind: "google", meet: e.hangoutLink ?? null, allDay: !e.start?.dateTime });
      }
    } catch { google = "not_connected"; }
    days.forEach((d, i) => {
      for (const b of i >= 5 ? WEEKEND : WEEKDAY) {
        if (!b.end) continue;
        events.push({ title: b.title, start: `${d}T${b.at}:00${IST}`, end: `${d}T${b.end}:00${IST}`, kind: "schedule" });
      }
    });
    return ok({ days, events, google });
  } catch (e) { return handleError(e); }
}
