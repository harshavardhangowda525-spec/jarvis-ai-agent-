/**
 * Is this something said TO JARVIS? The dashboard listens all the time, so without this every
 * sound in the room became a command (speech-to-text "Gracias. Gracias." from noise, people
 * talking, a video playing). Used for what the dashboard hears; pure and tested.
 *
 * - noise and filler are dropped (any language Whisper likes to invent from silence)
 * - "Jarvis, …" near the start is always for JARVIS
 * - without "Jarvis", only right after JARVIS spoke / you tapped the mic (a follow-up in the
 *   same conversation) — and small talk ("ok", "thanks") is never a command
 */

// how speech-to-text tends to write "Jarvis" (Indian accent, noisy room, other scripts)
const WAKE_VARIANTS = /\b(jarvis|jarvish|jarvees|jarviss|jarvi|jarviz|jervis|jervice|javis|jaavis|jaarvis|jarwis|jarves|jarbis|jarvies|jar\s?vis|jarvis's)\b|जार्विस|जारविस|जर्विस|जार्वीस|ಜಾರ್ವಿಸ್|ಜಾರ್ವೀಸ್|ஜார்விஸ்|జార్విస్/gi;

/** Whisper's inventions from fan noise / silence / music, in the languages it likes to pick. */
const NOISE_WORD = /^(thank you( (so|very) much)?( for watching)?|thanks( (a lot|for watching))?|you|bye(-bye)?|okay|ok|so|oh|ah|uh|um|hmm+|mm+|yeah|sorry|i'm sorry|the end|music|applause|gracias|muchas gracias|obrigad[oa]|merci( beaucoup)?|danke( sch[oö]n)?|grazie|arigat[oō]( gozaimasu)?|спасибо|спасиб|дякую|ありがとう(ございます)?|谢谢|감사합니다|شكرا|धन्यवाद|oh my god|my god|wow|ha+|haha+|la+|na+|\.+|…)$/i;

/** Nothing real was said (noise words, repeated, in any mix). */
export function isNoise(text: string): boolean {
  const parts = String(text || "").replace(/\[(?:[^\]]*)\]|\((?:[^)]*)\)|♪+/g, " ").toLowerCase()
    .split(/[.!?,;:¡¿"“”—–-]+|\s{2,}/).map((x) => x.trim()).filter(Boolean)
    // "oh oh oh oh my god" → "oh", "my god"
    .flatMap((x) => (/^((oh|ah|uh|ha|la|na|no|yeah)\s+)+/.test(x) ? x.replace(/^((oh|ah|uh|ha|la|na|no|yeah)\s+)+/, "oh ").split(/(?<=^oh) /) : [x]));
  return !parts.length || parts.every((x) => NOISE_WORD.test(x));
}

/** "ok", "cool", "thanks Jarvis" — nothing to do. */
export const isSmallTalk = (t: string) => /^(thank(s| you)( (so|very) much| a lot)?|ok(ay)?|cool|great|nice|got it|alright|all right|fine|good|hmm+|uh+|um+|yeah|yes|no|bye|you)( (jarvis|boss|buddy))?[.!?, ]*$/i.test(String(t || "").trim());

/** "Jarvis …" said near the start → from "Jarvis" on (normalised); null if Jarvis wasn't called. */
export function wakeText(t: string): string | null {
  const s = String(t || "").replace(WAKE_VARIANTS, "Jarvis");
  const i = s.search(/\bJarvis\b/);
  if (i < 0 || s.slice(0, i).trim().split(/\s+/).filter(Boolean).length > 3) return null;
  return s.slice(i).trim();
}

/** How long after JARVIS spoke (or you tapped the mic) you can carry on without saying "Jarvis". */
export const FOLLOW_UP_MS = 15_000;

/**
 * What the dashboard should do with something it heard: the text to send, or null to ignore it.
 * `activeAt` = when JARVIS last spoke / finished speaking or you last turned the mic on.
 */
export function heardForJarvis(text: string, activeAt: number | null, now = Date.now()): string | null {
  const t = String(text || "").replace(/\s+/g, " ").trim();
  if (!t || isNoise(t) || isSmallTalk(t)) return null;
  const called = wakeText(t);
  if (called) return /^Jarvis[\s,.!?:-]*$/i.test(called) ? called : isSmallTalk(called.replace(/^Jarvis[\s,.!?:-]*/i, "")) ? null : called;
  const inConversation = activeAt != null && now - activeAt <= FOLLOW_UP_MS;
  if (!inConversation || isSmallTalk(t)) return null;
  return t;
}
