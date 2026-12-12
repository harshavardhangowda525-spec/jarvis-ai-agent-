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
  if (i < 0) return null;
  const before = s.slice(0, i).trim().split(/\s+/).filter(Boolean).length;
  if (before > 12) return null;
  if (before <= 3) return s.slice(i).trim();
  // "play my song, Jarvis" → keep the whole command
  const rest = (s.slice(0, i) + s.slice(i + 6)).replace(/\s+/g, " ").replace(/^[\s,.!?:-]+|[\s,.!?:-]+$/g, "");
  return rest ? `Jarvis, ${rest}` : "Jarvis";
}

/** How long after JARVIS finished speaking you can answer without saying "Jarvis". */
export const FOLLOW_UP_MS = 15_000;
/** Follow-ups only count inside a conversation YOU started by saying "Jarvis" (or tapping the mic) this recently. */
export const SESSION_MS = 90_000;
/** A follow-up without "Jarvis" longer than this is someone talking in the room, not an answer. */
const MAX_FOLLOW_UP_WORDS = 30;

// common words of the languages a TV/video in the room tends to be in (Whisper writes them out as text)
const FOREIGN_WORD = /^(el|la|los|las|un|una|que|de|del|y|en|es|no|para|por|con|pero|muy|ahora|vamos|tener|estábamos|hacer|caer|crédito|su|ver|como|qué|está|estoy|ainda|não|nao|você|voce|uma|um|os|as|do|da|dos|das|em|com|mas|isso|isto|então|aqui|adiós|adios|hola|bueno|vale|tchau|olá|aí|oi|tudo|bem|beleza|cara|né|oui|non|je|tu|il|elle|nous|vous|les|des|est|et|mais|pas|ça|c'est|der|die|das|und|ist|nicht|ich|du|ja|nein)$/i;

/** Spanish / Portuguese / French / German speech (from a video, TV, people nearby) — not you talking to JARVIS. */
export function looksForeign(text: string): boolean {
  const t = String(text || "").toLowerCase();
  if (/[ñ¿¡ãõç]/.test(t)) return true;
  const words = t.replace(/[^\p{L}' ]+/gu, " ").split(/\s+/).filter(Boolean);
  if (!words.length) return false;
  const hits = words.filter((w) => FOREIGN_WORD.test(w)).length;
  // English shares a few ("no", "a"), so it takes a real share of them
  return hits >= 2 ? hits / words.length >= 0.25 : words.length <= 2 && hits === 1 && !/^no$/.test(words[0]);
}

// one or two words only count when they're a real command ("mute", "stop", "next song"); otherwise they're
// almost always speech-to-text guessing at music, a video or the room ("Banili.", "Oh, mute." from a song)
const SHORT_OK = /^(jarvis\b.*|(open|show|close|call|play|stop|pause|resume|mute|unmute|next|skip|louder|quieter|volume|turn|go|pull|search|find|order|remind|cancel|wake|shut|sleep|start|send|read|check|what|what's|how|who|where|when|zoom|navigate|book|text|message|email)\b.*)$/i;

/** Speech-to-text stuttering on music / a video: the same few words over and over ("It's on the... It's on the..."). Pure (tested). */
export function isMumble(text: string): boolean {
  const words = String(text || "").toLowerCase().replace(/[^\p{L}\p{N}' ]+/gu, " ").split(/\s+/).filter(Boolean);
  if (words.length < 4) return false;
  const uniq = new Set(words).size;
  return uniq / words.length <= 0.5;
}

export type HeardOptions = {
  /** music is playing on this computer: only "Jarvis, …" counts (otherwise the lyrics become commands) */
  musicPlaying?: boolean;
  /** true = only "Jarvis, …" (and short follow-ups right after it spoke) count — NEXT_PUBLIC_JARVIS_WAKE_WORD=on */
  requireWake?: boolean;
  /** when you last said "Jarvis…" or tapped the mic on — follow-ups only inside that conversation */
  calledAt?: number | null;
};

/**
 * What the dashboard should do with something it heard: the text to send, or null to ignore it.
 * `activeAt` = when JARVIS last finished speaking (or you turned the mic on).
 * A follow-up without "Jarvis" has to be: right after JARVIS spoke, inside a conversation you started,
 * short, and in a language you talk to JARVIS in. Accepting one never extends the conversation —
 * otherwise JARVIS answering background speech kept the door open forever.
 */
export function heardForJarvis(text: string, activeAt: number | null, now = Date.now(), opts: HeardOptions = {}): string | null {
  const t = String(text || "").replace(/\s+/g, " ").trim();
  if (!t || isNoise(t) || isSmallTalk(t)) return null;
  const called = wakeText(t);
  if (called) {
    const rest = called.replace(/^Jarvis[\s,.!?:-]*/i, "");
    if (!rest) return called;
    if (isSmallTalk(rest) || isNoise(rest) || looksForeign(rest)) return null;
    return called;
  }
  // no "Jarvis" needed (any length) — only noise, filler and other languages from a TV/video are dropped.
  // opts.requireWake brings the old rule back (follow-ups only right after JARVIS spoke).
  if (looksForeign(t) || isMumble(t)) return null;
  if (t.replace(/[^\p{L}\p{N}' ]+/gu, " ").trim().split(/\s+/).length <= 2 && !SHORT_OK.test(t.replace(/[.!?,]+/g, "").trim())) return null;
  if (opts.musicPlaying) return null;
  if (!opts.requireWake) return t;
  if (activeAt == null || now - activeAt > FOLLOW_UP_MS) return null;
  const calledAt = opts.calledAt === undefined ? activeAt : opts.calledAt;
  if (calledAt == null || now - calledAt > SESSION_MS) return null;
  if (t.split(" ").length > MAX_FOLLOW_UP_WORDS) return null;
  return t;
}
