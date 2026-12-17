/**
 * Instagram Manager: the numbers. Snapshot timing, "went viral" (vs the account's OWN median, age-adjusted),
 * the lead funnel, the bottleneck engine, the best-times heatmap. Pure — every rule is tested.
 * Missing data stays null ("not available"); it is never treated as zero.
 */
export const SNAP_AGES: [string, number][] = [["1h", 1], ["6h", 6], ["24h", 24], ["72h", 72], ["7d", 168], ["30d", 720]];

/** The snapshot due now (the latest age passed, within its window); missed windows are skipped, never faked. */
export function dueSnapshot(postedAt: Date, now: Date, taken: Set<string>): string | null {
  const h = (now.getTime() - postedAt.getTime()) / 3600_000;
  for (let i = SNAP_AGES.length - 1; i >= 0; i--) {
    const [label, age] = SNAP_AGES[i];
    if (h >= age) return !taken.has(label) && h <= age * 1.5 + 0.5 ? label : null;
  }
  return null;
}

export const median = (xs: (number | null | undefined)[]): number | null => {
  const v = xs.filter((x): x is number => typeof x === "number" && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};
const ratio = (a: number | null | undefined, b: number | null | undefined) => (a == null || b == null || b === 0 ? null : a / b);

/** Share of a post's eventual reach it usually has by this age (a saturating curve; a 2-day-old post isn't punished vs a 2-week-old one). */
export const ageFactor = (hours: number) => Math.max(0.08, 1 - Math.exp(-Math.max(hours, 0) / 36));

export interface Scored<T> { post: T; score: number; multiple: number | null; basis: "views" | "likes+comments" }
/**
 * Which of an account's posts did far better than ITS OWN normal? Score = views (or likes + 2×comments when
 * views aren't returned), divided by the age factor; multiple = score / the account's median score. ≥3× = viral.
 * Needs at least 5 posts with numbers, else nothing is flagged.
 */
export function viralScan<T extends { likes: number | null; comments: number | null; views: number | null; timestamp: string }>(posts: T[], now: Date): Scored<T>[] {
  const useViews = posts.filter((p) => p.views != null).length >= Math.max(5, posts.length * 0.8);
  const scored = posts.map((p) => {
    const raw = useViews ? p.views : p.likes == null && p.comments == null ? null : (p.likes ?? 0) + 2 * (p.comments ?? 0);
    const hours = (now.getTime() - Date.parse(p.timestamp)) / 3600_000;
    return { post: p, raw, score: raw == null || !Number.isFinite(hours) ? null : raw / ageFactor(hours) };
  }).filter((x): x is { post: T; raw: number; score: number } => x.score != null);
  if (scored.length < 5) return [];
  const med = median(scored.map((s) => s.score));
  return scored.map((s) => ({ post: s.post, score: s.score, multiple: med ? s.score / med : null, basis: useViews ? "views" as const : "likes+comments" as const }))
    .sort((a, b) => b.score - a.score);
}
export const isViral = (s: { multiple: number | null }) => (s.multiple ?? 0) >= 3;

// ---- funnel ------------------------------------------------------------------------------------------------
export interface FunnelInput { views: number | null; profileVisits: number | null; linkTaps: number | null; dms: number | null; leads: number; callsBooked: number; customers: number }
export interface FunnelStage { key: string; label: string; value: number | null; rate: number | null }
export function funnel(f: FunnelInput): { stages: FunnelStage[]; biggestDrop: string | null } {
  const taps = f.linkTaps == null && f.dms == null ? null : (f.linkTaps ?? 0) + (f.dms ?? 0);
  const vals: [string, string, number | null][] = [["views", "Views", f.views], ["profile", "Profile visits", f.profileVisits], ["taps", "Link taps / DMs", taps], ["leads", "Leads", f.leads], ["calls", "Calls booked", f.callsBooked], ["customers", "Customers", f.customers]];
  const stages = vals.map(([key, label, value], i) => ({ key, label, value, rate: i ? ratio(value, vals[i - 1][2]) : null }));
  let worst: FunnelStage | null = null;
  for (const s of stages.slice(1)) if (s.rate != null && (worst?.rate == null || s.rate < worst.rate)) worst = s;
  return { stages, biggestDrop: worst?.key ?? null };
}

// ---- bottleneck engine (the table from the brief) --------------------------------------------------------
export interface PostNumbers { views: number | null; reach: number | null; shares: number | null; saved: number | null; profile_visits: number | null; ig_reels_avg_watch_time: number | null; skip_rate?: number | null; durationSec: number | null }
export interface Bottleneck { stage: "hook" | "pacing" | "value" | "link" | "bio" | "follow_up"; title: string; evidence: string[]; confidence: "early signal" | "low" | "medium" | "high"; action: string; test: string; measure: string }
const FIXES: Record<Bottleneck["stage"], { title: string; action: string; test: string; measure: string }> = {
  hook: { title: "The hook", action: "Open with a new first line and first frame: say the problem in the first 2 seconds.", test: "Post the next 2 reels with a question or bold-claim opener; compare skip rate / 3-second hold with your median.", measure: "skip rate below your median" },
  pacing: { title: "The middle (pacing)", action: "Cut it shorter and faster: the payoff in the first third, no slow intro.", test: "Next reel under 20 seconds with the payoff by second 6; compare average watch time %.", measure: "average watch time % above your median" },
  value: { title: "Value (shares and saves)", action: "Make it more useful or relatable: one concrete tip a local business owner would send to a friend.", test: "One 'save this' tip reel; compare shares + saves per 1,000 views.", measure: "shares + saves per 1,000 views above your median" },
  link: { title: "The link to your business", action: "Say what you do and for whom, clearly, with one call to action (\"DM WEBSITE\").", test: "Same style reel, ending with an on-screen offer card; compare profile visits per 1,000 views.", measure: "profile visits per 1,000 views above your median" },
  bio: { title: "Bio, offer or link", action: "Rewrite the bio: who you help, the ₹ offer in one line, one link or 'DM WEBSITE'.", test: "Change only the bio for 7 days; compare link taps + DMs per profile visit.", measure: "taps + DMs per profile visit up week on week" },
  follow_up: { title: "Follow-up", action: "Reply to every enquiry within an hour and ask two qualifying questions before quoting.", test: "For 2 weeks, reply within an hour; compare calls booked per lead.", measure: "calls booked per lead up" },
};
/**
 * The ONE thing holding growth back now: the earliest funnel stage that's clearly weak (fix the top first).
 * Benchmarks are rules of thumb until there's enough of your own history; with fewer than 10 posts it's an
 * "early signal". Signals with no data are reported as not available, never guessed. Pure.
 */
export function findBottleneck(posts: PostNumbers[], f: FunnelInput, postedCount: number): { top: Bottleneck | null; checks: { stage: Bottleneck["stage"]; status: "weak" | "ok" | "not available"; value: string }[] } {
  const per1k = (a: number | null, b: number | null) => (a == null || b == null || !b ? null : (a / b) * 1000);
  const skip = median(posts.map((p) => p.skip_rate ?? null));
  const watchPct = median(posts.map((p) => (p.ig_reels_avg_watch_time != null && p.durationSec ? p.ig_reels_avg_watch_time / 1000 / p.durationSec : null)));
  const shareSave = median(posts.map((p) => per1k(p.shares == null && p.saved == null ? null : (p.shares ?? 0) + (p.saved ?? 0), p.views)));
  const profile = median(posts.map((p) => per1k(p.profile_visits, p.views)));
  const taps = f.linkTaps == null && f.dms == null ? null : (f.linkTaps ?? 0) + (f.dms ?? 0);
  const tapRate = ratio(taps, f.profileVisits);
  const callRate = f.leads >= 3 ? ratio(f.callsBooked, f.leads) : null;
  const pct = (x: number | null) => (x == null ? "not available" : `${(x * 100).toFixed(1)}%`);
  const n = (x: number | null, u: string) => (x == null ? "not available" : `${x.toFixed(1)} ${u}`);
  const checks: { stage: Bottleneck["stage"]; status: "weak" | "ok" | "not available"; value: string; why: string }[] = [
    { stage: "hook", status: skip == null ? "not available" : skip > 0.5 ? "weak" : "ok", value: pct(skip), why: `Median skip rate ${pct(skip)} (over 50% means most people leave in the first seconds).` },
    { stage: "pacing", status: watchPct == null ? "not available" : watchPct < 0.3 ? "weak" : "ok", value: pct(watchPct), why: `People watch ${pct(watchPct)} of a reel on average (median); under 30% means the middle loses them.` },
    { stage: "value", status: shareSave == null ? "not available" : shareSave < 10 ? "weak" : "ok", value: n(shareSave, "per 1k views"), why: `${n(shareSave, "shares + saves per 1,000 views")} (median); under 10 means few people find it worth keeping or sending.` },
    { stage: "link", status: profile == null ? "not available" : profile < 5 ? "weak" : "ok", value: n(profile, "per 1k views"), why: `${n(profile, "profile visits per 1,000 views")} (median); under 5 means viewers don't connect the reel to your business.` },
    { stage: "bio", status: tapRate == null ? "not available" : tapRate < 0.03 ? "weak" : "ok", value: pct(tapRate), why: `${pct(tapRate)} of profile visits tap the link or DM; under 3% points at the bio or offer.` },
    { stage: "follow_up", status: callRate == null ? "not available" : callRate < 0.25 ? "weak" : "ok", value: pct(callRate), why: `${pct(callRate)} of leads book a call; under 25% points at the follow-up.` },
  ];
  const weak = checks.find((c) => c.status === "weak");
  const out = checks.map(({ stage, status, value }) => ({ stage, status, value }));
  if (!weak) return { top: null, checks: out };
  const known = checks.filter((c) => c.status !== "not available").length;
  const confidence: Bottleneck["confidence"] = postedCount < 10 ? "early signal" : postedCount < 20 || known < 3 ? "low" : postedCount < 40 ? "medium" : "high";
  const fix = FIXES[weak.stage];
  const evidence = [weak.why, `Based on ${postedCount} post${postedCount === 1 ? "" : "s"}.`, ...checks.filter((c) => c.status === "not available").map((c) => `${FIXES[c.stage].title}: not available yet.`)];
  return { top: { stage: weak.stage, ...fix, evidence, confidence }, checks: out };
}

// ---- best times ------------------------------------------------------------------------------------------
/** Day-of-week × hour heatmap of your posts' 24h views (local time). Cells with no posts are null. Pure. */
export function heatmap(posts: { postedAt: Date; views: number | null }[], tz: string): (number | null)[][] {
  const cells: number[][][] = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => []));
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "short", hour: "2-digit", hour12: false });
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  for (const p of posts) {
    if (p.views == null) continue;
    const parts = f.formatToParts(p.postedAt);
    const d = days.indexOf(parts.find((x) => x.type === "weekday")?.value ?? ""), h = Number(parts.find((x) => x.type === "hour")?.value) % 24;
    if (d >= 0) cells[d][h].push(p.views);
  }
  return cells.map((row) => row.map((v) => median(v)));
}
/** Your best slot once there are ≥15 posts: the hour (any day) with the highest median 24h views. Pure. */
export function bestSlot(posts: { postedAt: Date; views: number | null }[], tz: string): { minutes: number; why: string } | null {
  const withViews = posts.filter((p) => p.views != null);
  if (withViews.length < 15) return null;
  const byHour = new Map<number, number[]>();
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false });
  for (const p of withViews) { const [h] = f.format(p.postedAt).split(":").map(Number); byHour.set(h % 24, [...(byHour.get(h % 24) ?? []), p.views!]); }
  const all = median(withViews.map((p) => p.views));
  let best: [number, number] | null = null;
  for (const [h, v] of byHour) { if (v.length < 2) continue; const m = median(v)!; if (!best || m > best[1]) best = [h, m]; }
  if (!best || !all) return null;
  return { minutes: best[0] * 60 + 40, why: `your posts around ${best[0]}:00 get a median ${Math.round(best[1])} views in 24h vs ${Math.round(all)} overall` };
}

