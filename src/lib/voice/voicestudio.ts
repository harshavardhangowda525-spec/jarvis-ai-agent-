import "server-only";

/**
 * VoiceStudio (github.com/debpalash/VoiceStudio, its own app on this laptop) as JARVIS's voice.
 * It's not copied in — it runs beside JARVIS and JARVIS asks its local, OpenAI-style speech API
 * for each line. The voice is one you clone or design in VoiceStudio (VOICESTUDIO_VOICE = its name or id).
 *   VOICESTUDIO_URL=http://localhost:3900   VOICESTUDIO_VOICE=Jarvis   (VOICESTUDIO_MODEL, VOICESTUDIO_API_KEY optional)
 */
export function voiceStudioConfig(env: Record<string, string | undefined> = process.env) {
  const voice = env.VOICESTUDIO_VOICE?.trim();
  if (!voice) return null;
  return {
    // 127.0.0.1, not "localhost": on Windows Node may try IPv6 (::1) first, where VoiceStudio isn't listening
    url: (env.VOICESTUDIO_URL?.trim() || "http://127.0.0.1:3900").replace(/\/+$/, "").replace(/\/\/localhost(?=[:/]|$)/i, "//127.0.0.1"),
    // "tts-1" = whatever engine is active in your VoiceStudio app (VOICESTUDIO_MODEL=omnivoice etc. pins one)
    voice, model: env.VOICESTUDIO_MODEL?.trim() || "tts-1", key: env.VOICESTUDIO_API_KEY?.trim() || "",
  };
}
export const voiceStudioAvailable = () => !!voiceStudioConfig();

/** The request VoiceStudio wants for one line (WAV back). Pure (tested). */
export function voiceStudioRequest(c: NonNullable<ReturnType<typeof voiceStudioConfig>>, text: string) {
  return {
    url: `${c.url}/v1/audio/speech`,
    init: {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(c.key ? { Authorization: `Bearer ${c.key}` } : {}) },
      body: JSON.stringify({ model: c.model, voice: c.voice, input: text, response_format: "wav" }),
    } satisfies RequestInit,
  };
}

export async function voiceStudioTts(text: string): Promise<Buffer> {
  let c = voiceStudioConfig();
  if (!c) throw new Error("VoiceStudio isn't set up (VOICESTUDIO_VOICE).");
  const ask = async (cc: NonNullable<typeof c>) => {
    const r = voiceStudioRequest(cc, text);
    // making a voice on a laptop takes a while (first line also loads the model)
    try { return await fetch(r.url, { ...r.init, signal: AbortSignal.timeout(Number(process.env.VOICESTUDIO_TIMEOUT_MS) || 75_000) }); }
    catch (e) { throw new Error(`VoiceStudio isn't answering at ${cc.url} — is the app open? (${(e as Error).message})`); }
  };
  let res = await ask(c);
  // a pinned engine that isn't installed → the one active in the app
  if (res.status === 400 && c.model !== "tts-1") {
    const j = await res.clone().json().catch(() => null) as { error?: { code?: string } } | null;
    if (j?.error?.code === "model_not_found" || j?.error?.code === "model_not_available") { c = { ...c, model: "tts-1" }; res = await ask(c); }
  }
  if (!res.ok) {
    const j = await res.json().catch(() => null) as { error?: { message?: string } } | null;
    throw new Error(`VoiceStudio said ${res.status}: ${j?.error?.message ?? "error"}`);
  }
  const wav = Buffer.from(await res.arrayBuffer());
  if (!announced) { announced = true; console.info(`[tts] speaking with VoiceStudio's "${c.voice}" voice`); }
  return wav;
}
let announced = false;
