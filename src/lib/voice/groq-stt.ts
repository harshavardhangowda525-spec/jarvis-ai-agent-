import "server-only";
import { env } from "@/lib/env";
import { VoiceProviderError } from "./provider";

/**
 * Speech-to-text through Groq's Whisper — the fallback when ElevenLabs isn't
 * set up on this PC. Uses the same GROQ_API_KEY JARVIS already answers with.
 */
export function groqSttAvailable(): boolean {
  return !!env.groqApiKey && !/^(your|x+|changeme)/i.test(env.groqApiKey);
}

/** After a 429, Groq rests until this time (no point hammering it). */
export let groqRestUntil = 0;
export const groqResting = (now = Date.now()) => now < groqRestUntil;

export async function groqTranscribe(audio: Blob, fetchImpl: typeof fetch = fetch, language?: string): Promise<{ text: string; language?: string }> {
  const form = new FormData();
  form.append("file", audio, "audio.webm");
  // the orb: English only — auto-detect turned "Hey Jarvis" into Urdu script and other lines into Dutch / Tamil
  if (language && /^[a-z]{2}$/.test(language)) form.append("language", language);
  form.append("model", process.env.GROQ_STT_MODEL || "whisper-large-v3-turbo");
  form.append("response_format", "verbose_json"); // includes the language it heard (English / Hindi / Kannada on calls)
  let res: Response;
  try {
    res = await fetchImpl("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST", headers: { Authorization: `Bearer ${env.groqApiKey}` }, body: form, signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new VoiceProviderError("The transcription service (Groq) is unreachable.", 504);
  }
  if (res.status === 401) throw new VoiceProviderError("Groq rejected GROQ_API_KEY.", 401);
  if (res.status === 429) { groqRestUntil = Date.now() + (Number(res.headers.get("retry-after")) || 60) * 1000; throw new VoiceProviderError("Groq's speech limit is used up for now — try again in a minute.", 429); }
  if (!res.ok) throw new VoiceProviderError(`Transcription failed (Groq ${res.status}).`, 502);
  const j = (await res.json().catch(() => null)) as { text?: string; language?: string } | null;
  return { text: String(j?.text ?? "").trim(), language: j?.language };
}
