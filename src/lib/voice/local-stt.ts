import "server-only";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { VOICE_DIR } from "./local-tts";
import { isNoise } from "./addressed";

/**
 * Speech-to-text on this laptop, free and offline: Whisper (the same local AI engine JARVIS's own voice
 * runs on, installed in tools/voice by npm run local). The first use downloads the model (~80 MB).
 *   JARVIS_STT_MODEL = onnx-community/whisper-base (default) · onnx-community/whisper-small (better, slower)
 *   JARVIS_STT_LANG  = english (default) · hindi · kannada …
 */
const TRANSFORMERS = ["@huggingface", "transformers"].join("/");
const MODEL = () => process.env.JARVIS_STT_MODEL?.trim() || "onnx-community/whisper-base";

export function localSttAvailable(): boolean {
  if (process.env.JARVIS_STT === "off-local") return false;
  try { createRequire(path.join(VOICE_DIR, "package.json")).resolve(TRANSFORMERS); return true; } catch { return false; }
}

/** 16-bit PCM WAV → mono Float32 at 16 kHz (what Whisper wants). null if it isn't such a WAV. Pure (tested). */
export function wavToMono16k(buf: Buffer): Float32Array | null {
  if (buf.length < 44 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") return null;
  let off = 12, rate = 0, ch = 0, bits = 0, data: Buffer | null = null;
  while (off + 8 <= buf.length) {
    const id = buf.toString("ascii", off, off + 4), size = buf.readUInt32LE(off + 4), body = off + 8;
    if (id === "fmt ") { if (buf.readUInt16LE(body) !== 1) return null; ch = buf.readUInt16LE(body + 2); rate = buf.readUInt32LE(body + 4); bits = buf.readUInt16LE(body + 14); }
    if (id === "data") { data = buf.subarray(body, Math.min(buf.length, body + size)); break; }
    off = body + size + (size & 1);
  }
  if (!data || bits !== 16 || !ch || !rate) return null;
  const frames = Math.floor(data.length / (2 * ch));
  const mono = new Float32Array(frames);
  for (let i = 0; i < frames; i++) { let s = 0; for (let c = 0; c < ch; c++) s += data.readInt16LE((i * ch + c) * 2); mono[i] = s / ch / 32768; }
  if (rate === 16000) return mono;
  const n = Math.floor(frames * 16000 / rate), out = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = i * rate / 16000, j = Math.floor(x), f = x - j; out[i] = (mono[j] ?? 0) * (1 - f) + (mono[j + 1] ?? mono[j] ?? 0) * f; }
  return out;
}

/** Whisper "hears" these in background noise — drop them. Pure (tested). */
// what Whisper "hears" in silence / fan noise / keyboard clicks (it was trained on YouTube captions)
const FILLER = /^(thank you( (so|very) much)?( for watching)?|thanks( (a lot|for watching))?|you|bye(-bye)?|okay|ok|so|oh|ah|uh|um|hmm|mm|yeah|i'm sorry|sorry|please subscribe( to my channel)?|subtitles by.*|amara\.org.*|see you (next time|later)|the end|music|applause|\.+|…)$/i;
export function cleanWhisper(t: string): string {
  const s = String(t || "").replace(/\[(?:[^\]]*)\]|\((?:[^)]*)\)|♪+|\*[^*]*\*/g, " ").replace(/\s+/g, " ").trim();
  // "Thank you. Thank you." / "Bye. Thanks for watching!" → nothing was really said
  const parts = s.split(/[.!?,;]+/).map((x) => x.trim()).filter(Boolean);
  if (!parts.length || parts.every((x) => FILLER.test(x)) || isNoise(s)) return "";
  if (/^(thank you for watching|please subscribe|subtitles by)/i.test(s)) return "";
  return s;
}

type Asr = (a: Float32Array, o: Record<string, unknown>) => Promise<{ text: string } | { text: string }[]>;
let asr: Promise<Asr> | null = null;
async function model(): Promise<Asr> {
  asr ??= (async () => {
    const req = createRequire(path.join(VOICE_DIR, "package.json"));
    const tf = (await import(/* webpackIgnore: true */ pathToFileURL(req.resolve(TRANSFORMERS)).href)) as { env: { cacheDir: string }; pipeline: (t: string, m: string, o: Record<string, unknown>) => Promise<Asr> };
    tf.env.cacheDir = path.join(VOICE_DIR, "hf-cache");
    try { return await tf.pipeline("automatic-speech-recognition", MODEL(), { dtype: "q8", device: "cpu" }); }
    catch { return tf.pipeline("automatic-speech-recognition", MODEL(), { dtype: "fp32", device: "cpu" }); }
  })();
  try { return await asr; } catch (e) { asr = null; throw e; }
}

// one at a time: the laptop's processor does the work
let queue: Promise<unknown> = Promise.resolve();
/** A WAV → its words. Throws if the audio isn't 16-bit WAV (the browser's recordings go to the other providers). */
export async function localTranscribe(audio: Blob): Promise<{ text: string; language?: string }> {
  const pcm = wavToMono16k(Buffer.from(await audio.arrayBuffer()));
  if (!pcm) throw new Error("not a WAV");
  const lang = process.env.JARVIS_STT_LANG?.trim() || "english";
  const run = queue.then(async () => {
    const out = await (await model())(pcm, { language: lang, task: "transcribe", chunk_length_s: 30 });
    return cleanWhisper(Array.isArray(out) ? out.map((o) => o.text).join(" ") : out.text);
  });
  queue = run.catch(() => {});
  return { text: await run, language: lang };
}

/** Start loading (and on first run downloading) the model now, so the first "Jarvis" isn't slow. */
export function warmLocalStt() {
  if (!localSttAvailable()) return;
  void model().then(() => console.info(`[stt] speech recognition on this laptop is ready (${MODEL()})`)).catch((e) => console.warn("[stt] couldn't load speech recognition on this laptop:", (e as Error).message));
}
