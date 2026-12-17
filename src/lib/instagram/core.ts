/**
 * Instagram Manager — the pure rules (client-safe, all tested): the business profile, Reels spec checks,
 * posting-time choice in Asia/Kolkata, the queue's state machine (never posts twice), caption checks and
 * the holds that stop autopilot. Nothing here talks to the network or the database.
 */

// ---- business profile ---------------------------------------------------------------------------------
export interface BusinessProfile {
  company: string; founder: string; address: string; offer: string; price: string; customers: string; goal: string; timezone: string;
  handle: string; website: string; whatsapp: string; bookingLink: string; brandColours: string[]; languages: string[];
  competitors: string[]; hashtags: string[];
}
export const DEFAULT_PROFILE: BusinessProfile = {
  company: "Infinity Web and Apps", founder: "Harshavardhan", address: "boss",
  offer: "a standard business website", price: "₹10,000", customers: "local businesses in Bengaluru, India",
  goal: "qualified leads and booked sales calls", timezone: "Asia/Kolkata",
  handle: "", website: "", whatsapp: "", bookingLink: "", brandColours: [], languages: ["English"], competitors: [], hashtags: [],
};
/** What the first-run setup screen still needs. Pure. */
export const missingSetup = (p: BusinessProfile) =>
  ([["handle", !p.handle], ["website", !p.website], ["WhatsApp number or booking link", !p.whatsapp && !p.bookingLink], ["competitor / inspiration accounts", p.competitors.length < 10], ["hashtags", p.hashtags.length === 0]] as [string, boolean][])
    .filter(([, miss]) => miss).map(([k]) => k);

// ---- Reels specs -------------------------------------------------------------------------------------
/**
 * Meta's Reels limits as configured (INSTAGRAM_REELS_* can override when Meta changes them — check the
 * current Reels specs in the Content Publishing docs). Defaults follow the published spec at build time.
 */
export const REELS_SPEC = {
  containers: ["mov", "mp4"], videoCodecs: ["h264", "hevc"], audioCodecs: ["aac"],
  minSec: 3, maxSec: 15 * 60, maxBytes: 300 * 1024 * 1024, maxWidth: 1920, minFps: 23, maxFps: 60, maxAudioHz: 48_000,
};
export interface Probe { container?: string; videoCodec?: string; audioCodec?: string | null; width?: number; height?: number; fps?: number; durationSec?: number; sizeBytes: number; audioHz?: number | null }
export interface SpecResult { ok: boolean; convert: boolean; problems: string[]; notes: string[] }
/** Can it be posted as-is, posted after a lossless-in-spirit re-encode (format only), or not at all? Pure. */
export function checkSpecs(p: Probe, s = REELS_SPEC): SpecResult {
  const problems: string[] = [], notes: string[] = [];
  let convert = false;
  const dur = p.durationSec ?? 0;
  if (!dur) problems.push("couldn't read the video's length");
  else if (dur < s.minSec) problems.push(`it's ${dur.toFixed(1)} s — Reels need at least ${s.minSec} s`);
  else if (dur > s.maxSec) problems.push(`it's ${Math.round(dur / 60)} min — Reels allow up to ${s.maxSec / 60} min`);
  if (!p.width || !p.height) problems.push("couldn't read the video's size");
  else {
    const r = p.height / p.width;
    if (r < 1.7 || r > 1.8) notes.push(`aspect ratio ${p.width}×${p.height} isn't 9:16 — it will post, but with bars or a crop in the feed`);
    if (Math.max(p.width, p.height) > s.maxWidth * (16 / 9) || p.width > s.maxWidth) { convert = true; notes.push(`scaled down to ${s.maxWidth}px wide`); }
  }
  if (p.container && !s.containers.includes(p.container.toLowerCase())) { convert = true; notes.push(`${p.container} → mp4`); }
  if (p.videoCodec && !s.videoCodecs.includes(p.videoCodec.toLowerCase())) { convert = true; notes.push(`${p.videoCodec} video → H.264`); }
  if (p.audioCodec && !s.audioCodecs.includes(p.audioCodec.toLowerCase())) { convert = true; notes.push(`${p.audioCodec} audio → AAC`); }
  if (p.audioHz && p.audioHz > s.maxAudioHz) { convert = true; notes.push(`audio ${p.audioHz} Hz → 48 kHz`); }
  if (p.fps && (p.fps < s.minFps || p.fps > s.maxFps)) { convert = true; notes.push(`${Math.round(p.fps)} fps → 30 fps`); }
  if (p.sizeBytes > s.maxBytes) { convert = true; notes.push(`${Math.round(p.sizeBytes / 1048576)} MB is over ${s.maxBytes / 1048576} MB — re-encoded smaller`); }
  return { ok: problems.length === 0, convert: problems.length === 0 && convert, problems, notes };
}

