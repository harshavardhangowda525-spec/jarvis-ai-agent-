/** Pure rules for the reply desk (tested). */
export type Draft = {
  id: string; kind: "whatsapp" | "portal"; who: string; where: string; target: string; incoming: string; reply: string; at: string;
  status: "pending" | "sent" | "skipped" | "failed"; auto?: boolean; reported?: boolean;
  jobId?: string; confirmed?: boolean; error?: string;
  /** drafted while you were busy: not asked about until busy mode is off */
  held?: boolean;
  personal?: boolean;
};
export type Desk = {
  drafts: Draft[]; seen: string[]; portalSince: string;
  /** "I'm busy" said by you (until you say you're back), or away from the laptop (reported by the orb) */
  busyManual?: boolean; awaySince?: string | null; presenceAt?: string; busyText?: string;
  /** replies go out without asking (default on); false = ask first, like before */
  autoSend?: boolean;
  /** last busy note per chat (one per chat every 2 hours, never a stream of them) */
  busyNoted?: Record<string, number>;
};

/** One key per incoming message (the same unread message seen twice is handled once). */
export function draftKey(kind: string, who: string, text: string): string {
  const s = `${kind}|${who}|${text}`.toLowerCase().replace(/\s+/g, " ").trim();
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return `${kind}:${h.toString(36)}`;
}

