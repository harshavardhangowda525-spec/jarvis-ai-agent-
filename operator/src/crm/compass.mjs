import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { log } from "../log.mjs";

/**
 * "Jarvis, open Compass / open my CRM": opens Infinity Compass in JARVIS's own browser on this laptop
 * and signs in with your Compass login from .env.local (COMPASS_EMAIL / COMPASS_PASSWORD), so you land
 * in the CRM without typing anything. The password is typed into the page only — never logged or sent anywhere.
 */
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_ENV = path.resolve(__dirname, "../../../.env.local");

/** COMPASS_* from the environment, else from JARVIS's .env.local. Pure given its inputs (tested). */
export function compassLogin(env = process.env, read = () => { try { return fs.readFileSync(ROOT_ENV, "utf8"); } catch { return ""; } }) {
  const out = { site: env.COMPASS_SITE_URL || "", email: env.COMPASS_EMAIL || "", password: env.COMPASS_PASSWORD || "" };
  if (!out.email || !out.password || !out.site) {
    for (const line of read().split(/\r?\n/)) {
      const m = line.match(/^\s*(COMPASS_EMAIL|COMPASS_PASSWORD|COMPASS_SITE_URL)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      const v = m[2].replace(/^(['"])(.*)\1$/, "$2");
      if (m[1] === "COMPASS_EMAIL" && !out.email) out.email = v;
      if (m[1] === "COMPASS_PASSWORD" && !out.password) out.password = v;
      if (m[1] === "COMPASS_SITE_URL" && !out.site) out.site = v;
    }
  }
  out.site = (out.site || "https://infinity-compass.lovable.app").replace(/\/+$/, "");
  return out;
}

/** "open compass", "open my crm", "pull up the crm"… Pure (tested). */
export const isOpenCompass = (t) => {
  const s = String(t || "");
  return /\b(open|pull up|show|bring up|launch|go to)\b.{0,20}\b(compass|crm)\b/i.test(s)
    // "pull up my business work", "let's start today's business work", "open business work"
    || /\b(open|pull up|pull|show|bring up|launch|start|let'?s start|begin)\b.{0,25}\bbusiness (work|stuff|day|tasks?)\b/i.test(s);
};

const EMAIL = 'input[type="email"], input[name*="email" i], input[autocomplete="username"], input[placeholder*="email" i]';
const PASS = 'input[type="password"]';

export class CompassOpener {
  /** @param {{ mgr?: any, login?: typeof compassLogin }} [o] */
  constructor({ mgr = null, login = compassLogin } = {}) { this.mgr = mgr; this.login = login; this.busy = false; }

  async open() {
    if (this.busy) return { ok: true, note: "Already opening Compass." };
    this.busy = true;
    try {
      const c = this.login();
      const page = await this.mgr.newPage();
      await page.bringToFront().catch(() => {});
      await page.goto(c.site, { waitUntil: "domcontentloaded", timeout: 30_000 });
      if (!c.email || !c.password) return { ok: true, note: "Opened Compass. Add COMPASS_EMAIL and COMPASS_PASSWORD to .env.local and I'll sign in for you next time." };
      // already signed in (JARVIS's browser remembers) → nothing to do
      let pass = await page.waitForSelector(PASS, { timeout: 6000 }).catch(() => null);
      if (!pass) {
        const signIn = page.getByRole("link", { name: /sign in|log ?in|login/i }).or(page.getByRole("button", { name: /sign in|log ?in|login/i })).first();
        if (await signIn.isVisible().catch(() => false)) { await signIn.click().catch(() => {}); pass = await page.waitForSelector(PASS, { timeout: 8000 }).catch(() => null); }
      }
      if (!pass) return { ok: true, note: "Opened Compass — you're already signed in." };
      const email = await page.$(EMAIL);
      if (email) { await email.fill(c.email); }
      await pass.fill(c.password);
      const submit = page.locator('button[type="submit"]').or(page.getByRole("button", { name: /sign in|log ?in|login|continue/i })).first();
      if (await submit.isVisible().catch(() => false)) await submit.click(); else await pass.press("Enter");
      // signed in when the password box goes away
      const gone = await page.waitForSelector(PASS, { state: "detached", timeout: 15_000 }).then(() => true).catch(() => false);
      log.info(`[compass] ${gone ? "signed in" : "sign-in didn't finish"}`);
      return gone ? { ok: true, note: "Compass is open and you're signed in." } : { ok: false, note: "I filled in your Compass login but it didn't go through — check COMPASS_EMAIL / COMPASS_PASSWORD." };
    } finally { this.busy = false; }
  }
}