// ---- time (Asia/Kolkata) ----------------------------------------------------------------------------------
/** Minutes after local midnight in a timezone. Pure. */
export function localMinutesOf(d: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d);
  const h = Number(parts.find((x) => x.type === "hour")?.value ?? 0), m = Number(parts.find((x) => x.type === "minute")?.value ?? 0);
  return h * 60 + m;
}
/** The instant that is `minutes` after local midnight on the local day of `d` (+dayOffset). Pure. */
export function atLocal(d: Date, minutes: number, tz: string, dayOffset = 0): Date {
  const day = new Date(d.getTime() + dayOffset * 86_400_000);
  const sameDayMidnightUtc = day.getTime() - localMinutesOf(day, tz) * 60_000 - (day.getTime() % 60_000);
  return new Date(sameDayMidnightUtc + minutes * 60_000);
}
export const fmtLocal = (d: Date, tz: string) => d.toLocaleString("en-IN", { timeZone: tz, weekday: "short", hour: "numeric", minute: "2-digit" });

/** Test slots (local minutes) rotated until there's enough of your own data. */
export const TEST_SLOTS = [12 * 60 + 40, 18 * 60 + 40, 20 * 60 + 15, 9 * 60 + 10];
export const CANCEL_WINDOW_MIN = 10;

/**
 * When to post: from your own results once there are ≥15 posts (best local time slot by views),
 * else the next test slot in rotation. Always ≥ CANCEL_WINDOW_MIN away, never two posts within 3 h. Pure.
 */
export function pickPostTime(o: { now: Date; tz: string; postedCount: number; rotation: number; best?: { minutes: number; why: string } | null; taken: Date[] }): { at: Date; note: string; test: boolean } {
  const learned = o.postedCount >= 15 && o.best;
  const slots = learned ? [o.best!.minutes] : [...TEST_SLOTS.slice(o.rotation % TEST_SLOTS.length), ...TEST_SLOTS.slice(0, o.rotation % TEST_SLOTS.length)];
  const earliest = o.now.getTime() + CANCEL_WINDOW_MIN * 60_000;
  const clash = (t: number) => o.taken.some((x) => Math.abs(x.getTime() - t) < 3 * 3600_000);
  for (let day = 0; day < 14; day++) {
    for (const m of slots) {
      const at = atLocal(o.now, m, o.tz, day);
      if (at.getTime() >= earliest && !clash(at.getTime())) {
        return { at, test: !learned, note: learned ? o.best!.why : `test slot (${slots.length} rotating times until there are 15 posts to learn from)` };
      }
    }
  }
  return { at: new Date(earliest + 3600_000), test: !learned, note: "next free time" };
}

/** A post whose time passed while the laptop was off → reschedule (never dump late posts). Pure. */
export const isLate = (scheduledFor: Date, now: Date, graceMin = 30) => now.getTime() - scheduledFor.getTime() > graceMin * 60_000;

// ---- queue state machine ---------------------------------------------------------------------------------
export type PostStatus = "inbox" | "analysing" | "ready" | "held" | "scheduled" | "publishing" | "posted" | "failed" | "cancelled";
export const RETRY_LIMIT = 5;
/** Exponential backoff: 1, 2, 4, 8, 16 min. Pure. */
export const backoffMs = (attempts: number) => Math.min(16, 2 ** Math.max(0, attempts - 1)) * 60_000;

export type ContainerState = "none" | "IN_PROGRESS" | "FINISHED" | "PUBLISHED" | "ERROR" | "EXPIRED" | "unknown";
/**
 * The single next step for a due post, given what Instagram says about its container. The rule that
 * matters: once a container is PUBLISHED (or we hold a media id), never publish again — only record it. Pure.
 */
export function nextStep(p: { mediaId?: string | null; containerId?: string | null; attempts: number }, container: ContainerState):
  "done" | "record_published" | "create_and_upload" | "wait" | "publish" | "recreate" | "give_up" {
  if (p.mediaId) return "done";
  if (container === "PUBLISHED") return "record_published";
  if (p.attempts >= RETRY_LIMIT) return "give_up";
  if (!p.containerId || container === "none") return "create_and_upload";
  if (container === "IN_PROGRESS" || container === "unknown") return "wait";
  if (container === "FINISHED") return "publish";
  return "recreate"; // ERROR / EXPIRED: a fresh container (the old one can never go live)
}

