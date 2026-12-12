import "server-only";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { VOICE_DIR } from "./local-tts";

/**
 * "Only me": JARVIS learns your voice once ("Jarvis, learn my voice") and then acts only on commands in
 * that voice — not the TV, not people around you. Free and on this laptop: WavLM speaker verification
 * (the same local AI engine as JARVIS's voice; ~95 MB, downloaded on first use). Your voiceprint is a list
 * of numbers kept in tools/voice/speaker.json on this laptop only — no recording is stored.
 */
const TRANSFORMERS = ["@huggingface", "transformers"].join("/");
const MODEL = "Xenova/wavlm-base-plus-sv";
const FILE = () => path.join(VOICE_DIR, "speaker.json");

export interface VoicePrint { centroid: number[]; threshold: number; samples: number; at: string }

export function speakerAvailable() {
  try { createRequire(path.join(VOICE_DIR, "package.json")).resolve(TRANSFORMERS); return true; } catch { return false; }
}
export function voicePrint(): VoicePrint | null {
  try { const j = JSON.parse(fs.readFileSync(FILE(), "utf8")); return Array.isArray(j.centroid) && j.centroid.length ? j : null; } catch { return null; }
}
export function forgetVoice() { try { fs.rmSync(FILE(), { force: true }); } catch { /* fine */ } }

// ---- pure maths (tested) ----
export function cosine(a: ArrayLike<number>, b: ArrayLike<number>) {
  let d = 0, x = 0, y = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) { d += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i]; }
  return x && y ? d / Math.sqrt(x * y) : 0;
}
const unit = (v: ArrayLike<number>) => { let n = 0; for (let i = 0; i < v.length; i++) n += v[i] * v[i]; n = Math.sqrt(n) || 1; return Array.from(v, (x) => x / n); };
/** Your voiceprint from a few samples: their average, and how close a new sample must be to count as you. */
export function makePrint(embs: ArrayLike<number>[], env: Record<string, string | undefined> = process.env): VoicePrint {
  const u = embs.map(unit);
  const c = unit(u[0].map((_, i) => u.reduce((s, e) => s + e[i], 0) / u.length));
  const own = u.map((e) => cosine(e, c));
  const pinned = Number(env.JARVIS_SPEAKER_MATCH);
  // a little below how similar your own samples are to each other, within sane bounds
  const threshold = pinned > 0 && pinned < 1 ? pinned : Math.min(0.86, Math.max(0.6, Math.min(...own) - 0.1));
  return { centroid: c, threshold: Math.round(threshold * 1000) / 1000, samples: embs.length, at: new Date().toISOString() };
}

type Emb = (pcm: Float32Array) => Promise<Float32Array>;
let embedder: Promise<Emb> | null = null;
async function load(): Promise<Emb> {
  embedder ??= (async () => {
    const req = createRequire(path.join(VOICE_DIR, "package.json"));
    const tf = (await import(/* webpackIgnore: true */ pathToFileURL(req.resolve(TRANSFORMERS)).href)) as {
      env: { cacheDir: string };
      AutoProcessor: { from_pretrained: (m: string) => Promise<(a: Float32Array) => Promise<unknown>> };
      AutoModelForXVector: { from_pretrained: (m: string, o?: Record<string, unknown>) => Promise<(i: unknown) => Promise<{ embeddings: { data: Float32Array } }>> };
    };
    tf.env.cacheDir = path.join(VOICE_DIR, "hf-cache");
    const [proc, model] = await Promise.all([tf.AutoProcessor.from_pretrained(MODEL), tf.AutoModelForXVector.from_pretrained(MODEL, { dtype: "fp32", device: "cpu" })]);
    return async (pcm) => (await model(await proc(pcm))).embeddings.data;
  })();
  try { return await embedder; } catch (e) { embedder = null; throw e; }
}

export async function learnVoice(clips: Float32Array[]): Promise<VoicePrint> {
  const good = clips.filter((c) => c.length >= 16000 * 0.8); // at least ~0.8 s each
  if (good.length < 3) throw new Error("I need at least 3 clear sentences to learn your voice.");
  const emb = await load();
  const embs: Float32Array[] = [];
  for (const c of good) embs.push(await emb(c));
  const p = makePrint(embs);
  fs.mkdirSync(path.dirname(FILE()), { recursive: true });
  fs.writeFileSync(FILE(), JSON.stringify(p));
  return p;
}

/** Is this you? null = no voiceprint yet (everyone counts until you teach it). */
export async function isMe(pcm: Float32Array): Promise<{ me: boolean; score: number; near: boolean } | null> {
  const p = voicePrint();
  if (!p || pcm.length < 16000 * 0.4) return p ? { me: false, score: 0, near: false } : null;
  const score = cosine(await (await load())(pcm), p.centroid);
  // near: just under your threshold (a cold, another mic, across the room) — the orb accepts it with "Jarvis"
  return { me: score >= p.threshold, score: Math.round(score * 1000) / 1000, near: score >= p.threshold - 0.08 };
}

export function warmSpeaker() { if (speakerAvailable() && voicePrint()) void load().catch(() => {}); }
