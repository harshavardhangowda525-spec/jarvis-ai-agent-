/** A Google Calendar event's Meet link, if it has one. Pure (tested). */
export function meetLink(e: any): string | null {
  const link = e?.hangoutLink || (e?.conferenceData?.entryPoints ?? []).find((p: any) => p?.entryPointType === "video")?.uri;
  return typeof link === "string" && /^https:\/\/meet\.google\.com\//.test(link) ? link : null;
}

/** Meets starting within 2 minutes (or started under 3 minutes ago). Pure (tested). */
export function meetsStartingSoon(items: any[], now: number): { id: string; title: string; meet: string; minutes: number }[] {
  const out: { id: string; title: string; meet: string; minutes: number }[] = [];
  for (const e of items) {
    const meet = meetLink(e);
    const start = Date.parse(e?.start?.dateTime ?? "");
    if (!meet || Number.isNaN(start) || e?.status === "cancelled") continue;
    const diff = start - now;
    if (diff <= 2 * 60_000 && diff >= -3 * 60_000) out.push({ id: String(e.id), title: String(e.summary || "Meeting"), meet, minutes: Math.max(0, Math.round(diff / 60_000)) });
  }
  return out;
}
