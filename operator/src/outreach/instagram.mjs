import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { log } from "../log.mjs";
import { waLink } from "../whatsapp/web.mjs";

/**
 * Instagram DMs from your own account — no API keys. Instagram runs in JARVIS's own browser profile on
 * this laptop (you sign in once, there). Every ~20 s it checks in with JARVIS; when an approved DM is
 * due (JARVIS paces them: one every few minutes, a daily cap) it opens the lead's profile, presses
 * "Message", types the text like a person and sends it, then reports whether it really went.
 */
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROFILE = path.resolve(__dirname, "../../ig-data");
const HOME = "https://www.instagram.com/";
const SIGNED_IN = path.join(PROFILE, ".signedin");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A handle JARVIS may open (letters, digits, . and _ only — never a URL). Pure (tested). */
export const safeHandle = (h) => (/^[A-Za-z0-9._]{1,30}$/.test(String(h || "")) ? String(h) : null);

export class InstagramDM {
  constructor({ fetchImpl = fetch, link = () => waLink(), launch = null, env = process.env } = {}) {
    this.fetch = fetchImpl; this.link = link; this.launchImpl = launch; this.env = env;
    this.ctx = null; this.page = null; this.loggedIn = false; this.needsLogin = false; this.result = null; this.timer = null; this.stopped = false; this.busy = false;
  }

  start() {
    if (this.env.OPERATOR_INSTAGRAM === "off") return false;
    const loop = async () => {
      await this.tick().catch((e) => log.warn(`[instagram] ${e.message}`));
      if (!this.stopped) { this.timer = setTimeout(loop, 20_000); this.timer.unref?.(); }
    };
    this.timer = setTimeout(loop, 8000); this.timer.unref?.();
    return true;
  }
  async stop() { this.stopped = true; clearTimeout(this.timer); await this.ctx?.close().catch(() => {}); }

  async launch() {
    if (this.launchImpl) return this.launchImpl();
    const { chromium } = await import("playwright");
    const opts = { headless: false, viewport: null, args: ["--start-minimized", "--disable-blink-features=AutomationControlled"], ignoreDefaultArgs: ["--enable-automation"] };
    let last;
    for (const channel of ["chrome", "msedge", undefined]) {
      try { return await chromium.launchPersistentContext(PROFILE, channel ? { ...opts, channel } : opts); } catch (e) { last = e; }
    }
    throw new Error(`Couldn't open a browser for Instagram (${last?.message?.split("\n")[0]})`);
  }

  async open(show) {
    if (!this.ctx) {
      this.ctx = await this.launch();
      this.ctx.on("close", () => { this.ctx = null; this.page = null; this.loggedIn = false; });
      this.page = this.ctx.pages()[0] ?? (await this.ctx.newPage());
      await this.page.goto(HOME, { waitUntil: "domcontentloaded" }).catch(() => {});
      await sleep(2500);
    }
    if (show) await this.page.bringToFront().catch(() => {});
    await this.readState();
  }

  async readState() {
    if (!this.page) { this.loggedIn = false; return; }
    const url = this.page.url();
    const login = /accounts\/login/.test(url) || !!(await this.page.$('input[name="username"]').catch(() => null));
    this.loggedIn = !login && /instagram\.com/.test(url);
    this.needsLogin = login;
    if (this.loggedIn) { try { fs.mkdirSync(PROFILE, { recursive: true }); fs.writeFileSync(SIGNED_IN, new Date().toISOString()); } catch { /* fine */ } }
  }

  async tick() {
    const link = this.link();
    if (!link || this.busy) return;
    // signed in before → open Instagram (minimised) so DMs can go out after a restart
    if (!this.ctx && fs.existsSync(SIGNED_IN)) await this.open(false).catch((e) => log.warn(`[instagram] ${e.message}`));
    // only open the browser once Instagram was asked for (connect / a DM), then keep it warm
    const r = await this.fetch(`${link.url}/api/outreach/instagram`, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${link.token}` },
      body: JSON.stringify({ loggedIn: this.loggedIn, needsLogin: this.needsLogin, result: this.result }), signal: AbortSignal.timeout(30_000),
    });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j?.ok) return;
    this.result = null;
    if (j.data.open) { await this.open(true); log.info("[instagram] opened Instagram — sign in there once; JARVIS keeps you signed in"); }
    if (j.data.job) { this.busy = true; try { this.result = await this.sendDm(j.data.job); } finally { this.busy = false; } }
    if (!this.ctx && !j.data.job && !j.data.open) return;
    await this.readState().catch(() => {});
  }

  /** Open the profile → Message → type → send → check it's in the thread. Returns { id, ok, error? }. */
  async sendDm(job) {
    const handle = safeHandle(job.handle);
    if (!handle) return { id: job.id, ok: false, error: "not a valid Instagram handle" };
    try {
      await this.open(false);
      if (!this.loggedIn) return { id: job.id, ok: false, error: "Instagram isn't signed in on JARVIS's browser — say \"connect my Instagram\" and sign in once" };
      const p = this.page;
      await p.goto(`${HOME}${handle}/`, { waitUntil: "domcontentloaded" });
      await sleep(2500 + Math.random() * 1500);
      if (/Sorry, this page isn't available/i.test(await p.content())) return { id: job.id, ok: false, error: `@${handle} doesn't exist` };
      const msgBtn = p.getByRole("button", { name: /^message$/i }).or(p.locator('div[role="button"]:has-text("Message")')).first();
      if (!(await msgBtn.isVisible().catch(() => false))) return { id: job.id, ok: false, error: `@${handle} can't be messaged (no Message button — private or restricted)` };
      await msgBtn.click();
      const box = p.locator('div[role="textbox"][contenteditable="true"], textarea[placeholder*="Message" i]').first();
      await box.waitFor({ timeout: 20_000 });
      // a "turn on notifications" popup sometimes covers it
      await p.getByRole("button", { name: /^not now$/i }).click({ timeout: 1500 }).catch(() => {});
      await box.click();
      for (const [i, line] of String(job.text).split("\n").entries()) {
        if (i) await p.keyboard.press("Shift+Enter");
        await p.keyboard.type(line, { delay: 25 + Math.random() * 35 });
      }
      await sleep(600 + Math.random() * 800);
      await p.keyboard.press("Enter");
      await sleep(2500);
      const firstLine = String(job.text).split("\n")[0].slice(0, 40);
      const there = await p.getByText(firstLine, { exact: false }).first().isVisible().catch(() => false);
      log.info(`[instagram] DM to @${handle}: ${there ? "sent" : "couldn't confirm"}`);
      return there ? { id: job.id, ok: true } : { id: job.id, ok: false, error: "typed but couldn't see it in the chat — check Instagram" };
    } catch (e) {
      return { id: job.id, ok: false, error: String(e.message || e).split("\n")[0].slice(0, 200) };
    }
  }
}
