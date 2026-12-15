import "server-only";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { VOICE_DIR } from "./local-tts";
import { isNoise } from "./addressed";

/**
 * Speech-to-text on this laptop, free and offline: Whisper (the same local AI engine JARVIS's own voice
 * runs on, installed in tools/voice by npm run local). The first use downloads the model (~80 MB).
 * Free and unlimited, all day — nothing leaves the laptop.
 *   JARVIS_STT_MODEL = Xenova/whisper-base.en (default: English-only — more accurate for English and it
 *                      can never drift into another language) · Xenova/whisper-small.en (better, slower)
 *                      · onnx-community/whisper-base (multilingual, with JARVIS_STT_LANG)
 *   JARVIS_STT_LANG  = english (default) · hindi · kannada … (multilingual models only)
 */
const TRANSFORMERS = ["@huggingface", "transformers"].join("/");
const FALLBACK_MODEL = "onnx-community/whisper-base";
const MODEL = () => process.env.JARVIS_STT_MODEL?.trim() || "Xenova/whisper-base.en";
/** English-only Whisper models take no language / task options (they throw if given). Pure (tested). */
export const englishOnly = (m: string) => /\.en$/i.test(m);
let loaded = "";
/** Half the processor for speech recognition (JARVIS_AI_THREADS overrides), so the rest of the laptop — and the dashboard — stays quick. */
export function aiThreads(env: Record<string, string | undefined> = process.env, cores = os.cpus().length || 4): number {
  const n = Number(env.JARVIS_AI_THREADS);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : Math.max(2, Math.floor(cores / 2));
}

/**
 * Where transformers.js is: tools/voice itself, or inside the American voice's package (kokoro-js ships its own copy).
 * Checked as files on disk first (plain fs — works the same inside the JARVIS server as in a terminal), then Node's resolver.
 */
let whyNot = "";
export function transformersPath(dir = VOICE_DIR, exists: (p: string) => boolean = fs.existsSync): string | null {
  const roots = [path.join(dir, "node_modules"), path.join(dir, "node_modules", "kokoro-js", "node_modules")];
  for (const r of roots) {
    const base = path.join(r, "@huggingface", "transformers", "dist");
    for (const f of ["transformers.node.mjs", "transformers.node.cjs"]) if (exists(path.join(base, f))) return path.join(base, f);
  }
  const pkg = path.join(dir, "package.json");
  try { return createRequire(pkg).resolve(TRANSFORMERS); } catch (e) { whyNot = (e as Error).message.split("\n")[0]; }
  try { return createRequire(createRequire(pkg).resolve("kokoro-js")).resolve(TRANSFORMERS); } catch { /* no */ }
  whyNot = `no @huggingface/transformers in ${path.join(dir, "node_modules")}${whyNot ? ` (${whyNot})` : ""}`;
  return null;
}
/** Why the laptop's Whisper can't be used (for the log). */
export const localSttWhyNot = () => (process.env.JARVIS_STT === "off-local" ? "JARVIS_STT=off-local" : whyNot || `not found in ${VOICE_DIR}`);
export function localSttAvailable(): boolean {
  if (process.env.JARVIS_STT === "off-local") return false;
  return !!transformersPath();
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
    const tf = (await import(/* webpackIgnore: true */ pathToFileURL(transformersPath() ?? req.resolve(TRANSFORMERS)).href)) as { env: { cacheDir: string }; pipeline: (t: string, m: string, o: Record<string, unknown>) => Promise<Asr> };
    tf.env.cacheDir = path.join(VOICE_DIR, "hf-cache");
    // the chosen model (quantised, then full precision); if it can't be fetched, the multilingual one that worked before
    for (const [m, dtype] of [[MODEL(), "q8"], [MODEL(), "fp32"], [FALLBACK_MODEL, "q8"]] as const) {
      try { const p = await tf.pipeline("automatic-speech-recognition", m, { dtype, device: "cpu", session_options: { intraOpNumThreads: aiThreads(), interOpNumThreads: 1 } }); loaded = m; return p; }
      catch (e) { console.warn(`[stt] couldn't load ${m} (${dtype}):`, (e as Error).message); }
    }
    throw new Error("JARVIS's own speech recognition couldn't load.");
  })();
  try { return await asr; } catch (e) { asr = null; throw e; }
}