/** A model's text → the reply, or null when it said no reply is needed. */
export function cleanDraft(out: string | null | undefined): string | null {
  let t = String(out ?? "").trim().replace(/^["“']|["”']$/g, "").replace(/^(reply|draft)\s*:\s*/i, "").trim();
  if (!t || /^skip\.?$/i.test(t) || t.length < 2) return null;
  if (t.length > 1200) t = t.slice(0, 1200);
  return t;
}

export type Plan = { kind: "business" | "personal" | "skip"; ack: string | null; reply: string | null };
/** The model's JSON plan for one message; anything unreadable → a reply that waits for the owner. */
export function parsePlan(out: string | null | undefined): Plan {
  const m = String(out ?? "").match(/\{[\s\S]*\}/);
  try {
    const j = JSON.parse(m ? m[0] : "") as { kind?: string; ack?: string; reply?: string };
    const kind = j.kind === "personal" || j.kind === "skip" ? j.kind : "business";
    return { kind, ack: cleanDraft(j.ack), reply: cleanDraft(j.reply) };
  } catch {
    const t = cleanDraft(out);
    return t ? { kind: "business", ack: null, reply: t } : { kind: "skip", ack: null, reply: null };
  }
}

/**
 * Safe to send with nobody checking: a short acknowledgement with no money, numbers, dates, deadlines, discounts
 * or promises in it. Anything else waits for the owner's yes.
 */
export function safeAck(t: string | null): boolean {
  if (!t) return false;
  const s = t.toLowerCase();
  if (t.length > 220) return false;
  if (/[₹$€]|\brs\.?\b|\binr\b|\d{2,}|\d+\s*(k|lakh|lac|%)\b/.test(s)) return false;
  if (/\b(price|cost|charge|fee|rate|quote|quotation|discount|offer|free|payment|pay|invoice|refund)\b/.test(s)) return false;
  if (/\b(today|tonight|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|by (the )?(end|eod)|deadline|deliver(ed|y)?|launch|live by|guarantee|promise|within)\b/.test(s)) return false;
  if (/\b(january|february|march|april|may|june|july|august|september|october|november|december)\b/.test(s)) return false;
  return true;
}

/** What the orb says when you're back: who got an instant reply. */
export function awaySummary(sent: { who: string; reply: string }[], failed: { who: string; error?: string }[] = []): string {
  const fail = failed.length ? ` ${failed.length === 1 ? `The reply to ${failed[0].who} didn't go through` : `${failed.length} replies didn't go through`}${failed[0]?.error ? ` (${failed[0].error})` : ""}.` : "";
  if (!sent.length) return fail.trim();
  const names = [...new Set(sent.map((s) => s.who))];
  const list = names.length <= 3 ? names.join(", ").replace(/, ([^,]*)$/, " and $1") : `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`;
  return `While you were away I replied to ${sent.length} message${sent.length === 1 ? "" : "s"} — ${list}.${fail}`;
}

/** The note that goes to everyone (clients and family) while you're busy — fixed text, so it goes in seconds. */
export function busyText(custom?: string | null, minutes = 10): string {
  return custom?.trim() || `Hi! Harshavardhan Gowda is a bit busy right now — he'll get back to you in about ${minutes} minutes.`;
}

/** Busy now? You said so, or the laptop has seen no keyboard/mouse for 5+ minutes (and reported it recently). */
export function busyNow(d: Pick<Desk, "busyManual" | "awaySince" | "presenceAt">, now = Date.now()): boolean {
  if (d.busyManual) return true;
  const fresh = d.presenceAt && now - Date.parse(d.presenceAt) < 3 * 60_000;
  return !!(fresh && d.awaySince && now - Date.parse(d.awaySince) >= 5 * 60_000);
}

/** Alerts, OTPs, banks, offers, delivery updates — never replied to, busy or not. */
export function isAlert(chat: string, text: string): boolean {
  const s = `${chat} ${text}`.toLowerCase();
  return /\b(otp|one.?time password|verification code|credited|debited|a\/c|acct|transaction|upi|wallet|cashback|offer|sale|discount code|order (is|has been)|out for delivery|delivered|track your|unsubscribe|do not reply|no.?reply)\b/.test(s)
    || /\b(bank|bigbasket|swiggy|zomato|domino|amazon|flipkart|paytm|phonepe|gpay|astrotalk|airtel|jio|vodafone|vi)\b/.test(chat.toLowerCase());
}

/** A WhatsApp message counts as new for 15 minutes; older ones were seen (or answered by you) already. */
export const FRESH_MS = 15 * 60_000;
const head = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().slice(0, 40);
/**
 * A real message from someone else, not: our own reply or busy note read back from the chat list, your own
 * "message yourself" chat, a half-typed draft, or a broken row ("1 unread message" as the chat name). Pure (tested).
 */
export function realIncoming(m: { chat: string; text: string }, ours: { chat: string; text: string }[], busy?: string) {
  const t = head(m.text);
  if (!t || /^\s*(\(you\)|draft:)/i.test(m.text) || /^\d+ unread messages?$/i.test(m.chat.trim())) return false;
  if (head(busyText(busy)) === t || /is a bit busy right now/.test(t)) return false;
  return !ours.some((o) => o.chat === m.chat && head(o.text) === t);
}

/**
 * A full reply that may go out with nobody checking it: anything for family/friends; for clients, no amount that isn't
 * on your own price list, and no discount, deadline, date or promise (those wait for your yes — never invented). Pure (tested).
 */
export function autoOk(t: string | null, personal: boolean, knownAmounts: number[] = []): boolean {
  if (!t || t.length > 700) return false;
  const s = t.toLowerCase();
  const amounts = [...s.matchAll(/(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d+)?)|([\d,]{3,})\s*(?:rs|rupees|\/-)/g)].map((m) => Number((m[1] ?? m[2]).replace(/,/g, "")));
  if (amounts.some((a) => !knownAmounts.includes(a))) return false;
  if (personal) return true;
  if (/\b(discount|% off|\d+\s*%|refund|free of cost|for free|guarantee|promise|deadline|by (the )?(end|eod)|within \d+|live by|deliver(ed)? (by|on|in)|ready (by|on|in))\b/.test(s)) return false;
  if (/\b(today|tonight|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|june|july|august|september|october|november|december)\b/.test(s)) return false;
  if (/\b\d+\s*(days?|weeks?|hours?|months?)\b/.test(s)) return false;
  return true;
}
