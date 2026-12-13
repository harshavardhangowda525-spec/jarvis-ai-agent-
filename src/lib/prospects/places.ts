import "server-only";
import { getDb } from "@/lib/db";
import { loadWindowsUserEnv } from "@/lib/win-user-env";
import { recordActivity } from "@/lib/activity/record";

/**
 * Overnight lead finder on the Google Places API (New) — no screen reading, no CAPTCHAs.
 * 01:00–09:00 India time, a few searches every few minutes ("gyms in Jayanagar, Bengaluru"…) until today's
 * fresh leads are in (LEADS_PER_NIGHT, default 60) or the request budget is used (PLACES_DAILY_REQUESTS, default 30 ≈ 900 a
 * month — inside Google's free 1,000). Only businesses that are open, have a phone and NO website (a Facebook / Instagram
 * page counts as none) — each one once ever (Google place id + phone checked against everything already found).
 */
const API = "https://places.googleapis.com/v1/places:searchText";
const FIELDS = ["places.id", "places.displayName", "places.formattedAddress", "places.nationalPhoneNumber", "places.internationalPhoneNumber", "places.websiteUri",
  "places.rating", "places.userRatingCount", "places.businessStatus", "places.googleMapsUri", "places.primaryTypeDisplayName", "nextPageToken"].join(",");

export const DEFAULT_CATEGORIES = ["gyms", "cafes", "restaurants", "salons", "beauty parlours", "dental clinics", "physiotherapy clinics", "skin clinics",
  "boutiques", "bakeries", "tuition centres", "yoga studios", "pet shops", "interior designers", "real estate agents"];
export const DEFAULT_AREAS = ["Jayanagar", "JP Nagar", "Banashankari", "Basavanagudi", "BTM Layout", "HSR Layout", "Koramangala", "Indiranagar", "Whitefield",
  "Marathahalli", "Bellandur", "Electronic City", "Rajajinagar", "Malleshwaram", "Yelahanka", "Hebbal", "RT Nagar", "Vijayanagar", "Kengeri", "Uttarahalli",
  "Padmanabhanagar", "Kumaraswamy Layout", "Bannerghatta Road", "Sarjapur Road", "HBR Layout", "Kalyan Nagar", "Frazer Town", "Basaveshwaranagar", "Nagarbhavi", "Hennur"];

type Place = { id: string; displayName?: { text?: string }; formattedAddress?: string; nationalPhoneNumber?: string; internationalPhoneNumber?: string; websiteUri?: string;
  rating?: number; userRatingCount?: number; businessStatus?: string; googleMapsUri?: string; primaryTypeDisplayName?: { text?: string } };
type Night = { date: string; requests: number; added: number; idx: number; page?: string; done?: boolean; reported?: boolean };

export const placesKey = () => { loadWindowsUserEnv(["GOOGLE_PLACES_API_KEY"]); return (process.env.GOOGLE_PLACES_API_KEY ?? "").trim(); };
const perNight = () => Math.max(1, Math.min(200, Number(process.env.LEADS_PER_NIGHT) || 60));
const budget = () => Math.max(1, Math.min(200, Number(process.env.PLACES_DAILY_REQUESTS) || 30));
const ist = (now: Date) => { const t = new Date(now.getTime() + 5.5 * 3600_000); return { date: t.toISOString().slice(0, 10), h: t.getUTCHours() }; };

/** The n-th search in the category × area grid (categories change fastest, so one area isn't hammered). Pure (tested). */
export function gridQuery(categories: string[], areas: string[], idx: number, city = "Bengaluru") {
  const c = categories.length ? categories : DEFAULT_CATEGORIES, a = areas.length ? areas : DEFAULT_AREAS;
  const i = ((idx % (c.length * a.length)) + c.length * a.length) % (c.length * a.length);
  return { category: c[i % c.length], area: a[Math.floor(i / c.length)], text: `${c[i % c.length]} in ${a[Math.floor(i / c.length)]}, ${city}` };
}
/** A lead worth pitching: open, has a phone, and no real website (social pages don't count). Pure (tested). */
export function isLead(p: Place): boolean {
  if (p.businessStatus && p.businessStatus !== "OPERATIONAL") return false;
  if (!(p.nationalPhoneNumber || p.internationalPhoneNumber)) return false;
  return !p.websiteUri || /(facebook|instagram|linktr\.ee|wa\.me|whatsapp|justdial|business\.site|g\.page)/i.test(p.websiteUri);
}

