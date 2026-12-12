/** Direct actions (no screen reading): web search, YouTube, files. Pure (tested). */
export const googleUrl = (q: string) => `https://www.google.com/search?q=${encodeURIComponent(q.trim())}`;
export const youtubeSearchUrl = (q: string) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q.trim())}`;
/** The first video id in a YouTube results page. */
export function firstVideoId(html: string): string | null {
  return String(html ?? "").match(/"videoRenderer":\{"videoId":"([\w-]{11})"/)?.[1] ?? String(html ?? "").match(/\/watch\?v=([\w-]{11})/)?.[1] ?? null;
}
/** Best file match for "the invoice for Ravi" → score by words in the name. */
export function scoreFile(name: string, query: string): number {
  const n = name.toLowerCase(), words = query.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1);
  if (!words.length) return 0;
  return words.filter((w) => n.includes(w)).length / words.length;
}
