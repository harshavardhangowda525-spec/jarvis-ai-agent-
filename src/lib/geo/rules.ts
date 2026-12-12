/**
 * JARVIS's geo view: "show me the nearest cafés" → a globe flies down to you, finds them, shows the
 * one you pick from above (satellite) and how far it is. Pure helpers (tested).
 */

export type LngLat = [number, number];
export type Here = { lat: number; lng: number; accuracy?: number | null; at: string };
export type Place = {
  id: string; name: string; kind: string; address: string | null; lat: number; lng: number;
  km: number; // straight-line, sorted by this
  phone?: string | null; website?: string | null; hours?: string | null;
  drive?: { km: number; min: number } | null; walk?: { km: number; min: number } | null;
};
export type GeoState = {
  query: string; label: string; here: Here | null; places: Place[]; pick: number | null;
  route?: LngLat[] | null; at: string; error?: string | null;
};

/** What the user asked for → a label and the place categories to search (Geoapify names + OSM tags). */
const KINDS: { re: RegExp; label: string; geoapify: string; osm: [string, string][]; word?: string }[] = [
  { re: /caf[eé]|coffee|tea\b|chai/i, label: "cafés", geoapify: "catering.cafe", osm: [["amenity", "cafe"]], word: "cafe" },
  { re: /restaurant|food|eat|dinner|lunch|biryani|dhaba|meal/i, label: "restaurants", geoapify: "catering.restaurant,catering.fast_food", osm: [["amenity", "restaurant"], ["amenity", "fast_food"]], word: "restaurant" },
  { re: /bakery|cake|pastry/i, label: "bakeries", geoapify: "commercial.food_and_drink.bakery", osm: [["shop", "bakery"]], word: "bakery" },
  { re: /\bbar\b|\bpub\b|brewery|beer/i, label: "bars", geoapify: "catering.bar,catering.pub", osm: [["amenity", "bar"], ["amenity", "pub"]], word: "bar" },
  { re: /gym|fitness/i, label: "gyms", geoapify: "sport.fitness", osm: [["leisure", "fitness_centre"]], word: "gym" },
  { re: /pharmac|chemist|medical store/i, label: "pharmacies", geoapify: "healthcare.pharmacy", osm: [["amenity", "pharmacy"]], word: "pharmacy" },
  { re: /hospital|clinic|doctor/i, label: "hospitals & clinics", geoapify: "healthcare.hospital,healthcare.clinic_or_praxis", osm: [["amenity", "hospital"], ["amenity", "clinic"]], word: "hospital" },
  { re: /atm|bank/i, label: "ATMs & banks", geoapify: "service.financial.atm,service.financial.bank", osm: [["amenity", "atm"], ["amenity", "bank"]], word: "atm" },
  { re: /petrol|fuel|gas station/i, label: "petrol pumps", geoapify: "service.vehicle.fuel", osm: [["amenity", "fuel"]], word: "fuel" },
  { re: /supermarket|grocer|kirana|store/i, label: "stores", geoapify: "commercial.supermarket,commercial.convenience", osm: [["shop", "supermarket"], ["shop", "convenience"]], word: "supermarket" },
];
export function kindOf(q: string): { label: string; geoapify: string; osm: [string, string][]; word?: string } {
  const k = KINDS.find((x) => x.re.test(q));
  return k ?? KINDS[0];
}

const R = 6371;
/** Straight-line distance in km. */
export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const toR = (d: number) => (d * Math.PI) / 180;
  const dLat = toR(b.lat - a.lat), dLng = toR(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toR(a.lat)) * Math.cos(toR(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
export const round1 = (n: number) => Math.round(n * 10) / 10;

/** A sane location from the browser. */
export function validHere(lat: unknown, lng: unknown): boolean {
  const a = Number(lat), b = Number(lng);
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a) <= 90 && Math.abs(b) <= 180 && !(a === 0 && b === 0);
}

/** "the second one", "number 3", "the last one", "Third Wave" → index into places (or null). */
export function pickIndex(said: string | number | null | undefined, places: { name: string }[]): number | null {
  if (typeof said === "number") return said >= 1 && said <= places.length ? said - 1 : null;
  const t = String(said ?? "").toLowerCase().trim();
  if (!t || !places.length) return null;
  const ord: Record<string, number> = { first: 1, "1st": 1, second: 2, "2nd": 2, third: 3, "3rd": 3, fourth: 4, "4th": 4, fifth: 5, "5th": 5, sixth: 6, "6th": 6, nearest: 1, closest: 1 };
  const card: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
  if (/\blast\b/.test(t)) return places.length - 1;
  const num = t.match(/\b(\d{1,2})\b/);
  if (num) return +num[1] >= 1 && +num[1] <= places.length ? +num[1] - 1 : null;
  for (const [w, n] of Object.entries(ord)) if (new RegExp(`\\b${w}\\b`).test(t)) return n <= places.length ? n - 1 : null;
  // "number two" / just "two" (not "the ninth one")
  const c = t.match(/^(?:number |no\.? )?(one|two|three|four|five|six)$/) || t.match(/\bnumber (one|two|three|four|five|six)\b/);
  if (c) return card[c[1]] <= places.length ? card[c[1]] - 1 : null;
  const hit = places.findIndex((p) => p.name.toLowerCase().includes(t) || t.includes(p.name.toLowerCase()));
  return hit >= 0 ? hit : null;
}

/** "1.3 km" / "650 m". */
export const fmtKm = (km: number) => (km < 1 ? `${Math.round(km * 1000 / 10) * 10} m` : `${round1(km)} km`);
export const fmtMin = (m: number) => (m < 60 ? `${Math.max(1, Math.round(m))} min` : `${Math.floor(m / 60)} h ${Math.round(m % 60)} min`);

/** What JARVIS says about how far a place is — only real numbers it has. */
export function distanceLine(p: Place): string {
  const parts = [`${p.name} is ${fmtKm(p.drive?.km ?? p.km)} from you${p.drive ? " by road" : " in a straight line"}`];
  const how = [p.drive && `about ${fmtMin(p.drive.min)} by car`, p.walk && `${fmtMin(p.walk.min)} on foot`].filter(Boolean);
  if (how.length) parts.push(how.join(", or "));
  return parts.join(" — ") + ".";
}
