/**
 * The Instagram Manager on the laptop. Watches  %USERPROFILE%\Jarvis\Instagram\Inbox  for finished videos,
 * waits until a file has stopped growing, fingerprints it (sha256 — the same video is never posted twice),
 * reads it with ffprobe, converts a copy only when Instagram can't take the format (the original is never
 * touched), transcribes the speech through JARVIS, and hands it to JARVIS, which writes the captions and
 * schedules it. Every minute it asks JARVIS to publish whatever is due and speaks what JARVIS says.
 * Posting goes only through the official Instagram API on JARVIS's side — nothing here opens Instagram.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { readLink } from "../maps/finder.mjs";
import { log } from "../log.mjs";

const run = promisify(execFile);
export const VIDEO = /\.(mp4|mov|m4v|webm|mkv|avi)$/i;

/** ffprobe's JSON → the probe JARVIS checks against Instagram's Reels limits. Pure (tested). */
export function probeFrom(j, sizeBytes) {
  const streams = Array.isArray(j?.streams) ? j.streams : [];
  const v = streams.find((s) => s.codec_type === "video"), a = streams.find((s) => s.codec_type === "audio");
  const rate = String(v?.avg_frame_rate || v?.r_frame_rate || "0/1").split("/").map(Number);
  const fps = rate[1] ? rate[0] / rate[1] : rate[0] || undefined;
  const rot = Math.abs(Number(v?.tags?.rotate ?? v?.side_data_list?.find?.((d) => d.rotation != null)?.rotation ?? 0)) % 180 === 90;
  const fmt = String(j?.format?.format_name || "");
  return {
    container: /mp4|mov/.test(fmt) ? (/qt|mov/.test(String(j?.format?.tags?.major_brand || "")) ? "mov" : "mp4") : fmt.split(",")[0] || undefined,
    videoCodec: v?.codec_name, audioCodec: a ? a.codec_name : null,
    width: rot ? v?.height : v?.width, height: rot ? v?.width : v?.height,
    fps: fps ? Math.round(fps * 100) / 100 : undefined,
    durationSec: Number(j?.format?.duration ?? v?.duration) || undefined,
    sizeBytes, audioHz: a ? Number(a.sample_rate) || null : null,
  };
}

/** Does Instagram need a re-encoded copy (format only — the content is never changed)? Pure (tested). */
export function needsConvert(p) {
  return !["mp4", "mov"].includes(p.container) || !["h264", "hevc"].includes(p.videoCodec) || (p.audioCodec != null && p.audioCodec !== "aac")
    || (p.width ?? 0) > 1920 || (p.fps ?? 30) > 60 || (p.fps ?? 30) < 23;
}

/** A file is ready when its size and time haven't changed between two looks, 5 s apart or more. Pure (tested). */
export function isStable(prev, now, at) {
  return !!prev && prev.size === now.size && prev.mtimeMs === now.mtimeMs && now.size > 0 && at - prev.at >= 5000;
}

/** ffmpeg / ffprobe: yours (FFMPEG / FFPROBE), else the copies JARVIS installs with its packages, else PATH. */
export function tools(env = process.env, root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.."), platform = process.platform, arch = process.arch) {
  const exe = platform === "win32" ? ".exe" : "";
  const nm = path.join(root, "node_modules");
  const ff = path.join(nm, "ffmpeg-static", `ffmpeg${exe}`), fp = path.join(nm, "ffprobe-static", "bin", platform, arch, `ffprobe${exe}`);
  return {
    ffmpeg: env.FFMPEG || env.FFMPEG_PATH || (fs.existsSync(ff) ? ff : "ffmpeg"),
    ffprobe: env.FFPROBE || (fs.existsSync(fp) ? fp : "ffprobe"),
  };
}

export const igLink = (read = readLink, env = process.env) => {
  const l = read();
  const local = String(env.JARVIS_LOCAL_URL || "").replace(/\/+$/, "");
  return l && local ? { ...l, url: local } : null; // posting reads the file from THIS laptop: only with JARVIS running here
};

