/** Founder videos → Instagram Reels at 5 PM. Pure rules (tested). */

export const VIDEO_EXT = /\.(mp4|mov|m4v)$/i;
/** Which files to post: a video whose name has "founder video" (CONTENT_MATCH changes it). */
export function isContentFile(name: string, match = "founder video"): boolean {
  const words = match.toLowerCase().split(/[\s_-]+/).filter(Boolean);
  const n = name.toLowerCase().replace(/[_-]+/g, " ");
  return VIDEO_EXT.test(name) && words.every((w) => n.includes(w));
}

/** IST "YYYY-MM-DD" and minutes since midnight for a moment. */
export function istNow(now: Date) {
  const d = new Date(now.getTime() + 5.5 * 3600_000);
  return { date: d.toISOString().slice(0, 10), minute: d.getUTCHours() * 60 + d.getUTCMinutes() };
}

/**
 * When to post the next video: today at the post time (if there's still 20 minutes to get it ready and
 * nothing is booked today), else the next free day. One video a day.
 */
export function nextSlot(now: Date, time = "17:00", booked: string[] = []): string {
  const [h, m] = time.split(":").map(Number);
  const at = (h % 24) * 60 + (m || 0);
  const { date, minute } = istNow(now);
  let day = new Date(`${date}T00:00:00Z`);
  if (minute > at - 20) day = new Date(day.getTime() + 86_400_000);
  const taken = new Set(booked.map((b) => istNow(new Date(b)).date));
  while (taken.has(day.toISOString().slice(0, 10))) day = new Date(day.getTime() + 86_400_000);
  return new Date(`${day.toISOString().slice(0, 10)}T${String(h % 24).padStart(2, "0")}:${String(m || 0).padStart(2, "0")}:00+05:30`).toISOString();
}

/** A readable title from the file name ("2026-12-12 founder video - why I quit.mp4" → "why I quit"). */
export function titleOf(name: string): string {
  return name.replace(VIDEO_EXT, "").replace(/founder[\s_-]*video/ig, "").replace(/\d{4}-\d{2}-\d{2}/g, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
}

export const CAPTION_SYSTEM = `You write the Instagram Reel caption for a young Indian founder (Infinity Web & Apps — websites, apps and AI for small businesses).
From the video's transcript (and its title), write ONE caption: a strong first-line hook, 2–4 short lines in the founder's own voice about what the video says, a clear call to action (follow / comment / DM), then 6–10 relevant hashtags on the last line.
Rules: only what the transcript says — never invent numbers, clients, results or claims; no emojis spam (max 3); under 1,800 characters; return ONLY the caption text.`;
