/**
 * Add-ons #1 #2 #5 on the laptop: the health watchdog, this machine's check-in, and the nightly backup.
 * - every minute: checks the server, the corner orb and WhatsApp Web; restarts WhatsApp Web if its browser died
 * - every 5 minutes: tells JARVIS what runs here and how it's doing (the dashboard's "Health" and "Machines")
 * - when JARVIS says a backup is due (02:00, or "Back up now"): downloads the encrypted backup file and keeps
 *   the last 30 on this disk (Documents\JARVIS Backups, or JARVIS_BACKUP_DIR). The file never leaves the laptop.
 * JARVIS_WATCHDOG=off turns all of it off. JARVIS_MACHINE_ROLE describes this machine ("24/7: WhatsApp, calls").
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readLink } from "../maps/finder.mjs";
import { log } from "../log.mjs";

export const KEEP = 30;
const fmtUp = (s) => (s < 3600 ? `up ${Math.round(s / 60)} min` : s < 172800 ? `up ${Math.round(s / 3600)} h` : `up ${Math.round(s / 86400)} d`);

/** Which backup files to delete so only the newest `keep` stay. Pure (tested). */
export function toPrune(names, keep = KEEP) {
  return names.filter((n) => /^jarvis-backup-.*\.jvb$/.test(n)).sort().reverse().slice(keep);
}
export const backupName = (d = new Date()) => `jarvis-backup-${d.toISOString().slice(0, 16).replace(/[:T]/g, "-")}.jvb`;

export class Watchdog {
  constructor({ orb = null, whatsapp = null, fetchImpl = fetch, link = readLink, env = process.env, dir = null, now = () => new Date() } = {}) {
    this.orb = orb; this.wa = whatsapp; this.fetch = fetchImpl; this.link = link; this.env = env; this.now = now;
    this.dir = dir ?? env.JARVIS_BACKUP_DIR ?? path.join(os.homedir(), "Documents", "JARVIS Backups");
    this.services = []; this.restarts = {}; this.n = 0; this.timer = null; this.backingUp = false;
  }

  async check() {
    const l = this.link(this.env), out = [{ name: "Operator", ok: true, note: fmtUp(process.uptime()) }];
    if (l) {
      const t = Date.now();
      const r = await this.fetch(`${l.url}/api/health`, { signal: AbortSignal.timeout(15_000) }).catch(() => null);
      out.push({ name: "Server", ok: !!r?.ok, note: r?.ok ? `${Date.now() - t} ms` : r ? `answered ${r.status}` : "not reachable" });
    }
    if (this.orb) out.push({ name: "Corner orb", ok: this.orb.active ? true : null, note: this.orb.active ? (this.orb.asleep ? "asleep" : "on screen") : "off on this machine" });
    if (this.wa && this.env.OPERATOR_WHATSAPP !== "off") {
      const linked = fs.existsSync(this.wa.linkedFile ?? "");
      let note = this.wa.loggedIn ? "linked" : this.wa.needsQr ? "needs a QR scan" : linked ? "browser closed" : "not linked";
      // its browser died (crash, closed by hand) → open it again, minimised
      if (linked && !this.wa.ctx && !this.wa.opening && !this.wa.stopped) {
        try { await this.wa.open(false); this.restarts.wa = this.now().toISOString(); note = "restarted"; log.info("[watchdog] WhatsApp Web had closed; opened it again"); }
        catch (e) { note = `restart failed: ${String(e.message).slice(0, 60)}`; }
      }
      out.push({ name: "WhatsApp helper", ok: this.wa.loggedIn ? true : linked ? false : null, note, ...(this.restarts.wa ? { restartedAt: this.restarts.wa } : {}) });
    }
    this.services = out;
    return out;
  }

  async beat() {
    const l = this.link(this.env);
    if (!l) return null;
    const role = this.env.JARVIS_MACHINE_ROLE || (this.orb?.active ? "orb + voice" : "helpers");
    const r = await this.fetch(`${l.url}/api/addons/beat`, { method: "POST", headers: { Authorization: `Bearer ${l.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ machine: os.hostname(), role, services: this.services }), signal: AbortSignal.timeout(20_000) }).catch(() => null);
    const j = await r?.json().catch(() => null);
    if (j?.data?.backup) await this.backup().catch((e) => log.warn(`[watchdog] backup: ${e.message}`));
    return j?.data ?? null;
  }

  async backup() {
    const l = this.link(this.env);
    if (!l || this.backingUp) return null;
    this.backingUp = true;
    try {
      const r = await this.fetch(`${l.url}/api/addons/backup`, { headers: { Authorization: `Bearer ${l.token}` }, signal: AbortSignal.timeout(90_000) });
      if (!r.ok) throw new Error(`server answered ${r.status}`);
      const buf = Buffer.from(await r.arrayBuffer());
      fs.mkdirSync(this.dir, { recursive: true });
      const file = path.join(this.dir, backupName(this.now()));
      fs.writeFileSync(file, buf);
      for (const old of toPrune(fs.readdirSync(this.dir))) fs.rmSync(path.join(this.dir, old), { force: true });
      await this.fetch(`${l.url}/api/addons/backup`, { method: "POST", headers: { Authorization: `Bearer ${l.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ bytes: buf.length, machine: os.hostname() }), signal: AbortSignal.timeout(20_000) }).catch(() => null);
      log.info(`[watchdog] backup saved: ${file} (${Math.round(buf.length / 1024)} KB)`);
      return file;
    } finally { this.backingUp = false; }
  }

  async tick() {
    await this.check().catch((e) => log.warn(`[watchdog] ${e.message}`));
    if (this.n % 5 === 0) await this.beat().catch(() => {});
    this.n++;
  }

  start() {
    if (this.env.JARVIS_WATCHDOG === "off") return false;
    setTimeout(() => void this.tick(), 30_000).unref?.();
    this.timer = setInterval(() => void this.tick(), 60_000); this.timer.unref?.();
    return true;
  }
  stop() { clearInterval(this.timer); this.timer = null; }
}
