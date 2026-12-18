import "server-only";
import { getDb } from "@/lib/db";
import { loadWindowsUserEnv } from "@/lib/win-user-env";
import { consume, type Grant } from "./manual";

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
export const placesKey = () => { loadWindowsUserEnv(["GOOGLE_PLACES_API_KEY"]); return (process.env.GOOGLE_PLACES_API_KEY ?? "").trim(); };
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

async function search(key: string, text: string, signal: AbortSignal, limit: number) {
  const r = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": FIELDS },
    body: JSON.stringify({ textQuery: text, pageSize: limit, regionCode: "IN" }), signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]) });
  const j = (await r.json().catch(() => ({}))) as { places?: Place[]; nextPageToken?: string; error?: { message?: string } };
  if (!r.ok) throw new Error(`Google Places: ${j.error?.message ?? r.status}`);
  return j;
}

/** Legacy autopilot callers cannot authorize work, even with force=true. */
export async function placesTick(_userId: string, _now = new Date(), _opts?: unknown) {
  return { skipped: "manual request required" };
}

export async function leadsNow(userId: string, grant?: Grant, cancellation?: AbortSignal) {
  const request = consume(grant, userId, "places", 1);
  const signal = cancellation ? AbortSignal.any([request, cancellation]) : request;
  const key = placesKey();
  if (!key) return { error: "GOOGLE_PLACES_API_KEY isn't set on this PC." };
  const db = getDb();
  const f = await db.mapsFinder.findUnique({ where: { userId } });
  const { ingest, remainingToday } = await import("./service");
  const limit = Math.min(20, await remainingToday(userId));
  if (limit <= 0) return { error: "Daily lead limit reached." };
  const city = f?.city || "Bengaluru";
  const { category, area, text } = gridQuery(f?.categories ?? [], f?.areas ?? [], await db.mapsSearch.count({ where: { userId, trigger: "manual:places" } }), city);
  const now = new Date();
  signal.throwIfAborted();
  const res = await search(key, text, signal, limit);
  const s = await db.mapsSearch.create({ data: { userId, category, area, city, limit, status: "running", trigger: "manual:places", startedAt: now } });
  let added = 0;
  try {
    for (const p of res.places ?? []) {
      signal.throwIfAborted();
      if (added >= limit) break;
      if (!isLead(p)) continue;
      const r = await ingest(userId, s, {
        name: p.displayName?.text ?? "", category: p.primaryTypeDisplayName?.text ?? category, address: p.formattedAddress ?? null,
        phone: p.nationalPhoneNumber ?? p.internationalPhoneNumber ?? null, website: p.websiteUri ?? null, rating: p.rating ?? null, reviews: p.userRatingCount ?? null,
        mapsUrl: `https://www.google.com/maps/place/?q=place_id:${p.id}&place_id=${p.id}`,
      }, now, async () => ({ error: "not checked" })).catch(() => null);
      if (r?.added) added++;
    }
    return { added, requests: 1 };
  } finally {
    await db.mapsSearch.updateMany({ where: { id: s.id, status: "running" }, data: { status: signal.aborted ? "stopped" : "done", finishedAt: new Date() } });
  }
}
