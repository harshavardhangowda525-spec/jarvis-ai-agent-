import { NextRequest } from "next/server";
import { callerUser } from "@/lib/calls/device-auth";
import { getVoiceProvider } from "@/lib/voice/elevenlabs";
import { VoiceNotConfiguredError, VoiceProviderError } from "@/lib/voice/provider";
import { ok, fail, handleError, rateLimit } from "@/lib/api";
import { groqSttAvailable, groqTranscribe } from "@/lib/voice/groq-stt";
import { sarvamAvailable, sarvamTranscribe } from "@/lib/voice/sarvam";

export const runtime = "nodejs";
export const maxDuration = 30;

/** Speech-to-text: accepts a recorded audio blob, returns the transcript. */
export async function POST(req: NextRequest) {
  try {
    const user = await callerUser(req);
    const rl = rateLimit(`stt:${user.id}`, 60, 60_000);
    if (!rl.allowed) return fail("Slow down — too many voice requests.", 429);

    const provider = getVoiceProvider();
    // Groq's Whisper first: free, and the same key JARVIS already answers with. Sarvam costs credits and is
    // kept for phone calls — it hears you here only if you ask for it (JARVIS_STT=sarvam).
    const useGroq = groqSttAvailable();
    const useSarvam = sarvamAvailable() && process.env.JARVIS_STT === "sarvam";
    if (!provider.isConfigured() && !useGroq && !useSarvam) {
      return fail("Speech recognition needs GROQ_API_KEY (free at console.groq.com) in .env.local.", 503);
    }

    const form = await req.formData();
    const file = form.get("audio");
    if (!(file instanceof Blob)) return fail("No audio provided.", 400);
    if (file.size === 0) return fail("Empty audio.", 400);
    if (file.size > 25 * 1024 * 1024) return fail("Audio too large.", 413);

    let result;
    // Sarvam only when you chose it (JARVIS_STT=sarvam); the others are the backup
    if (useSarvam) {
      try { result = await sarvamTranscribe(file); }
      catch (e) {
        if (!provider.isConfigured() && !useGroq) throw e;
        console.warn("[stt] Sarvam failed, using the backup:", (e as Error).message);
      }
    }
    if (!result) try {
      result = useGroq ? await groqTranscribe(file) : await provider.transcribe(file, file.type || "audio/webm");
    } catch (e) {
      // ElevenLabs refused (bad key, no speech-to-text permission, quota…) → Groq's Whisper, if there's a key
      if (!useGroq && e instanceof VoiceProviderError && groqSttAvailable()) result = await groqTranscribe(file);
      else throw e;
    }
    return ok({ text: result.text, language: result.language ?? null });
  } catch (err) {
    if (err instanceof VoiceNotConfiguredError) return fail(err.message, 503);
    // a speech provider rejecting its API key is not you being signed out: 401 here only ever means "sign in to JARVIS"
    if (err instanceof VoiceProviderError) return fail(err.status === 401 ? `${err.message} Check the key in .env.local (an ElevenLabs key needs the Speech to Text permission), then restart JARVIS.` : err.message, err.status === 401 ? 502 : err.status);
    return handleError(err);
  }
}