// one at a time: the laptop's processor does the work. At most ONE clip waits behind the running one —
// an older waiting clip is dropped (it's stale by now), so a command never sits behind a backlog of chatter.
let queue: Promise<unknown> = Promise.resolve();
let waiting = 0, gen = 0;
/** A WAV → its words. Throws if the audio isn't 16-bit WAV (the browser's recordings go to the other providers). */
export async function localTranscribe(audio: Blob): Promise<{ text: string; language?: string }> {
  const pcm = wavToMono16k(Buffer.from(await audio.arrayBuffer()));
  if (!pcm) throw new Error("not a WAV");
  const lang = process.env.JARVIS_STT_LANG?.trim() || "english";
  const mine = ++gen;
  waiting++;
  const run = queue.then(async () => {
    waiting--;
    if (mine !== gen && waiting > 0) return ""; // a newer clip is already waiting: skip this stale one
    const asr = await model();
    const out = await asr(pcm, englishOnly(loaded) ? { chunk_length_s: 30 } : { language: lang, task: "transcribe", chunk_length_s: 30 });
    return cleanWhisper(Array.isArray(out) ? out.map((o) => o.text).join(" ") : out.text);
  });
  queue = run.catch(() => {});
  return { text: await run, language: englishOnly(loaded) ? "english" : lang };
}

/** Start loading (and on first run downloading) the model now, so the first "Jarvis" isn't slow. */
export function warmLocalStt() {
  if (process.env.JARVIS_STT === "off-local") { console.warn("[stt] the laptop's own speech recognition is OFF (JARVIS_STT=off-local) — every clip goes to Groq, which has a daily limit"); return; }
  if (!localSttAvailable()) { console.warn(`[stt] the laptop's own speech recognition isn't installed (no transformers.js in ${VOICE_DIR}) — using Groq until it is; installing it now…`); return; }
  void model().then(() => console.info(`[stt] speech recognition on this laptop is ready (${loaded || MODEL()})`)).catch((e) => console.warn("[stt] couldn't load speech recognition on this laptop:", (e as Error).message));
}

/** Load the model and run it once (at JARVIS's start), returning which model is in use. */
export async function loadLocalStt(): Promise<string | null> {
  if (!localSttAvailable()) return null;
  await localTranscribe(new Blob([new Uint8Array(silentWav(0.5))], { type: "audio/wav" })).catch(() => null);
  return loaded || null;
}
function silentWav(sec: number): Buffer {
  const n = Math.floor(16000 * sec), b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVE", 8); b.write("fmt ", 12); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  return b;
}

/**
 * The laptop's Whisper missing (its one-time install failed)? Install it now, in the background, once per
 * start — so speech-to-text becomes free and unlimited without anyone running a setup. Windows laptop only.
 */
let installing: Promise<boolean> | null = null;
export function ensureLocalStt(): Promise<boolean> {
  if (localSttAvailable()) return Promise.resolve(true);
  if (process.platform !== "win32" || process.env.VERCEL || process.env.JARVIS_STT === "off-local") return Promise.resolve(false);
  installing ??= new Promise<boolean>((resolve) => {
    try {
      fs.mkdirSync(VOICE_DIR, { recursive: true });
      const pkg = path.join(VOICE_DIR, "package.json");
      const cur = fs.existsSync(pkg) ? JSON.parse(fs.readFileSync(pkg, "utf8")) : { name: "jarvis-voice", private: true, dependencies: {} };
      cur.dependencies = { ...(cur.dependencies ?? {}), "@huggingface/transformers": cur.dependencies?.["@huggingface/transformers"] ?? "3.8.1" };
      fs.writeFileSync(pkg, JSON.stringify(cur, null, 2));
      console.warn("[stt] JARVIS's own speech recognition isn't installed — installing it now (one time, ~2 min)…");
      const child = spawn("npm install --no-audit --no-fund --omit=dev", { cwd: VOICE_DIR, shell: true, stdio: "ignore", windowsHide: true });
      child.on("close", (code) => { const ok = code === 0 && localSttAvailable(); console.warn(ok ? "[stt] installed — speech-to-text now runs on this laptop." : `[stt] install failed (npm exit ${code}).`); if (ok) warmLocalStt(); else installing = null; resolve(ok); });
      child.on("error", () => { installing = null; resolve(false); });
    } catch { installing = null; resolve(false); }
  });
  return installing;
}
