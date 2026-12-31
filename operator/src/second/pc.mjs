/**
 * The second PC. No orb, no microphone, no window: it keeps one line open to JARVIS on the main PC and does what
 * comes down it. Needs only Node.js. Made and copied over by connect-second-pc.cmd on the main PC.
 *   node operator/src/second/pc.mjs            run (start-second-pc.cmd runs it hidden)
 *   node operator/src/second/pc.mjs --check    can it reach the main PC?
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { log } from "../log.mjs";
import { buildHands, createOverlay } from "../desktop/worker.mjs";
import { createComputer } from "../desktop/computer.mjs";
import { open, seal } from "./link.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CONFIG = path.resolve(HERE, "../../../second-pc.json");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Opens a web page in this PC's own default browser (its own sign-ins). Only http(s), never through a shell. */
export async function openUrl(url, run = spawn) {
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol)) throw new Error("Only web pages can be opened.");
  await new Promise((resolve, reject) => {
    const p = run("rundll32.exe", ["url.dll,FileProtocolHandler", u.href], { stdio: "ignore", detached: true, windowsHide: true });
    p.once("spawn", () => { p.unref(); resolve(); });
    p.once("error", () => reject(new Error("Windows didn't start the browser.")));
  });
}

export class SecondPc {
  constructor({ config, fetchImpl = fetch, hands = null, openPage = openUrl, name = os.hostname(), backoffMs = 2000 } = {}) {
    Object.assign(this, { config, fetch: fetchImpl, openPage, name, backoffMs });
    this.hands = hands ?? createOverlay({ build: () => buildHands({ orb: false }) });
    this.base = null; this.stopped = false; this.warned = ""; this.seen = new Set();
    this.computer = createComputer({
      capture: async () => { const r = await this.hands.op({ op: "screenshot" }); return r?.ok && r.data ? { ok: true, dataUrl: `data:image/jpeg;base64,${r.data}`, w: r.w, h: r.h, factor: Number(r.factor) || 1 } : { ok: false, error: r?.error || "no screenshot" }; },
      elements: async (f = 1) => { const l = await this.hands.op({ op: "uia" }); return Array.isArray(l) ? l.map((e, i) => ({ id: i + 1, name: String(e.name || "").slice(0, 300), role: String(e.role || "").slice(0, 60), x: Math.round(e.x / f), y: Math.round(e.y / f), w: Math.round(e.w / f), h: Math.round(e.h / f), password: !!e.password })) : []; },
      act: (b) => this.call({ kind: "step", ...b }, 90_000),
      report: async (id, b) => { if (b.status) await this.call({ kind: "result", id, ok: b.status === "done", note: b.result || "" }); return {}; },
      input: (a) => this.hands.op({ op: "input", ...a }),
      openApp: (app) => this.hands.op({ op: "open-app", app: String(app).slice(0, 80) }),
      confirm: async () => false, // nothing risky is ever approved on this PC
      label: () => {},            // and nothing is drawn on its screen
    });
  }

  async send(base, msg, ms) {
    const rid = crypto.randomUUID();
    const r = await this.fetch(`${base}/api/second-pc`, { method: "POST", headers: { "Content-Type": "text/plain" }, body: seal(this.config.key, "up", { ...msg, rid, at: Date.now(), device: this.name }), signal: AbortSignal.timeout(ms) });
    const j = open(this.config.key, "down", (await r.text()).trim());
    if (!j || j.rid !== rid) throw new Error(r.status === 404 ? "the main PC doesn't know this PC any more — run connect-second-pc.cmd there again" : `no answer from JARVIS (${r.status})`);
    if (j.error) throw new Error(j.error);
    return j;
  }
  /** The main PC's address can change: ask every one we know, keep the first that answers with our key. */
  async find() {
    return Promise.any(this.config.urls.map(async (u) => { await this.send(u, { kind: "hello" }, 4000); return u; }))
      .catch((e) => { throw new Error(e.errors?.map((x) => x.message).find((m) => /doesn't know|clock/.test(m)) || "the main PC isn't answering (is JARVIS running there, on the same Wi-Fi?)"); });
  }
  async call(msg, ms = 30_000) { this.base ??= await this.find(); return this.send(this.base, msg, ms); }

  async run() {
    while (!this.stopped) {
      try {
        const { jobs } = await this.call({ kind: "next" }, 35_000);
        if (this.warned) { this.warned = ""; log.info("Connected to the main PC again."); }
        for (const j of jobs ?? []) void this.work(j);
      } catch (e) {
        this.base = null;
        if (this.warned !== e.message) { this.warned = e.message; log.warn(e.message); }
        await sleep(this.backoffMs);
      }
    }
  }
  stop() { this.stopped = true; this.computer.stop(); this.hands.close?.(); }

  async work(job) {
    if (this.seen.has(job.id)) return; // never twice
    this.seen.add(job.id);
    const done = (ok, note) => this.call({ kind: "result", id: job.id, ok, note: String(note).slice(0, 400) }).catch((e) => log.warn(e.message));
    log.info(`${job.kind}: ${job.kind === "open" ? job.items.map((x) => x.label).join(", ") : job.goal ?? ""}`);
    try {
      if (job.kind === "stop") { this.computer.stop(); return await done(true, "Stopped."); }
      if (job.kind === "open") {
        const bad = [];
        for (const it of job.items) { const why = await this.openOne(it); if (why) bad.push(why); }
        return await done(!bad.length, bad.join(" "));
      }
      if (job.kind === "job") {
        const r = await this.computer.run({ id: job.id, goal: job.goal, maxSteps: job.maxSteps });
        if (r.status === "busy") await done(false, "It's still busy with the last job.");
      }
    } catch (e) { await done(false, e.message); }
  }
  /** null when it opened, else why not. */
  async openOne(it) {
    if (it.app) {
      const r = await this.hands.op({ op: "open-app", app: it.app });
      if (r?.ok) return null;
      if (!it.url) return r?.error || `I couldn't open ${it.label}.`;
    }
    try { await this.openPage(it.url); return null; } catch (e) { return `I couldn't open ${it.label}: ${e.message}`; }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let config;
  try { config = JSON.parse(fs.readFileSync(CONFIG, "utf8")); } catch { console.error("second-pc.json is missing. Make this folder again with connect-second-pc.cmd on the main PC."); process.exit(1); }
  if (process.argv.includes("--check")) {
    const pc = new SecondPc({ config, hands: { op: async () => null } });
    try { await pc.find(); console.log("Connected to JARVIS on the main PC."); process.exit(0); }
    catch (e) { console.error(`Not connected: ${e.message}`); process.exit(1); }
  }
  const pc = new SecondPc({ config });
  if (process.platform === "win32") { try { buildHands({ orb: false }); } catch (e) { log.warn(`Websites will open, but not apps: ${e.message}`); } }
  for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => { pc.stop(); process.exit(0); });
  log.info(`${os.hostname()} takes orders from the main PC only.`);
  await pc.run();
}
