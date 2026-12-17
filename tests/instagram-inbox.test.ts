import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { probeFrom, needsConvert, isStable, igLink, VIDEO } from "../operator/src/instagram/inbox.mjs";

const hasFf = (() => { try { execFileSync("ffprobe", ["-version"]); return true; } catch { return false; } })();

describe("Instagram inbox on the laptop", () => {
  it("reads ffprobe output, handles rotation, and spots formats Instagram can't take", () => {
    const j = { format: { format_name: "mov,mp4,m4a,3gp,3g2,mj2", duration: "42.5", tags: { major_brand: "isom" } }, streams: [
      { codec_type: "video", codec_name: "h264", width: 1920, height: 1080, avg_frame_rate: "30000/1001", tags: { rotate: "90" } },
      { codec_type: "audio", codec_name: "aac", sample_rate: "48000" }] };
    const p = probeFrom(j, 1234);
    expect(p).toMatchObject({ container: "mp4", videoCodec: "h264", audioCodec: "aac", width: 1080, height: 1920, fps: 29.97, durationSec: 42.5, audioHz: 48000 });
    expect(needsConvert(p)).toBe(false);
    expect(needsConvert({ ...p, videoCodec: "vp9" })).toBe(true);
    expect(needsConvert({ ...p, fps: 120 })).toBe(true);
    expect(needsConvert({ ...p, container: "matroska" })).toBe(true);
    expect(needsConvert({ ...p, audioCodec: null })).toBe(false); // silent videos are fine
  });
  it("waits until a file has stopped growing", () => {
    expect(isStable(undefined, { size: 10, mtimeMs: 1 }, 0)).toBe(false);
    expect(isStable({ size: 10, mtimeMs: 1, at: 0 }, { size: 20, mtimeMs: 2 }, 6000)).toBe(false);
    expect(isStable({ size: 10, mtimeMs: 1, at: 0 }, { size: 10, mtimeMs: 1 }, 2000)).toBe(false);
    expect(isStable({ size: 10, mtimeMs: 1, at: 0 }, { size: 10, mtimeMs: 1 }, 6000)).toBe(true);
    expect(VIDEO.test("reel.MP4") && !VIDEO.test("notes.txt")).toBe(true);
  });
  it("only works with JARVIS running on this laptop (it posts the file from here)", () => {
    const read = () => ({ url: "https://jarvis.example", token: "jmf_x" });
    expect(igLink(read, {} as NodeJS.ProcessEnv)).toBeNull();
    expect(igLink(read, { JARVIS_LOCAL_URL: "http://localhost:3000/" } as unknown as NodeJS.ProcessEnv)).toEqual({ url: "http://localhost:3000", token: "jmf_x" });
  });
  it.skipIf(!hasFf)("probes a real clip", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "igt-")); const f = path.join(dir, "a.mp4");
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc=size=540x960:rate=30:duration=4", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=4", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", f]);
    const j = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", f]).toString());
    const p = probeFrom(j, fs.statSync(f).size);
    expect(p).toMatchObject({ container: "mp4", videoCodec: "h264", audioCodec: "aac", width: 540, height: 960, fps: 30 });
    expect(needsConvert(p)).toBe(false);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe("Instagram inbox: finding ffmpeg", () => {
  it("uses the packaged ffprobe when there is one", async () => {
    const { tools } = await import("../operator/src/instagram/inbox.mjs");
    const t = tools({} as NodeJS.ProcessEnv);
    expect(t.ffprobe).toMatch(/ffprobe-static|^ffprobe$/);
    expect(tools({ FFPROBE: "C:\\ff\\ffprobe.exe" } as unknown as NodeJS.ProcessEnv).ffprobe).toBe("C:\\ff\\ffprobe.exe");
    expect(execFileSync(t.ffprobe, ["-version"]).toString()).toMatch(/ffprobe version/);
  });
});
