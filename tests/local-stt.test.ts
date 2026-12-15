import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { wavToMono16k, cleanWhisper } from "@/lib/voice/local-stt";

const wav = (rate: number, ch: number, samples: number[]) => {
  const pcm = Buffer.alloc(samples.length * 2); samples.forEach((v, i) => pcm.writeInt16LE(v, i * 2));
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + pcm.length, 4); h.write("WAVEfmt ", 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(ch, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * ch * 2, 28); h.writeUInt16LE(ch * 2, 32); h.writeUInt16LE(16, 34); h.write("data", 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
};

describe("on-laptop speech recognition", () => {
  it("reads the orb's 16 kHz WAV", () => {
    const a = wavToMono16k(wav(16000, 1, [16384, -16384, 0]))!;
    expect(Array.from(a)).toEqual([0.5, -0.5, 0]);
  });
  it("mixes stereo and resamples 32 kHz → 16 kHz", () => {
    const a = wavToMono16k(wav(32000, 2, [16384, 16384, 0, 0, 16384, 16384, 0, 0]))!;
    expect(a.length).toBe(2);
    expect(a[0]).toBeCloseTo(0.5);
  });
  it("isn't fooled by other audio", () => {
    expect(wavToMono16k(Buffer.from("not audio at all, a webm maybe......................"))).toBeNull();
  });
  it("drops what Whisper invents from noise", () => {
    expect(cleanWhisper(" Thank you. ")).toBe("");
    expect(cleanWhisper("[BLANK_AUDIO]")).toBe("");
    expect(cleanWhisper("Jarvis, thank you for the update")).toBe("Jarvis, thank you for the update");
  });
});

describe("voiceprint maths", () => {
  it("matches the same voice, not another", async () => {
    const { makePrint, cosine } = await import("@/lib/voice/speaker");
    const me = [[1, 0.1, 0], [0.95, 0.12, 0.02], [1, 0.08, -0.01]];
    const p = makePrint(me, {});
    expect(cosine([0.98, 0.1, 0], p.centroid)).toBeGreaterThan(p.threshold);
    expect(cosine([0, 1, 0.2], p.centroid)).toBeLessThan(p.threshold);
    expect(p.threshold).toBeLessThanOrEqual(0.86);
    expect(makePrint(me, { JARVIS_SPEAKER_MATCH: "0.7" }).threshold).toBe(0.7);
  });
});

describe("English-only Whisper (the default)", () => {
  it("knows which models take no language option", async () => {
    const { englishOnly } = await import("@/lib/voice/local-stt");
    expect(englishOnly("Xenova/whisper-base.en")).toBe(true);
    expect(englishOnly("Xenova/whisper-small.en")).toBe(true);
    expect(englishOnly("onnx-community/whisper-base")).toBe(false);
  });
});

describe("speech recognition leaves the laptop room to breathe", () => {
  it("uses half the cores by default, or JARVIS_AI_THREADS", async () => {
    const { aiThreads } = await import("@/lib/voice/local-stt");
    expect(aiThreads({}, 8)).toBe(4);
    expect(aiThreads({}, 2)).toBe(2);
    expect(aiThreads({ JARVIS_AI_THREADS: "3" }, 8)).toBe(3);
  });
});

describe("finding the laptop's Whisper", () => {
  it("finds transformers.js on disk in tools/voice or inside kokoro-js", async () => {
    const { transformersPath } = await import("@/lib/voice/local-stt");
    const path = await import("node:path");
    const top = path.join("V", "node_modules", "@huggingface", "transformers", "dist", "transformers.node.mjs");
    expect(transformersPath("V", (p) => p === top)).toBe(top);
    const nested = path.join("V", "node_modules", "kokoro-js", "node_modules", "@huggingface", "transformers", "dist", "transformers.node.cjs");
    expect(transformersPath("V", (p) => p === nested)).toBe(nested);
    expect(transformersPath("V-missing", () => false)).toBeNull();
  });
});