export class InstagramInbox {
  constructor({ orb = null, env = process.env, fetchImpl = fetch, link = readLink, home = os.homedir() } = {}) {
    this.orb = orb; this.env = env; this.fetch = fetchImpl; this.link = () => igLink(link, env);
    this.root = env.IG_FOLDER || path.join(home, "Jarvis", "Instagram");
    this.inbox = path.join(this.root, "Inbox"); this.ready = path.join(this.root, "Ready"); this.swipe = path.join(this.root, "Swipe");
    this.seenFile = path.join(this.root, ".seen.json");
    this.sizes = new Map(); this.done = new Set(); this.busy = false; this.timers = [];
    try { this.seen = new Set(JSON.parse(fs.readFileSync(this.seenFile, "utf8"))); } catch { this.seen = new Set(); }
  }
  async api(p, body) {
    const l = this.link(); if (!l) throw new Error("JARVIS isn't running on this laptop");
    const r = await this.fetch(`${l.url}${p}`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${l.token}` }, body: JSON.stringify(body), signal: AbortSignal.timeout(300_000) });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j?.ok) throw new Error(j?.error?.message || j?.error || `JARVIS said ${r.status}`);
    return j.data;
  }
  async speak(lines) {
    for (const s of lines ?? []) {
      log.info(`Instagram: ${s.text}`);
      if (this.orb?.say) await this.orb.say(s.text, [], { kind: "instagram", head: s.urgent ? "INSTAGRAM · NEEDS YOU" : "INSTAGRAM", accent: "#f472b6", title: s.text.slice(0, 120), items: [] }).catch(() => {});
    }
  }

  /** Look at the inbox: files that have stopped growing go in, one at a time. */
  async scan() {
    if (this.busy || !this.link()) return;
    this.busy = true;
    try {
      const at = Date.now();
      const files = fs.readdirSync(this.inbox).filter((f) => VIDEO.test(f)); // ".part" uploads are skipped until complete
      for (const f of files) {
        const full = path.join(this.inbox, f);
        let st; try { st = fs.statSync(full); } catch { continue; }
        const key = `${full}|${st.size}|${st.mtimeMs}`;
        if (this.done.has(key)) continue; // already handed over (no re-hashing every look)
        const now = { size: st.size, mtimeMs: st.mtimeMs, at };
        const prev = this.sizes.get(full);
        if (!isStable(prev, now, at)) { if (!prev || prev.size !== now.size || prev.mtimeMs !== now.mtimeMs) this.sizes.set(full, now); continue; }
        this.sizes.delete(full);
        await this.take(full).then(() => this.done.add(key)).catch((e) => log.warn(`Instagram: ${f} — ${e.message}`));
      }
      await this.scanSwipe().catch(() => {});
      for (const p of await this.api("/api/instagram", { action: "requests" }).then((d) => d.paths).catch(() => [])) {
        if (fs.existsSync(p)) await this.take(p).catch((e) => this.speak([{ text: `Boss, I couldn't take ${path.basename(p)}: ${e.message}` }]));
        else await this.speak([{ text: `Boss, I can't find ${p} on this laptop.` }]);
      }
    } finally { this.busy = false; }
  }

  async take(full) {
    const fingerprint = await sha256(full);
    if (this.seen.has(fingerprint)) return;
    const size = fs.statSync(full).size;
    const { ffprobe, ffmpeg } = tools(this.env);
    const { stdout } = await run(ffprobe, ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", full], { maxBuffer: 8 << 20 });
    let probe = probeFrom(JSON.parse(stdout), size), post = full;
    if (needsConvert(probe)) {
      fs.mkdirSync(this.ready, { recursive: true });
      post = path.join(this.ready, `${path.parse(full).name}-${fingerprint.slice(0, 8)}.mp4`);
      const fps = probe.fps && (probe.fps > 60 || probe.fps < 23) ? ["-r", "30"] : [];
      await run(ffmpeg, ["-y", "-v", "error", "-i", full, "-vf", "scale='min(1080,iw)':-2", ...fps, "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "aac", "-ar", "48000", "-b:a", "160k", "-movflags", "+faststart", post], { maxBuffer: 8 << 20, timeout: 30 * 60_000 });
      const again = await run(ffprobe, ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", post], { maxBuffer: 8 << 20 });
      probe = probeFrom(JSON.parse(again.stdout), fs.statSync(post).size);
    }
    const transcript = probe.audioCodec ? await this.transcribe(full, ffmpeg).catch(() => "") : "";
    const r = await this.api("/api/instagram", { action: "intake", fingerprint, fileName: path.basename(full), localPath: post, originalPath: full, probe, transcript });
    this.seen.add(fingerprint);
    try { fs.writeFileSync(this.seenFile, JSON.stringify([...this.seen].slice(-500))); } catch { /* next time */ }
    await this.speak(r.say);
  }

  /** Your swipe file: a reel you liked, dropped in Instagram\\Swipe (with an optional same-name .txt note) → JARVIS breaks down its pattern. */
  async scanSwipe() {
    if (!fs.existsSync(this.swipe)) return;
    for (const f of fs.readdirSync(this.swipe).filter((x) => VIDEO.test(x))) {
      const full = path.join(this.swipe, f), st = fs.statSync(full), key = `swipe|${full}|${st.size}|${st.mtimeMs}`;
      if (this.done.has(key) || Date.now() - st.mtimeMs < 10_000) continue;
      this.done.add(key);
      const notePath = path.join(this.swipe, `${path.parse(f).name}.txt`);
      const note = fs.existsSync(notePath) ? fs.readFileSync(notePath, "utf8").slice(0, 1000) : undefined;
      const transcript = await this.transcribe(full, tools(this.env).ffmpeg).catch(() => "");
      const r = await this.api("/api/instagram", { action: "swipe", fileName: f, note, transcript });
      await this.speak([{ text: `Boss, I broke down ${f}: ${r.pattern?.hookType ?? "its"} hook${r.pattern?.hookStructure ? `, "${r.pattern.hookStructure}"` : ""}. It's in your pattern library.` }]);
    }
  }

  /** The first 4 minutes of speech, as text (JARVIS's own speech-to-text). */
  async transcribe(full, ffmpeg) {
    const wav = path.join(os.tmpdir(), `jarvis-ig-${process.pid}-${Date.now()}.wav`);
    try {
      await run(ffmpeg, ["-y", "-v", "error", "-i", full, "-vn", "-ac", "1", "-ar", "16000", "-t", "240", wav], { timeout: 5 * 60_000 });
      const l = this.link();
      const form = new FormData();
      form.append("audio", new Blob([fs.readFileSync(wav)], { type: "audio/wav" }), "reel.wav");
      const r = await this.fetch(`${l.url}/api/voice/stt`, { method: "POST", headers: { Authorization: `Bearer ${l.token}` }, body: form, signal: AbortSignal.timeout(180_000) });
      const j = await r.json().catch(() => null);
      return r.ok && j?.ok ? String(j.data?.text || "").trim() : "";
    } finally { fs.rm(wav, { force: true }, () => {}); }
  }

  /** Publish whatever is due (JARVIS decides), and say what happened. */
  async tick() {
    if (!this.link()) return;
    try { await this.speak((await this.api("/api/instagram", { action: "tick" })).say); }
    catch (e) { if (!/isn't running/.test(e.message)) log.warn(`Instagram tick: ${e.message}`); }
  }

  start() {
    if (this.env.OPERATOR_INSTAGRAM === "off") return false;
    if (!this.link()) { log.info("Instagram Manager: needs JARVIS running on this laptop (npm run local) — off."); return false; }
    fs.mkdirSync(this.inbox, { recursive: true }); fs.mkdirSync(this.swipe, { recursive: true });
    log.info(`Instagram Manager: drop finished videos in ${this.inbox}`);
    this.timers.push(setInterval(() => this.scan().catch(() => {}), 15_000), setInterval(() => this.tick(), 60_000));
    setTimeout(() => this.tick(), 30_000);
    return true;
  }
  stop() { this.timers.forEach(clearInterval); this.timers = []; }
}

function sha256(file) {
  return new Promise((res, rej) => {
    const h = crypto.createHash("sha256");
    fs.createReadStream(file).on("data", (d) => h.update(d)).on("error", rej).on("end", () => res(h.digest("hex")));
  });
}
