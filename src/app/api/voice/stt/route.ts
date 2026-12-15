import { NextRequest } from "next/server";
import { callerUser } from "@/lib/calls/device-auth";
import { getVoiceProvider } from "@/lib/voice/elevenlabs";
import { VoiceNotConfiguredError, VoiceProviderError } from "@/lib/voice/provider";
import { ok, fail, handleError, rateLimit } from "@/lib/api";
import { groqResting, groqSttAvailable, groqTranscribe } from "@/lib/voice/groq-stt";
import { cleanWhisper, ensureLocalStt, localSttAvailable, localSttWhyNot, localTranscribe, warmLocalStt, wavToMono16k } from "@/lib/voice/local-stt";
import { isMe, warmSpeaker } from "@/lib/voice/speaker";
import { sarvamAvailable, sarvamTranscribe } from "@/lib/voice/sarvam";

export const runtime = "nodejs";

// load the on-laptop speech recognition as soon as JARVIS starts serving voice
if (!process.env.VERCEL && process.env.NEXT_PHASE !== "phase-production-build") { warmLocalStt(); warmSpeaker(); void ensureLocalStt(); }
export const maxDuration = 30;

/** Speech-to-text: accepts a recorded audio blob, returns the transcript. */
let lastNote = 0;
/** Once a minute at most: why the laptop's own Whisper didn't hear that (so the window says what to fix). */
function noteNoLocal(useLocal: boolean) {
  if (Date.now() - lastNote < 60_000) return;
  lastNote = Date.now();
  console.warn(useLocal
    ? "[stt] the laptop's own speech recognition failed on that clip and Groq's limit is used up — nothing was heard. See the [stt] lines above for the error."
    : `[stt] the laptop's own speech recognition isn't available — ${localSttWhyNot()} (JARVIS folder: ${process.cwd()}) — and Groq's limit is used up, so the orb can't hear.`);
}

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
    const useLocal = localSttAvailable();
    if (!provider.isConfigured() && !useGroq && !useSarvam && !useLocal) {
      return fail("Speech recognition isn't set up — run npm run local once on this laptop (it installs JARVIS's own, free speech recognition).", 503);
    }

    const form = await req.formData();
    const file = form.get("audio");
    if (!(file instanceof Blob)) return fail("No audio provided.", 400);
    if (file.size === 0) return fail("Empty audio.", 400);
    if (file.size > 25 * 1024 * 1024) return fail("Audio too large.", 413);

    // the orb asks "is this the owner's voice?" alongside the words (only once a voiceprint exists)
    const checkSpeaker = form.get("speaker") === "1" && !process.env.VERCEL;
    // the laptop orb (it sends "speaker"): always English, so "Jarvis" / "hey buddy" come out in English letters.
    // JARVIS_STT_LANG=auto lets Whisper guess again.
    const orbLang = form.get("speaker") === "1" && !/^auto$/i.test(process.env.JARVIS_STT_LANG ?? "") ? "en" : undefined;
    const groq = () => groqTranscribe(file, fetch, orbLang);
    const speakerP = checkSpeaker
      ? file.arrayBuffer().then((b) => { const pcm = wavToMono16k(Buffer.from(b)); return pcm ? isMe(pcm) : null; }).catch((e) => { console.warn("[voice] couldn't check whose voice it was:", (e as Error).message); return null; })
      : Promise.resolve(null);
    let result;
    // the laptop orb, once it knows your voice: someone else talking (TV, family, calls) isn't transcribed at all —
    // that was most of the laptop's speech work. A near-match still is (colds, distance). ORB_AMBIENT_OTHERS=on keeps it.
    if (checkSpeaker && process.env.ORB_AMBIENT_OTHERS !== "on") {
      const sp = await speakerP;
      if (sp && sp.me === false && !sp.near) return ok({ text: "", language: null, me: false, score: sp.score, near: false, skipped: "not your voice" });
    }
    // on this laptop, free and offline: Whisper (the orb's recordings are WAV; the browser's go below)
    // (one retry before any paid / rate-limited service — the laptop's Whisper is free and unlimited)
    if (useLocal && !useSarvam) {
      for (let attempt = 0; attempt < 2 && !result; attempt++) {
        try { result = await localTranscribe(file); }
        catch (e) {
          if ((e as Error).message === "not a WAV") break;
          console.warn(`[stt] local speech recognition failed${attempt ? ", using the backup" : ", retrying"}:`, (e as Error).message);
        }
      }
    }
    // Sarvam only when you chose it (JARVIS_STT=sarvam); the others are the backup
    if (useSarvam) {
      try { result = await sarvamTranscribe(file); }
      catch (e) {
        if (!provider.isConfigured() && !useGroq) throw e;
        console.warn("[stt] Sarvam failed, using the backup:", (e as Error).message);
      }
    }
    if (!result && !provider.isConfigured() && !useGroq) return fail("JARVIS couldn't make out that recording on this laptop.", 502);
    // the orb's clips while Groq is resting after a rate limit: nothing heard (quietly) instead of an error every few seconds
    // Groq resting (its limit is used up): never deaf — the other speech-to-text services that are set up, then nothing
    if (!result && groqResting()) {
      void ensureLocalStt();
      for (const other of [provider.isConfigured() ? () => provider.transcribe(file, file.type || "audio/webm") : null, sarvamAvailable() ? () => sarvamTranscribe(file) : null]) {
        if (!other || result) continue;
        try { result = await other(); } catch (e) { console.warn("[stt] backup speech-to-text failed:", (e as Error).message); }
      }
      if (!result) {
        noteNoLocal(useLocal);
        return ok({ text: "", language: null, resting: true });
      }
    }
    if (!result) try {
      result = useGroq ? await groq() : await provider.transcribe(file, file.type || "audio/webm");
    } catch (e) {
      // the first speech-to-text failed (rate limit, quota, key, network) → the next one that's set up, so the
      // orb is never deaf: Groq ↔ ElevenLabs, then Sarvam as the last resort
      console.warn("[stt] first speech-to-text failed, using the backup:", (e as Error).message);
      const backups: (() => Promise<{ text: string; language?: string | null }>)[] = [];
      if (useGroq && provider.isConfigured()) backups.push(() => provider.transcribe(file, file.type || "audio/webm"));
      if (!useGroq && groqSttAvailable()) backups.push(groq);
      if (useGroq) backups.push(async () => { await new Promise((r) => setTimeout(r, 700)); return groq(); });
      if (sarvamAvailable() && !useSarvam) backups.push(() => sarvamTranscribe(file));
      let last: unknown = e;
      for (const b of backups) { try { result = await b(); if (result) break; } catch (x) { last = x; } }
      if (!result) throw last;
    }
    const speaker = await speakerP;
    // every Whisper (Groq's too) writes "Thank you." / "Bye." for fan noise and silence — drop those
    result = { ...result, text: cleanWhisper(result.text) };
    return ok({ text: result.text, language: result.language ?? null, ...(speaker ? { me: speaker.me, score: speaker.score, near: speaker.near } : {}) });
  } catch (err) {
    if (err instanceof VoiceNotConfiguredError) return fail(err.message, 503);
    // a speech provider rejecting its API key is not you being signed out: 401 here only ever means "sign in to JARVIS"
    if (err instanceof VoiceProviderError) return fail(err.status === 401 ? `${err.message} Check the key in .env.local (an ElevenLabs key needs the Speech to Text permission), then restart JARVIS.` : err.message, err.status === 401 ? 502 : err.status);
    return handleError(err);
  }
}
