/**
 * Is the JARVIS dashboard open and on screen? The dashboard says so every few seconds; the laptop orb asks,
 * and stops listening while it is (the dashboard has its own mic). Kept in memory — it's the JARVIS on this
 * laptop the dashboard and the orb both talk to. Pure apart from the clock (tested).
 */
const seen = new Map<string, number>();
const FRESH_MS = 25_000;
export function dashboardBeat(userId: string, now = Date.now()) { seen.set(userId, now); }
export function dashboardAway(userId: string) { seen.delete(userId); }
export function dashboardOpen(userId: string, now = Date.now()) { const t = seen.get(userId); return !!t && now - t < FRESH_MS; }