// ---- lead attribution ------------------------------------------------------------------------------------
const STOP = new Set(["the", "and", "from", "reel", "video", "post", "that", "this", "with", "for", "our", "one", "new", "lead"]);
export const words = (t: string) => new Set(t.toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, " ").split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)));
/** "from the café reel" → which post? Only when one post clearly matches; otherwise unknown. Pure. */
export function attribute(hint: string, posts: { id: string; text: string }[]): { postId: string | null; evidence: string } {
  const h = words(hint);
  if (!h.size) return { postId: null, evidence: "source unknown" };
  const scored = posts.map((p) => { const w = words(p.text); return { p, hits: [...h].filter((x) => w.has(x)) }; }).filter((x) => x.hits.length).sort((a, b) => b.hits.length - a.hits.length);
  if (!scored.length || (scored[1] && scored[1].hits.length === scored[0].hits.length)) return { postId: null, evidence: scored.length ? "source unknown (more than one reel matches)" : "source unknown" };
  return { postId: scored[0].p.id, evidence: `you said "${hint.slice(0, 60)}" — matches ${scored[0].hits.join(", ")}` };
}
/** A tracked link for a reel (UTM tags), so website visits can be traced back to it. Pure. */
export function trackedLink(website: string, postId: string): string | null {
  if (!/^https?:\/\//i.test(website)) return null;
  const u = new URL(website);
  u.searchParams.set("utm_source", "instagram"); u.searchParams.set("utm_medium", "reel"); u.searchParams.set("utm_campaign", postId.slice(-8));
  return u.toString();
}

// ---- research budget & honesty checks --------------------------------------------------------------------
/** Hashtag Search allows 30 unique hashtags per rolling 7 days. Which of these can we look up now? Pure. */
export function hashtagBudget(log: { tag: string; at: string }[], now: Date, want: string[], limit = 30): { allowed: string[]; used: number; left: number } {
  const week = log.filter((l) => now.getTime() - Date.parse(l.at) < 7 * 86_400_000);
  const used = new Set(week.map((l) => l.tag.toLowerCase()));
  const allowed: string[] = [];
  for (const t of want.map((x) => x.replace(/^#/, "").toLowerCase()).filter(Boolean)) {
    if (used.has(t) || allowed.includes(t)) { if (!allowed.includes(t)) allowed.push(t); continue; } // re-searching a tag already counted is free
    if (used.size + allowed.filter((a) => !used.has(a)).length >= limit) break;
    allowed.push(t);
  }
  const fresh = allowed.filter((a) => !used.has(a)).length;
  return { allowed, used: used.size, left: Math.max(0, limit - used.size - fresh) };
}
/** Every number JARVIS says must come from real data (the evidence it was given) or your profile. Pure. */
export function numbersGrounded(text: string, sources: string[]): { ok: boolean; unknown: string[] } {
  const norm = (s: string) => s.replace(/(\d),(?=\d)/g, "$1");
  const allowed = new Set(sources.flatMap((s) => norm(s).match(/\d+(?:\.\d+)?/g) ?? []));
  const unknown = (norm(text).match(/\d+(?:\.\d+)?/g) ?? []).filter((n) => !allowed.has(n) && !/^(1|2|3)$/.test(n)); // "3 ideas", "1 reel" are fine
  return { ok: !unknown.length, unknown };
}
/** Same idea again within 30 days? (hooks sharing most of their words) Pure. */
export function isRepeatIdea(hook: string, recent: string[]): boolean {
  const a = words(hook);
  if (a.size < 2) return recent.some((r) => r.trim().toLowerCase() === hook.trim().toLowerCase());
  return recent.some((r) => { const b = words(r); if (b.size < 2) return false; let both = 0; for (const w of a) if (b.has(w)) both++; return both / Math.min(a.size, b.size) >= 0.6; });
}
export const ideaFingerprint = (hook: string) => [...words(hook)].sort().join(" ").slice(0, 200);
/** Hour/minute in a timezone → the Date of that local time today. Pure. */
export function localTimeToday(now: Date, tz: string, hhmm: string): Date {
  const [h, m] = hhmm.split(":").map(Number);
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(now);
  const g = (t: string) => Number(f.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(g("year"), g("month") - 1, g("day"), g("hour") % 24, g("minute"));
  const offset = asUtc - Math.floor(now.getTime() / 60_000) * 60_000;
  return new Date(Date.UTC(g("year"), g("month") - 1, g("day"), h, m) - offset);
}
