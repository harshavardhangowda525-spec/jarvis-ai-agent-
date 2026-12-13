import path from "node:path";
import { fileURLToPath } from "node:url";
import { log } from "../log.mjs";
import { waLink } from "../whatsapp/web.mjs";

const PROFILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "speaker-data");

/**
 * The orb plays music: a hidden, minimised Chrome/Edge window on the laptop keeps JARVIS's /speaker page open,
 * which is a Spotify device called "JARVIS". So "Jarvis, play …" works with only the orb running — no dashboard,
 * no Spotify app. Real Chrome/Edge is used because Spotify's player needs their DRM. OPERATOR_SPEAKER=off turns it off.
 */
export class OrbSpeaker {
  constructor({ link = () => waLink(), env = process.env, launch = null } = {}) {
    this.link = link; this.env = env; this.launchImpl = launch; this.ctx = null; this.page = null; this.timer = null; this.stopped = false; this.state = "";
  }

  start() {
    if (this.env.OPERATOR_SPEAKER === "off") return false;
    const loop = async () => {
      await this.ensure().catch((e) => log.warn(`[speaker] ${e.message}`));
      if (!this.stopped) { this.timer = setTimeout(loop, 60_000); this.timer.unref?.(); }
    };
    this.timer = setTimeout(loop, 8000); this.timer.unref?.();
    return true;
  }

  async stop() { this.stopped = true; clearTimeout(this.timer); await this.ctx?.close().catch(() => {}); }

  async launch() {
    if (this.launchImpl) return this.launchImpl();
    const { chromium } = await import("playwright");
    const opts = { headless: false, viewport: { width: 320, height: 120 }, ignoreDefaultArgs: ["--enable-automation", "--mute-audio"],
      args: ["--start-minimized", "--window-size=320,160", "--window-position=-2400,-2400", "--autoplay-policy=no-user-gesture-required", "--disable-blink-features=AutomationControlled"] };
    let last;
    for (const channel of ["chrome", "msedge"]) {
      try { return await chromium.launchPersistentContext(PROFILE, { ...opts, channel }); } catch (e) { last = e; }
    }
    throw new Error(`Couldn't open Chrome or Edge for the orb's speaker (${last?.message?.split("\n")[0]})`);
  }

  /** Open (or reopen) the speaker page; checked every minute so it comes back after a crash or sleep. */
  async ensure() {
    const l = this.link();
    if (!l) return;
    if (this.page && !this.page.isClosed()) {
      const title = await this.page.title().catch(() => "");
      if (/ready/.test(title)) return;
      if (/error/.test(title) && title !== this.state) log.warn(`[speaker] ${title} — Spotify Premium and a connected Spotify account are needed`);
      this.state = title;
      await this.page.reload().catch(() => {});
      return;
    }
    if (!this.ctx) {
      this.ctx = await this.launch();
      this.ctx.on("close", () => { this.ctx = null; this.page = null; });
    }
    this.page = this.ctx.pages()[0] ?? await this.ctx.newPage();
    await this.page.goto(`${l.url}/speaker#k=${encodeURIComponent(l.token)}`, { waitUntil: "domcontentloaded", timeout: 30_000 });
    // keep it out of the way: minimise the window
    try {
      const cdp = await this.ctx.newCDPSession(this.page);
      const { windowId } = await cdp.send("Browser.getWindowForTarget");
      await cdp.send("Browser.setWindowBounds", { windowId, bounds: { windowState: "minimized" } });
    } catch { /* fine: it's off-screen anyway */ }
    log.info("[speaker] the orb is a Spotify speaker now (\"JARVIS Orb\") — music plays without the dashboard");
  }
}