async function search(key: string, text: string, pageToken?: string) {
  const r = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": FIELDS },
    body: JSON.stringify({ textQuery: text, pageSize: 20, regionCode: "IN", ...(pageToken ? { pageToken } : {}) }), signal: AbortSignal.timeout(20_000) });
  const j = (await r.json().catch(() => ({}))) as { places?: Place[]; nextPageToken?: string; error?: { message?: string } };
  if (!r.ok) throw new Error(`Google Places: ${j.error?.message ?? r.status}`);
  return j;
}

/** One step of tonight's run (called every few minutes by the laptop's autopilot). Does up to 4 searches per call. */
export async function placesTick(userId: string, now = new Date(), o: { force?: boolean; searches?: number } = {}) {
  const key = placesKey();
  if (!key) return { skipped: "no GOOGLE_PLACES_API_KEY" };
  const { date, h } = ist(now);
  if (!o.force && (h < 1 || h >= 9)) return { skipped: "outside 01:00–09:00" };
  const db = getDb();
  const row = await db.integration.findUnique({ where: { userId_provider: { userId, provider: "places_finder" } }, select: { metadata: true } });
  const prev = (row?.metadata ?? {}) as Partial<Night>;
  const n: Night = prev.date === date ? (prev as Night) : { date, requests: 0, added: 0, idx: Number(prev.idx) || 0 };
  if (n.done && !o.force) return { done: true, added: n.added };
  const f = await db.mapsFinder.findUnique({ where: { userId }, select: { categories: true, areas: true, city: true } });
  const { ingest } = await import("./service");
  let error: string | null = null;
  for (let k = 0; k < (o.searches ?? 4) && (o.force || (n.added < perNight() && n.requests < budget())); k++) {
    const q = gridQuery(f?.categories ?? [], f?.areas ?? [], n.idx, f?.city || "Bengaluru");
    let res: Awaited<ReturnType<typeof search>>;
    try { res = await search(key, q.text, n.page); } catch (e) { error = (e as Error).message; break; }
    n.requests++;
    const s = await db.mapsSearch.create({ data: { userId, category: q.category, area: q.area, city: f?.city || "Bengaluru", limit: 20, status: "running", trigger: "schedule", startedAt: now } });
    for (const p of res.places ?? []) {
      if (n.added >= perNight()) break;
      if (!isLead(p)) { await db.mapsSearch.update({ where: { id: s.id }, data: { visited: { increment: 1 }, ...(p.websiteUri ? { withWebsite: { increment: 1 } } : {}) } }); continue; }
      const r = await ingest(userId, { id: s.id, category: q.category, area: q.area, city: f?.city || "Bengaluru" }, {
        name: p.displayName?.text ?? "", category: p.primaryTypeDisplayName?.text ?? q.category, address: p.formattedAddress ?? null,
        phone: p.nationalPhoneNumber ?? p.internationalPhoneNumber ?? null, website: p.websiteUri ?? null, rating: p.rating ?? null, reviews: p.userRatingCount ?? null,
        mapsUrl: `https://www.google.com/maps/place/?q=place_id:${p.id}&place_id=${p.id}`,
      }, now, async () => ({ error: "not checked" })).catch(() => null);
      if (r?.added) n.added++;
    }
    await db.mapsSearch.update({ where: { id: s.id }, data: { status: "done", finishedAt: new Date() } });
    // next page of the same search (up to 3 pages = 60 places), then the next search in the grid
    if (res.nextPageToken && n.page === undefined) n.page = res.nextPageToken;
    else if (res.nextPageToken && n.page) n.page = res.nextPageToken;
    else { n.page = undefined; n.idx++; }
  }
  if (n.added >= perNight() || n.requests >= budget()) n.done = true;
  if (n.done && !n.reported) {
    n.reported = true;
    await recordActivity(userId, { category: "business", agent: "JARVIS", source: "autopilot", importance: 2, status: "success",
      action: `Found ${n.added} fresh lead${n.added === 1 ? "" : "s"} overnight (Google Places, ${n.requests} searches) — they're in Compass`, result: null }).catch(() => null);
  }
  const metadata = n as never;
  await db.integration.upsert({ where: { userId_provider: { userId, provider: "places_finder" } }, create: { userId, provider: "places_finder", status: "connected", metadata }, update: { metadata } });
  return { added: n.added, requests: n.requests, ...(error ? { error } : {}) };
}

/** "Jarvis, find leads now": one search right away (a test, or a top-up during the day). */
export async function leadsNow(userId: string) {
  if (!placesKey()) return { error: "GOOGLE_PLACES_API_KEY isn't set on this PC." };
  return placesTick(userId, new Date(), { force: true, searches: 1 });
}
