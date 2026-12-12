import "server-only";
import { getDb } from "@/lib/db";
import { env } from "@/lib/env";
import { haversineKm, kindOf, round1, validHere, type GeoState, type Here, type LngLat, type Place } from "./rules";

/**
 * The geo view's data: where you are (from the dashboard's browser, saved for JARVIS), the places
 * found near you (Geoapify when GEOAPIFY_API_KEY is set, else OpenStreetMap), and real road
 * distances (OpenStreetMap routing). Everything is kept in one Integration row ("geo_view") so the
 * page and JARVIS's voice tools see the same thing.
 */
const PROVIDER = "geo_view";
const db = () => getDb();
export class GeoError extends Error {}

const CAR = "https://routing.openstreetmap.de/routed-car";
const FOOT = "https://routing.openstreetmap.de/routed-foot";
const UA = { "User-Agent": "JARVIS-geo/1.0" };
const OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter", "https://overpass.private.coffee/api/interpreter"];

async function getJson<T>(url: string, init: RequestInit = {}, ms = 15_000): Promise<T> {
  const r = await fetch(url, { ...init, headers: { ...UA, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new GeoError(`${new URL(url).hostname} answered ${r.status}`);
  if (!/json/i.test(r.headers.get("content-type") ?? "")) throw new GeoError(`${new URL(url).hostname} is having trouble right now`);
  return (await r.json()) as T;
}

export async function geoState(userId: string): Promise<GeoState | null> {
  const row = await db().integration.findUnique({ where: { userId_provider: { userId, provider: PROVIDER } }, select: { metadata: true } }).catch(() => null);
  return (row?.metadata as GeoState | null) ?? null;
}
async function save(userId: string, s: GeoState): Promise<GeoState> {
  const metadata = JSON.parse(JSON.stringify(s));
  await db().integration.upsert({
    where: { userId_provider: { userId, provider: PROVIDER } },
    create: { userId, provider: PROVIDER, status: "connected", metadata },
    update: { status: "connected", metadata },
  });
  return s;
}

/** The dashboard's browser told us where you are. */
export async function saveHere(userId: string, lat: number, lng: number, accuracy?: number | null): Promise<Here> {
  if (!validHere(lat, lng)) throw new GeoError("That location doesn't look right.");
  const here: Here = { lat: +lat, lng: +lng, accuracy: accuracy ?? null, at: new Date().toISOString() };
  const s = (await geoState(userId)) ?? { query: "", label: "", here: null, places: [], pick: null, at: here.at };
  await save(userId, { ...s, here });
  return here;
}

type GeoapifyFeature = { properties: { place_id?: string; name?: string; formatted?: string; address_line2?: string; lat: number; lon: number; categories?: string[]; contact?: { phone?: string }; website?: string; opening_hours?: string } };
async function fromGeoapify(here: Here, cats: string, radius: number): Promise<Omit<Place, "km">[]> {
  const u = new URL("https://api.geoapify.com/v2/places");
  u.searchParams.set("categories", cats);
  u.searchParams.set("filter", `circle:${here.lng},${here.lat},${radius}`);
  u.searchParams.set("bias", `proximity:${here.lng},${here.lat}`);
  u.searchParams.set("limit", "20");
  u.searchParams.set("apiKey", env.geoapifyApiKey);
  const j = await getJson<{ features?: GeoapifyFeature[] }>(u.toString());
  return (j.features ?? []).filter((f) => f.properties.name).map((f) => ({
    id: f.properties.place_id || `${f.properties.lat},${f.properties.lon}`, name: f.properties.name!, kind: f.properties.categories?.[0] ?? "",
    address: f.properties.address_line2 || f.properties.formatted || null, lat: f.properties.lat, lng: f.properties.lon,
    phone: f.properties.contact?.phone ?? null, website: f.properties.website ?? null, hours: f.properties.opening_hours ?? null,
  }));
}
type OsmEl = { id: number; type: string; lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string> };
async function fromOsm(here: Here, tags: [string, string][], radius: number): Promise<Omit<Place, "km">[]> {
  const parts = tags.map(([k, v]) => `nwr["${k}"="${v}"]["name"](around:${radius},${here.lat},${here.lng});`).join("");
  const q = `[out:json][timeout:20];(${parts});out center 40;`;
  // the main OpenStreetMap server first, then public mirrors (any one being down mustn't break "nearest cafés")
  let j: { elements?: OsmEl[] } | null = null, last: unknown = null;
  for (const host of OVERPASS) {
    try { j = await getJson<{ elements?: OsmEl[] }>(host, { method: "POST", body: new URLSearchParams({ data: q }) }, 12_000); break; } catch (e) { last = e; }
  }
  if (!j) throw last instanceof Error ? last : new GeoError("OpenStreetMap search is unreachable right now.");
  return (j.elements ?? []).map((e) => {
    const lat = e.lat ?? e.center?.lat, lng = e.lon ?? e.center?.lon, t = e.tags ?? {};
    if (lat == null || lng == null || !t.name) return null;
    const address = [t["addr:housenumber"], t["addr:street"], t["addr:suburb"] || t["addr:city"]].filter(Boolean).join(", ") || null;
    return { id: `${e.type}/${e.id}`, name: t.name, kind: t.amenity || t.shop || t.leisure || "", address, lat, lng, phone: t.phone || t["contact:phone"] || null, website: t.website || t["contact:website"] || null, hours: t.opening_hours || null };
  }).filter(Boolean) as Omit<Place, "km">[];
}

type NomRow = { place_id: number; name?: string; display_name?: string; lat: string; lon: string; type?: string; extratags?: Record<string, string> | null };
async function fromNominatim(here: Here, word: string, radius: number): Promise<Omit<Place, "km">[]> {
  const d = radius / 111_000;
  const u = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(word)}&format=jsonv2&limit=30&bounded=1&extratags=1&viewbox=${here.lng - d},${here.lat + d},${here.lng + d},${here.lat - d}`;
  const rows = await getJson<NomRow[]>(u, {}, 15_000);
  return rows.filter((r) => r.name).map((r) => ({
    id: `nom/${r.place_id}`, name: r.name!, kind: r.type ?? word, address: r.display_name?.split(",").slice(1, 4).join(",").trim() || null,
    lat: +r.lat, lng: +r.lon, phone: r.extratags?.phone ?? r.extratags?.["contact:phone"] ?? null, website: r.extratags?.website ?? null, hours: r.extratags?.opening_hours ?? null,
  }));
}

/** Road distance + time from you to each place (one call per mode). Missing → null, never guessed. */
async function roadTimes(here: Here, places: Place[], base: string, profile: string): Promise<({ km: number; min: number } | null)[]> {
  if (!places.length) return [];
  const coords = [[here.lng, here.lat], ...places.map((p) => [p.lng, p.lat])].map((c) => c.join(",")).join(";");
  try {
    const j = await getJson<{ durations?: (number | null)[][]; distances?: (number | null)[][] }>(`${base}/table/v1/${profile}/${coords}?sources=0&annotations=duration,distance`, {}, 12_000);
    return places.map((_, i) => {
      const s = j.durations?.[0]?.[i + 1], m = j.distances?.[0]?.[i + 1];
      return s != null && m != null ? { km: round1(m / 1000), min: Math.round(s / 60) } : null;
    });
  } catch { return places.map(() => null); }
}

/** "Show me the nearest cafés": search around you, closest first, with road distances. */
export async function findNearby(userId: string, query: string): Promise<GeoState> {
  const s = await geoState(userId);
  const here = s?.here;
  if (!here) throw new GeoError("I don't know where you are yet — open the map on the dashboard and allow location.");
  const k = kindOf(query);
  let found: Omit<Place, "km">[] = [];
  let error: string | null = null;
  for (const radius of [2500, 6000]) {
    try {
      // Geoapify (your key) → OpenStreetMap search servers → Nominatim: one being down mustn't break it
      const osm = () => fromOsm(here, k.osm, radius).catch(() => fromNominatim(here, k.word ?? query, radius));
      found = env.geoapifyApiKey ? await fromGeoapify(here, k.geoapify, radius).catch(osm) : await osm();
    } catch (e) { error = (e as Error).message; }
    if (found.length >= 3) break;
  }
  const seen = new Set<string>();
  const places: Place[] = found
    .map((p) => ({ ...p, km: round1(haversineKm(here, p)) }))
    .filter((p) => { const key = p.name.toLowerCase(); if (seen.has(key)) return false; seen.add(key); return true; })
    .sort((a, b) => a.km - b.km).slice(0, 6);
  const [car, foot] = await Promise.all([roadTimes(here, places, CAR, "driving"), roadTimes(here, places, FOOT, "foot")]);
  places.forEach((p, i) => { p.drive = car[i]; p.walk = foot[i]; });
  // closest by road when we know it (that's what the list shows), else straight line
  places.sort((a, b) => (a.drive?.km ?? a.km) - (b.drive?.km ?? b.km));
  return save(userId, { query, label: k.label, here, places, pick: null, route: null, at: new Date().toISOString(), error: places.length ? null : error ?? "Nothing found nearby." });
}

/** "Show me the second one": select it and get the road route for the map. */
export async function focusPlace(userId: string, index: number): Promise<{ state: GeoState; place: Place }> {
  const s = await geoState(userId);
  if (!s?.places.length) throw new GeoError("Ask me to find places first — for example, \"show me the nearest cafés\".");
  const place = s.places[index];
  if (!place) throw new GeoError(`There are only ${s.places.length} on the list.`);
  let route: LngLat[] | null = null;
  if (s.here) {
    try {
      const j = await getJson<{ routes?: { geometry: { coordinates: LngLat[] }; distance: number; duration: number }[] }>(
        `${CAR}/route/v1/driving/${s.here.lng},${s.here.lat};${place.lng},${place.lat}?overview=full&geometries=geojson`, {}, 12_000);
      const r = j.routes?.[0];
      if (r) {
        const step = Math.max(1, Math.ceil(r.geometry.coordinates.length / 300));
        route = r.geometry.coordinates.filter((_, i, a) => i % step === 0 || i === a.length - 1);
        place.drive = { km: round1(r.distance / 1000), min: Math.round(r.duration / 60) };
      }
    } catch { /* keep the straight line */ }
  }
  const places = s.places.map((p, i) => (i === index ? place : p));
  const state = await save(userId, { ...s, places, pick: index, route, at: new Date().toISOString() });
  return { state, place };
}
