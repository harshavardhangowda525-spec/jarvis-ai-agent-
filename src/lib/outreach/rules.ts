/** Outreach rules shared by the server and the tests. Pure. */
export type Channel = "whatsapp" | "instagram";

/** Every first message ends with this, so anyone can opt out in one word. */
export const OPT_OUT = "Not interested? Just reply STOP and I won't message again.";

/** "@sweetcrumbs.blr" / "instagram.com/sweetcrumbs.blr/" / "sweetcrumbs.blr" → "sweetcrumbs.blr" (or null). */
export function igHandle(raw: string): string | null {
  const s = String(raw || "").trim().replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/^@/, "").split(/[/?#]/)[0];
  return /^[A-Za-z0-9._]{1,30}$/.test(s) && !/^(p|reel|reels|explore|stories|accounts)$/i.test(s) ? s : null;
}

/** How many first messages a day per channel (new contacts: keep it low so the account isn't flagged). */
export function outreachCap(channel: Channel, env: Record<string, string | undefined> = process.env): number {
  const v = Number(channel === "whatsapp" ? env.OUTREACH_WHATSAPP_DAILY : env.OUTREACH_INSTAGRAM_DAILY);
  // WhatsApp outreach: no daily count limit unless OUTREACH_WHATSAPP_DAILY is set — one message every 1.5–4 min, each batch approved by you
  return Number.isFinite(v) && v > 0 ? v : channel === "whatsapp" ? Infinity : 15;
}

/** One message every 90–240 s (the gap is fixed per previous message, so it doesn't change between checks). */
export function gapReady(lastAt: Date | null, lastId: string, now = Date.now()): boolean {
  if (!lastAt) return true;
  let h = 0; for (const c of lastId) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const gap = 90_000 + (h % 150_000);
  return now - +lastAt >= gap;
}

/** The AI's JSON answer → id → text (only ids we asked about, text with the opt-out line). */
export function parseDrafts(raw: string, ids: Set<string>): Map<string, string> {
  const out = new Map<string, string>();
  const m = String(raw || "").match(/\[[\s\S]*\]/);
  if (!m) return out;
  let arr: unknown;
  try { arr = JSON.parse(m[0]); } catch { return out; }
  if (!Array.isArray(arr)) return out;
  for (const x of arr as { id?: unknown; text?: unknown }[]) {
    const id = String(x?.id ?? ""), text = String(x?.text ?? "").trim();
    if (!ids.has(id) || text.length < 20) continue;
    out.set(id, text.includes("STOP") ? text : `${text}\n\n${OPT_OUT}`);
  }
  return out;
}

/** When no AI answers: still personal (name, area, what's missing), never invented facts. */
export function templateDraft(l: { businessName: string; area?: string | null; city?: string | null; rating?: number | null; reviews?: number | null; websiteStatus?: string | null }, pitch: string): string {
  const where = l.area || l.city;
  const proof = l.rating && l.reviews ? ` — ${l.rating}★ from ${l.reviews} reviews is impressive` : "";
  const gap = !l.websiteStatus || l.websiteStatus === "none" ? "I noticed you don't have a website yet" : "I had a look at your online presence";
  return `Hi ${l.businessName} team${where ? ` in ${where}` : ""}${proof}! ${gap}, and I help businesses like yours with ${pitch}. Would you be open to a quick look at what that could do for you?\n\n${OPT_OUT}`;
}