// ---- captions ---------------------------------------------------------------------------------------------
export interface CaptionOption { text: string; hook: string; cta: string; hashtags: string[]; score: number; why: string }
const BANNED_TAGS = new Set(["followforfollow", "f4f", "like4like", "l4l", "followback", "instagood", "tagsforlikes", "likeforlikes", "follow4follow", "spam"]);
/** Hashtags kept: from your list when you have one, never spam/engagement-bait, max 8. Pure. */
export function cleanHashtags(tags: string[], allowed: string[]): string[] {
  const norm = (t: string) => t.replace(/^#/, "").trim().toLowerCase().replace(/[^\p{L}\p{N}_]/gu, "");
  const allow = new Set(allowed.map(norm).filter(Boolean));
  const out: string[] = [];
  for (const t of tags.map(norm)) {
    if (!t || t.length > 40 || BANNED_TAGS.has(t) || out.includes(t)) continue;
    if (allow.size && !allow.has(t)) continue;
    out.push(t);
  }
  return out.slice(0, 8);
}
/** Score a caption on what matters for leads (hook before "more", one CTA, no clichés/emoji walls). Pure. */
export function scoreCaption(text: string, cta: string): { score: number; issues: string[] } {
  const issues: string[] = [];
  const first = text.split("\n")[0] ?? "";
  let score = 100;
  if (first.length > 125) { score -= 25; issues.push("first line is cut off before it lands"); }
  if (first.length < 12) { score -= 15; issues.push("first line too short to hook"); }
  if (!cta || !text.toLowerCase().includes(cta.toLowerCase().slice(0, 12))) { score -= 25; issues.push("no clear call to action"); }
  const emoji = (text.match(/\p{Extended_Pictographic}/gu) ?? []).length;
  if (emoji > 4) { score -= 10 + emoji; issues.push("too many emoji"); }
  if (/\b(game.?changer|unlock|elevate|in today's (digital|fast)|look no further|take your .* to the next level|delve|revolutioni[sz]e|seamless)\b/i.test(text)) { score -= 20; issues.push("generic AI phrasing"); }
  if (text.length > 1600) { score -= 10; issues.push("too long"); }
  return { score: Math.max(0, score), issues };
}

/**
 * Why autopilot must stop and ask instead of posting: a price, discount, guarantee or client/result claim
 * that isn't in the business profile, a failed check, or likely copyrighted music. Pure.
 */
export function holdReasons(o: { caption: string; transcript: string; profile: BusinessProfile; specOk: boolean; musicFlag?: boolean; knownNames?: string[] }): string[] {
  const out: string[] = [];
  const text = `${o.caption}\n${o.transcript}`;
  const priceInProfile = o.profile.price.replace(/[^\d]/g, "");
  for (const m of text.matchAll(/(?:₹|rs\.?\s?|inr\s?)\s?([\d,]+(?:\.\d+)?\s?k?)/gi)) {
    const digits = m[1].toLowerCase().endsWith("k") ? String(Number(m[1].replace(/[^\d.]/g, "")) * 1000) : m[1].replace(/[^\d]/g, "");
    if (digits && digits !== priceInProfile) { out.push(`mentions a price (${m[0].trim()}) that isn't in your business profile`); break; }
  }
  if (/\b(\d{1,2}\s?% off|discount|free website|guarantee[ds]?|money.?back|100% (result|guaranteed))\b/i.test(o.caption)) out.push("promises a discount or guarantee that isn't in your profile");
  if (/\b(?:[Oo]ur client|[Cc]lient of ours|[Ww]e helped|[Ff]or (?:our )?client)\s+[A-Z][\w&']+/.test(o.caption)) out.push("names a client — confirm they agreed to be featured");
  for (const n of o.knownNames ?? []) if (n && new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(o.caption)) { out.push(`names ${n} — confirm they agreed`); break; }
  if (o.musicFlag) out.push("likely has copyrighted music — Instagram may mute or block it");
  if (!o.specOk) out.push("the video failed a format check");
  return out;
}

/** The parse of the AI's caption answer → up to 3 options, scored and cleaned. Pure. */
export function parseCaptionOptions(raw: unknown, profile: BusinessProfile): CaptionOption[] {
  const arr = Array.isArray((raw as { options?: unknown[] })?.options) ? (raw as { options: unknown[] }).options : Array.isArray(raw) ? raw : [];
  return arr.slice(0, 3).map((o) => {
    const x = (o ?? {}) as Record<string, unknown>;
    const text = String(x.caption ?? x.text ?? "").trim().slice(0, 2000);
    const cta = String(x.cta ?? "").trim().slice(0, 120);
    const hashtags = cleanHashtags(Array.isArray(x.hashtags) ? (x.hashtags as unknown[]).map(String) : [], profile.hashtags);
    const s = scoreCaption(text, cta);
    return { text, hook: text.split("\n")[0] ?? "", cta, hashtags, score: s.score, why: s.issues.length ? s.issues.join("; ") : String(x.why ?? "clean hook and one clear call to action").slice(0, 200) };
  }).filter((o) => o.text.length > 0).sort((a, b) => b.score - a.score);
}
/** The final caption text Instagram gets (caption + hashtags on their own line). Pure. */
export const finalCaption = (o: Pick<CaptionOption, "text" | "hashtags">) => `${o.text.trim()}${o.hashtags.length ? `\n\n${o.hashtags.map((t) => `#${t}`).join(" ")}` : ""}`.slice(0, 2200);
