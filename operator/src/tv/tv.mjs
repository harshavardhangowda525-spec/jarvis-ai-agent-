import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { log } from "../log.mjs";
import { waLink } from "../whatsapp/web.mjs";

/**
 * The TV bridge (OnePlus / any Android TV on the same Wi-Fi): checks in with JARVIS every ~2 s, keeps an adb
 * connection to the TV, and runs the commands JARVIS queued (power, volume, apps, YouTube). Google's adb
 * (platform-tools, ~6 MB) is downloaded once into tools/platform-tools. OPERATOR_TV=off turns it off.
 */
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TOOLS = path.resolve(__dirname, "../../../tools");
const ZIP_URL = "https://dl.google.com/android/repository/platform-tools-latest-windows.zip";

/** adb's "devices" output → the state of one address. Pure (tested). */
export function deviceState(out, address) {
  const line = String(out || "").split("\n").map((l) => l.trim()).find((l) => l.startsWith(address));
  if (!line) return "absent";
  const st = line.split(/\s+/)[1] || "";
  return st === "device" ? "ready" : st === "unauthorized" ? "unauthorized" : st === "offline" ? "offline" : "absent";
}

export class TvBridge {
  constructor({ fetchImpl = fetch, link = () => waLink(), env = process.env, platform = process.platform } = {}) {
    this.fetch = fetchImpl; this.link = link; this.env = env; this.platform = platform;
    this.adb = null; this.address = null; this.connected = false; this.error = null; this.results = []; this.timer = null; this.stopped = false; this.lastConnect = 0;
  }

  start() {
    if (this.env.OPERATOR_TV === "off") return;
    const loop = async () => {
      try { await this.tick(); } catch (e) { if (String(e.message) !== this.lastWarn) { this.lastWarn = String(e.message); log.warn(`[tv] ${e.message}`); } }
      if (!this.stopped) { this.timer = setTimeout(loop, 2000); this.timer.unref?.(); }
    };
    void loop();
  }
  stop() { this.stopped = true; if (this.timer) clearTimeout(this.timer); }

  /** adb: ADB_PATH, one on PATH, or Google's platform-tools downloaded into tools/ (Windows). */
  async findAdb() {
    if (this.adb) return this.adb;
    const cands = [this.env.ADB_PATH, path.join(TOOLS, "platform-tools", this.platform === "win32" ? "adb.exe" : "adb"), "adb"].filter(Boolean);
    for (const c of cands) { try { if (spawnSync(c, ["version"], { stdio: "ignore", timeout: 8000 }).status === 0) return (this.adb = c); } catch { /* next */ } }
    if (this.platform !== "win32") throw new Error("adb isn't installed (install Android platform-tools)");
    log.info("[tv] downloading Google's adb (platform-tools, ~6 MB) — once");
    fs.mkdirSync(TOOLS, { recursive: true });
    const zip = path.join(TOOLS, "platform-tools.zip");
    const r = await this.fetch(ZIP_URL, { signal: AbortSignal.timeout(120_000) });
    if (!r.ok) throw new Error(`couldn't download adb (${r.status})`);
    fs.writeFileSync(zip, Buffer.from(await r.arrayBuffer()));
    spawnSync("powershell", ["-NoProfile", "-Command", `Expand-Archive -Force -LiteralPath '${zip}' -DestinationPath '${TOOLS}'`], { stdio: "ignore", timeout: 120_000 });
    try { fs.rmSync(zip); } catch { /* fine */ }
    const exe = path.join(TOOLS, "platform-tools", "adb.exe");
    if (!fs.existsSync(exe)) throw new Error("adb didn't unpack");
    return (this.adb = exe);
  }

  run(args, ms = 12_000) {
    return new Promise((resolve) => {
      const p = spawn(this.adb, args, { windowsHide: true });
      let out = "", err = "";
      const t = setTimeout(() => { p.kill(); resolve({ code: -1, out, err: "timed out" }); }, ms);
      p.stdout.on("data", (d) => { out += d; }); p.stderr.on("data", (d) => { err += d; });
      p.on("close", (code) => { clearTimeout(t); resolve({ code, out, err }); });
      p.on("error", (e) => { clearTimeout(t); resolve({ code: -1, out, err: e.message }); });
    });
  }

  /** Keep the TV connected (re-connects after Wi-Fi drops / the TV sleeping). */
  async ensureConnected() {
    if (!this.address) { this.connected = false; this.error = null; return; }
    await this.findAdb();
    const st = deviceState((await this.run(["devices"], 8000)).out, this.address);
    if (st === "ready") { this.connected = true; this.error = null; return; }
    this.connected = false;
    if (st === "unauthorized") { this.error = "accept 'Allow debugging?' on the TV (tick Always allow)"; return; }
    if (Date.now() - this.lastConnect < 8000) return;
    this.lastConnect = Date.now();
    const c = await this.run(["connect", this.address], 10_000);
    const after = deviceState((await this.run(["devices"], 8000)).out, this.address);
    this.connected = after === "ready";
    this.error = this.connected ? null : after === "unauthorized" ? "accept 'Allow debugging?' on the TV (tick Always allow)" : `can't reach the TV at ${this.address} (${(c.out + c.err).trim().split("\n")[0].slice(0, 120) || "no answer"}) — is it on, on the same Wi-Fi, with USB/network debugging on?`;
    if (this.connected) log.info(`[tv] connected to the TV at ${this.address}`);
  }

  async tick() {
    const link = this.link();
    if (!link) return;
    try { await this.ensureConnected(); } catch (e) { this.connected = false; this.error = String(e.message).slice(0, 280); }
    const results = this.results.splice(0);
    let r;
    try {
      const res = await this.fetch(`${link.url}/api/tv/device`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${link.token}` }, body: JSON.stringify({ connected: this.connected, error: this.error, results }), signal: AbortSignal.timeout(15_000) });
      if (!res.ok) throw new Error(`JARVIS said ${res.status}`);
      r = (await res.json()).data ?? {};
    } catch (e) { this.results.unshift(...results); throw e; }
    if (r.address !== this.address) { this.address = r.address ?? null; this.lastConnect = 0; if (this.address) await this.ensureConnected().catch(() => {}); }
    for (const job of r.jobs ?? []) {
      const at = new Date().toISOString();
      if (!this.connected) { await this.ensureConnected().catch(() => {}); }
      if (!this.connected) { this.results.push({ id: job.id, ok: false, error: this.error || "not connected to the TV", at }); continue; }
      let ok = true, error;
      for (const a of job.args) {
        const x = await this.run(["-s", this.address, ...a]);
        if (x.code !== 0) { ok = false; error = (x.err || x.out).trim().slice(0, 200) || "adb failed"; break; }
      }
      log.info(`[tv] ${job.label}${ok ? "" : ` — failed: ${error}`}`);
      this.results.push({ id: job.id, ok, ...(error ? { error } : {}), at });
    }
  }
}
