import "server-only";
import { z } from "zod";
import type { ToolDefinition } from "./types";
import { ToolError } from "./types";
import { findNearby, focusPlace, geoState, GeoError } from "@/lib/geo/service";
import { distanceLine, fmtKm, pickIndex } from "@/lib/geo/rules";

/** The geo view: a globe that flies to you, the nearest places, a satellite look and the distance. */
const nearbySchema = z.object({ what: z.string().min(1).max(80).describe("What to find, e.g. 'cafés', 'restaurants', 'pharmacy', 'biryani'.") });
export const geoNearbyTool: ToolDefinition<z.infer<typeof nearbySchema>> = {
  name: "geo_nearby",
  description:
    "Show the nearest cafés / restaurants / any kind of place on JARVIS's globe map: 'show me the nearest cafés', 'restaurants near me', 'find a pharmacy close by'. " +
    "Opens the map (globe → flies to the user → pins the places, closest first, with road distance and time). Read the top 2–3 with distance; never invent places, ratings or distances.",
  schema: nearbySchema,
  inputSchema: { type: "object", properties: { what: { type: "string" } }, required: ["what"] },
  agentScope: "jarvis",
  activityLabel: "Finding places near you",
  async execute(i, ctx) {
    const path = `/dashboard/geo?q=${encodeURIComponent(i.what)}`;
    const s = await geoState(ctx.userId);
    if (!s?.here) return { data: { navigate: path, note: "The map is opening and asking for the user's location; it searches as soon as it has it. Tell them that — don't list any places." }, summary: "Opening the map to find you…" };
    try {
      const r = await findNearby(ctx.userId, i.what);
      const list = r.places.map((p, n) => ({ n: n + 1, name: p.name, distance: fmtKm(p.drive?.km ?? p.km), drive_min: p.drive?.min ?? null, walk_min: p.walk?.min ?? null, address: p.address, phone: p.phone ?? null }));
      return { data: { navigate: `/dashboard/geo?t=${Date.now()}`, found: list.length, label: r.label, places: list, error: r.error ?? null }, summary: list.length ? `${list.length} ${r.label} near you.` : `No ${r.label} found nearby.` };
    } catch (e) { if (e instanceof GeoError) throw new ToolError(e.message); throw e; }
  },
};

const focusSchema = z.object({ which: z.string().max(80).describe("Which one: '1', 'the second one', 'the last one' or its name.") });
export const geoFocusTool: ToolDefinition<z.infer<typeof focusSchema>> = {
  name: "geo_focus",
  description:
    "On the open map: zoom into one of the places found (satellite close-up + the road route from the user) and say how far it is: 'show me the first one', 'zoom into Third Wave', 'how far is it from here?', 'how long to walk there?'. " +
    "For 'how far' about the place already shown, pass the same one. Answer with the distance/time it returns — nothing else.",
  schema: focusSchema,
  inputSchema: { type: "object", properties: { which: { type: "string" } }, required: ["which"] },
  agentScope: "jarvis",
  activityLabel: "Zooming in",
  async execute(i, ctx) {
    const s = await geoState(ctx.userId);
    if (!s?.places.length) throw new ToolError("Nothing is on the map yet — ask for places first (e.g. 'show me the nearest cafés').");
    const idx = pickIndex(i.which, s.places) ?? (/\b(it|this|that|there|here)\b/i.test(i.which) && s.pick != null ? s.pick : null);
    if (idx == null) throw new ToolError(`Which one? There are ${s.places.length}: ${s.places.map((p, n) => `${n + 1}. ${p.name}`).join(", ")}.`);
    try {
      const { place } = await focusPlace(ctx.userId, idx);
      return { data: { navigate: `/dashboard/geo?pick=${idx + 1}&t=${Date.now()}`, name: place.name, address: place.address, phone: place.phone ?? null, say: distanceLine(place), road_km: place.drive?.km ?? null, drive_min: place.drive?.min ?? null, walk_min: place.walk?.min ?? null, straight_km: place.km }, summary: distanceLine(place) };
    } catch (e) { if (e instanceof GeoError) throw new ToolError(e.message); throw e; }
  },
};
