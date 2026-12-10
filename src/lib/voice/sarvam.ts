import "server-only";
import { VoiceProviderError } from "./provider";

/**
 * Sarvam AI — JARVIS's voice (Bulbul text-to-speech) and ears (Saarika
 * speech-to-text), tuned for Indian English, Hindi and Kannada.
 *
 * With SARVAM_API_KEY set it becomes JARVIS's first choice for both; the
 * existing ElevenLabs / Groq / PC voice stay as the backup if Sarvam fails.
 * Optional: SARVAM_TTS_MODEL (API default when empty), SARVAM_SPEAKER (the
 * model's default voice when empty), SARVAM_STT_MODEL, SARVAM_PACE (0.5–2).
 * The key never leaves the server.
 */
const BASE = "https://api.sarvam.ai";

function key(): string {
  return (process.env.SARVAM_API_KEY ?? "").trim();
}

export function sarvamAvailable(): boolean {
  const k = key();
  return !!k && !/^(your|x+|changeme|paste)/i.test(k);
}

/** BCP-47 code Sarvam expects, from JARVIS's language tags. */
export function sarvamLang(lang: "en" | "hi" | "kn" | undefined): string {
  return lang === "hi" ? "hi-IN" : lang === "kn" ? "kn-IN" : "en-IN";
}

/** Speak `text` with Bulbul. Returns WAV bytes. Long text is split under the 2,500-character limit. */
export async function sarvamTts(text: string, lang: "en" | "hi" | "kn" | undefined, fetchImpl: typeof fetch = fetch): Promise<Buffer> {
  const parts = splitForTts(text, 1500);
  const out: Buffer[] = [];
  for (const part of parts) out.push(await ttsOnce(part, lang, fetchImpl));
  return out.length === 1 ? out[0] : joinWavs(out);
}

async function ttsOnce(text: string, lang: "en" | "hi" | "kn" | undefined, fetchImpl: typeof fetch): Promise<Buffer> {
  const body: Record<string, unknown> = { text, target_language_code: sarvamLang(lang) };
  const model = process.env.SARVAM_TTS_MODEL?.trim();
  const speaker = process.env.SARVAM_SPEAKER?.trim();
  // 1.5× by default (quick, still clear); SARVAM_PACE (0.5–2) overrides it
  const pace = Number(process.env.SARVAM_PACE) || 1.5;
  if (model) body.model = model;
  if (speaker) body.speaker = speaker;
  if (pace >= 0.5 && pace <= 2) body.pace = pace;
  let res: Response;
  try {
    res = await fetchImpl(`${BASE}/text-to-speech`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "api-subscription-key": key() },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new VoiceProviderError("Sarvam's voice service is unreachable.", 504);
  }
  if (res.status === 401 || res.status === 403) throw new VoiceProviderError("Sarvam rejected SARVAM_API_KEY.", 401);
  if (res.status === 429) throw new VoiceProviderError("Sarvam's limit is used up for now — try again in a minute.", 429);
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new VoiceProviderError(`Sarvam voice failed (${res.status})${detail ? `: ${detail.slice(0, 160)}` : ""}.`, 502);
  }
  const j = (await res.json().catch(() => null)) as { audios?: string[]; audio?: string } | null;
  const b64 = j?.audios?.[0] ?? j?.audio;
  if (!b64) throw new VoiceProviderError("Sarvam returned no audio.", 502);
  return Buffer.from(b64, "base64");
}

/** Transcribe speech with Saarika. Language is detected automatically. */
export async function sarvamTranscribe(audio: Blob, fetchImpl: typeof fetch = fetch): Promise<{ text: string; language?: string }> {
  const form = new FormData();
  const type = audio.type || "audio/webm";
  const ext = /wav/.test(type) ? "wav" : /mp4|m4a|aac/.test(type) ? "m4a" : /ogg/.test(type) ? "ogg" : "webm";
  form.append("file", audio, `audio.${ext}`);
  form.append("language_code", "unknown");
  const model = process.env.SARVAM_STT_MODEL?.trim();
  if (model) form.append("model", model);
  let res: Response;
  try {
    res = await fetchImpl(`${BASE}/speech-to-text`, {
      method: "POST", headers: { "api-subscription-key": key() }, body: form, signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new VoiceProviderError("Sarvam's speech recognition is unreachable.", 504);
  }
  if (res.status === 401 || res.status === 403) throw new VoiceProviderError("Sarvam rejected SARVAM_API_KEY.", 401);
  if (res.status === 429) throw new VoiceProviderError("Sarvam's limit is used up for now — try again in a minute.", 429);
  if (!res.ok) throw new VoiceProviderError(`Sarvam transcription failed (${res.status}).`, 502);
  const j = (await res.json().catch(() => null)) as { transcript?: string; language_code?: string } | null;
  const code = j?.language_code ?? undefined;
  return { text: String(j?.transcript ?? "").trim(), language: code ? code.split("-")[0] : undefined };
}

/** Split on sentence ends so each request stays under `max` characters. */
export function splitForTts(text: string, max: number): string[] {
  const t = text.trim();
  if (t.length <= max) return [t];
  const sentences = t.match(/[^.!?।]+[.!?।]+["')\]]*\s*|[^.!?।]+$/g) ?? [t];
  const out: string[] = [];
  let cur = "";
  for (const s of sentences) {
    if ((cur + s).length > max && cur) { out.push(cur.trim()); cur = ""; }
    if (s.length > max) { for (let i = 0; i < s.length; i += max) out.push(s.slice(i, i + max).trim()); continue; }
    cur += s;
  }
  if (cur.trim()) out.push(cur.trim());
  return out.filter(Boolean);
}

/** Concatenate PCM WAV files that share one format (Sarvam returns the same format each time). */
export function joinWavs(wavs: Buffer[]): Buffer {
  const dataOf = (w: Buffer) => {
    let off = 12;
    while (off + 8 <= w.length) {
      const id = w.toString("ascii", off, off + 4);
      const size = w.readUInt32LE(off + 4);
      if (id === "data") return { header: w.subarray(0, off), data: w.subarray(off + 8, off + 8 + size) };
      off += 8 + size + (size % 2);
    }
    return { header: w.subarray(0, 44), data: w.subarray(44) };
  };
  const first = dataOf(wavs[0]);
  const datas = wavs.map((w) => dataOf(w).data);
  const total = datas.reduce((n, d) => n + d.length, 0);
  const header = Buffer.from(first.header);
  header.writeUInt32LE(header.length + 8 + total - 8, 4);
  const chunk = Buffer.alloc(8);
  chunk.write("data", 0, "ascii");
  chunk.writeUInt32LE(total, 4);
  return Buffer.concat([header, chunk, ...datas]);
}
