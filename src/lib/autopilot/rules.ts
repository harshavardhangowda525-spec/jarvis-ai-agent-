/**
 * Business autopilot rules — pure, client-safe. Decides what JARVIS may answer
 * by itself and what it must hold for the user. Money, contracts and bookings
 * ALWAYS wait for the user; that rule can't be switched off.
 */

export interface AutopilotRules {
  /** Master switch: nothing is sent by itself while this is off (drafts still appear). */
  enabled: boolean;
  /** Reply to routine emails (prices, availability, "got it"). */
  email: boolean;
  /** Reply to Instagram DMs (FAQs, prices, portfolio). */
  instagram: boolean;
  /** Hot leads → DARWIN / RUBIN. */
  leads: boolean;
  /** Book meetings by itself (otherwise drafted for you). */
  meetings: boolean;
}

export const DEFAULT_RULES: AutopilotRules = { enabled: false, email: true, instagram: true, leads: true, meetings: false };

export function normalizeRules(v: unknown): AutopilotRules {
  const o = (v && typeof v === "object" ? v : {}) as Partial<Record<keyof AutopilotRules, unknown>>;
  const b = (k: keyof AutopilotRules) => (typeof o[k] === "boolean" ? (o[k] as boolean) : DEFAULT_RULES[k]);
  return { enabled: b("enabled"), email: b("email"), instagram: b("instagram"), leads: b("leads"), meetings: b("meetings") };
}

export type Topic = "price" | "portfolio" | "availability" | "thanks" | "lead" | "general";
export type Hold = "money" | "contract" | "booking" | null;

const MONEY = /\b(refund|invoice|payment|paid|pay\b|payout|transfer|bank|upi|gst|discount|negotiat|advance|deposit|balance due|chargeback|emi)\b/i;
const CONTRACT = /\b(contract|agreement|terms|nda|legal|lawyer|sign(?:ed|ing)?\b|cancel(?:lation)?|terminate|liabilit|warranty|dispute|complain)/i;
const BOOKING = /\b(call|meet(?:ing)?|schedule|book(?:ing)?|appointment|calendar|zoom|google meet|tomorrow at|at \d{1,2}(?::\d{2})?\s?(?:am|pm)?|\d{1,2}\s?(?:am|pm))\b/i;

/** Why a message must wait for the user (or null when JARVIS may answer it). */
export function holdReason(text: string, rules: AutopilotRules): Hold {
  if (MONEY.test(text)) return "money";
  if (CONTRACT.test(text)) return "contract";
  if (BOOKING.test(text) && !rules.meetings) return "booking";
  return null;
}

export function topicOf(text: string): Topic {
  const t = text.toLowerCase();
  if (/\b(price|pricing|cost|how much|charges?|rate|quote|quotation|budget|₹|rs\.?)\b/.test(t)) return "price";
  if (/\b(portfolio|previous work|examples?|samples?|your work|sites? you (?:built|made))\b/.test(t)) return "portfolio";
  if (/\b(available|availability|start|timeline|how long|when can)\b/.test(t)) return "availability";
  if (/^(?:thanks|thank you|thx|ok|okay|got it|great|cool|👍|🙏)[\s!.🙏👍]*$/i.test(t.trim())) return "thanks";
  if (/\b(interested|website|app|need a|looking for|want a|business)\b/.test(t)) return "lead";
  return "general";
}

/** Senders JARVIS never replies to (newsletters, robots, receipts). */
export function isAutomatedSender(from: string, subject = "", headers: Record<string, string> = {}): boolean {
  const f = from.toLowerCase();
  if (/no-?reply|do-?not-?reply|mailer-daemon|notifications?@|newsletter|bounce|postmaster|alerts?@|updates?@|news@|info@.*(?:google|facebook|instagram|linkedin|amazon)/.test(f)) return true;
  if (headers["list-unsubscribe"] || headers["list-id"] || /bulk|list|junk/i.test(headers["precedence"] ?? "")) return true;
  if (/auto-?reply|out of office|automatic reply|delivery status|receipt|order confirmation|otp|verification code/i.test(subject)) return true;
  return false;
}

export interface Decision { action: "auto" | "draft" | "ignore"; hold: Hold; topic: Topic }

/** What the autopilot does with one incoming message on a channel. */
export function decide(text: string, channel: "email" | "instagram", rules: AutopilotRules): Decision {
  const topic = topicOf(text);
  const hold = holdReason(text, rules);
  if (!text.trim()) return { action: "ignore", hold, topic };
  const channelOn = channel === "email" ? rules.email : rules.instagram;
  if (hold || !rules.enabled || !channelOn) return { action: "draft", hold, topic };
  return { action: "auto", hold, topic };
}

export const HOLD_LABEL: Record<Exclude<Hold, null>, string> = {
  money: "It's about money — always asks you",
  contract: "It's about a contract or terms — always asks you",
  booking: "It books time on your calendar",
};
