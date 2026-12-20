import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { log } from "../log.mjs";
import { readLink } from "../maps/finder.mjs";

/**
 * WhatsApp from your own number: WhatsApp Web kept open (minimised) in JARVIS's own browser profile,
 * linked once with a QR like any linked device. JARVIS queues messages; this sends them within seconds
 * and passes new unread chats back. No API keys. Kept warm so a send takes ~2-4 s, never a cold start.
 */
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROFILE = path.resolve(__dirname, "../../wa-data");
const LINKED = path.join(PROFILE, ".linked");
const URL_HOME = "https://web.whatsapp.com/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CHAT_LIST = "#pane-side";
const QR = 'canvas[aria-label*="Scan" i], div[data-ref] canvas';
const BOX = 'footer div[contenteditable="true"]';
// WhatsApp Web's attach button (the "+" / paperclip — its icon name has changed over versions)
const ATTACH = '[data-icon="plus-rounded"], [data-icon="plus"], [data-icon="attach-menu-plus"], [data-icon="clip"], [title="Attach"], [aria-label="Attach"]';
const SEND_DOC = '[data-icon="send"], [data-icon="wds-ic-send-filled"], [data-icon^="send"], [data-icon*="ic-send"], div[role="button"][aria-label="Send"], [aria-label="Send"], [aria-label="Send" i], button[aria-label*="Send"]';

/** A safe local filename for a document. Pure (tested). */
export const docName = (n) => (String(n || "document.pdf").replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 120) || "document.pdf");

/** Prefer the JARVIS running on this laptop (fast), else the online one. Pure. */
export const waLink = (read = readLink, env = process.env) => {
  const l = read();
  const local = String(env.JARVIS_LOCAL_URL || "").replace(/\/+$/, "");
  return l && local ? { ...l, url: local } : l;
};

const TIME_RE = /^(\d{1,2}[:.]\d{2}\s*(am|pm)?|yesterday|today|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{1,2}\/\d{1,2}\/\d{2,4})$/i;
/**
 * One chat row of WhatsApp Web's list → { chat, text }. The row's text can start with the avatar's initials
 * ("CM") and an "N unread messages" label before the name; `title` (the name element's title) wins when given.
 * Pure (tested).
 */
export function parseRow(raw, title) {
  let lines = String(raw || "").split("\n").map((s) => s.trim()).filter(Boolean).filter((l) => !/^\d+\s+unread\s+messages?$/i.test(l));
  let chat = String(title || "").trim();
  if (chat) {
    const at = lines.indexOf(chat);
    lines = at >= 0 ? lines.slice(at + 1) : lines.filter((l) => l !== chat);
  } else {
    // avatar initials ("CM", "A") come before the name
    while (lines.length > 2 && /^[A-Z0-9]{1,3}$/.test(lines[0]) && !TIME_RE.test(lines[1])) lines.shift();
    chat = lines.shift() || "";
  }
  if (!chat || !lines.length) return null;
  // your own "message yourself" chat shows "(You)" after the name: never an incoming message
  if (/^\(you\)$/i.test(lines[0]) || /\(you\)$/i.test(chat)) return null;
  const rest = lines.filter((l) => !/^\d{1,4}$/.test(l)) // unread badge
    .filter((l, i) => !(i === 0 && TIME_RE.test(l)));
  const text = rest.join(" ").replace(/\s+/g, " ").trim();
  // "typing…" / "recording audio…" are states, not messages
  if (/^(typing|recording audio|recording video)(…|\.\.\.)?$/i.test(text)) return null;
  // "Draft: …" is something you started typing yourself
  if (/^draft:/i.test(text)) return null;
  return text ? { chat: chat.slice(0, 120), text: text.slice(0, 600) } : null;
}

/**
 * Which chat rows are new incoming messages: only chats with an unread badge whose latest message is new (never yours).
 * `last` remembers each chat's latest text between looks; on the first look only unread chats count
 * (so old conversations aren't answered when JARVIS starts). Pure (tested).
 */
/** Two message texts are the same when their first 40 characters match (a chat preview cuts long ones). */
export const sameStart = (a, b) => {
  const n = (t) => String(t || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().slice(0, 40);
  return !!n(a) && n(a) === n(b);
};

/** Chats whose latest message just became yours (you replied). The first look only remembers. Pure (tested). */
export function yoursNow(rows, last) {
  const out = [];
  for (const r of rows) {
    if (r.group || !r.mine) continue;
    const p = parseRow(r.raw, r.title);
    if (!p) continue;
    const before = last.get(p.chat);
    last.set(p.chat, p.text);
    if (before !== undefined && before !== p.text) out.push(p);
  }
  return out;
}

export function pickNew(rows, last, first = false) {
  const out = [];
  for (const r of rows) {
    if (r.group) continue;
    const p = parseRow(r.raw, r.title);
    if (!p) continue;
    const before = last.get(p.chat);
    last.set(p.chat, p.text);
    if (r.mine) continue;
    // ONLY an unread badge means "new from them". A changed preview without one can be YOUR own reply (WhatsApp
    // keeps renaming its tick icons, so "no ticks" isn't proof) — answering that interrupted clients.
    if (r.unread && (before !== p.text || first)) out.push(p);
  }
  return out;
}

/** Random gap between two sends — WhatsApp flags machine-gun sending. */
export const gapMs = (rand = Math.random) => 3000 + Math.floor(rand() * 3000);

export class WhatsAppWeb {
  constructor({ fetchImpl = fetch, link = () => waLink(), launch = null, env = process.env, linkedFile = LINKED } = {}) {
    this.fetch = fetchImpl; this.link = link; this.launchImpl = launch; this.env = env; this.linkedFile = linkedFile;
    this.ctx = null; this.page = null; this.sendPage = null; this.opening = null;
    this.loggedIn = false; this.needsQr = false; this.sent = []; this.inbox = []; this.lastScan = 0; this.timer = null; this.stopped = false;
    this.pollMs = Number(env.WHATSAPP_POLL_MS) || (env.JARVIS_LOCAL_URL ? 2000 : 15000); // each check-in is a database read: 2 s on the laptop keeps replies quick without keeping the database awake 24/7
  }

  start() {
    if (this.env.OPERATOR_WHATSAPP === "off") return false;
    // linked before → open WhatsApp Web now (minimised) so the first send is instant
    if (fs.existsSync(this.linkedFile)) void this.open(false).catch((e) => log.warn(`[whatsapp] ${e.message}`));
    const loop = async () => {
      await this.tick().catch((e) => log.warn(`[whatsapp] ${e.message}`));
      if (!this.stopped) { this.timer = setTimeout(loop, this.pollMs); this.timer.unref?.(); }
    };
    this.timer = setTimeout(loop, 2000); this.timer.unref?.();
    return true;
  }

  async stop() { this.stopped = true; clearTimeout(this.timer); await this.ctx?.close().catch(() => {}); }

  async launch() {
    if (this.launchImpl) return this.launchImpl();
    const { chromium } = await import("playwright");
    const opts = { headless: false, viewport: null, args: ["--start-minimized", "--disable-blink-features=AutomationControlled"], ignoreDefaultArgs: ["--enable-automation"] };
    let last;
    // always the SAME browser: the one WhatsApp was linked in (switching Chrome ↔ Edge loses the login)
    const stick = path.join(PROFILE, "..", "wa-browser.txt");
    let saved = null; try { saved = fs.readFileSync(stick, "utf8").trim() || null; } catch { /* first run */ }
    const order = saved ? [saved === "default" ? undefined : saved] : ["chrome", "msedge", undefined];
    for (let attempt = 0; attempt < (saved ? 3 : 1); attempt++) {
      for (const channel of order) {
        try {
          const ctx = await chromium.launchPersistentContext(PROFILE, channel ? { ...opts, channel } : opts);
          if (!saved) { try { fs.mkdirSync(PROFILE, { recursive: true }); fs.writeFileSync(stick, channel ?? "default"); } catch { /* fine */ } }
          return ctx;
        } catch (e) { last = e; }
      }
      // the saved browser didn't start (still closing, an update…): wait and try the same one again
      if (saved) await new Promise((r) => setTimeout(r, 3000));
    }
    throw new Error(`Couldn't open a browser for WhatsApp (${last?.message?.split("\n")[0]})`);
  }

  /** Open WhatsApp Web (once). show=true brings the window up — for scanning the QR. */
  async open(show) {
    if (!this.ctx) {
      this.opening ??= (async () => {
        this.ctx = await this.launch();
        this.ctx.on("close", () => { this.ctx = null; this.page = null; this.sendPage = null; this.loggedIn = false; });
        this.page = this.ctx.pages()[0] ?? (await this.ctx.newPage());
        await this.page.goto(URL_HOME, { waitUntil: "domcontentloaded" }).catch(() => {});
      })().finally(() => { this.opening = null; });
      await this.opening;
    }
    await this.window(show ? "normal" : "minimized");
    if (show) await this.page?.bringToFront().catch(() => {});
  }

  async window(state) {
    try {
      const s = await this.ctx.newCDPSession(this.page);
      const { windowId } = await s.send("Browser.getWindowForTarget");
      await s.send("Browser.setWindowBounds", { windowId, bounds: { windowState: state } });
      await s.detach().catch(() => {});
    } catch { /* fine */ }
  }

  async readState() {
    if (!this.page) { this.loggedIn = false; this.needsQr = false; return; }
    // WhatsApp opened somewhere else in this browser → take it back here ("Use here"), so nothing is missed
    await this.page.evaluate(() => {
      const b = [...document.querySelectorAll('[role="dialog"] button, [role="dialog"] div[role="button"]')].find((x) => /use here/i.test(x.textContent || ""));
      if (b) { b.click(); return true; }
      return false;
    }).then((took) => { if (took) log.info("[whatsapp] WhatsApp was open in another window — took it back here"); }).catch(() => {});
    // close any extra WhatsApp tabs (only one may be open)
    for (const extra of this.ctx?.pages().filter((pg) => pg !== this.page && pg.url().startsWith(URL_HOME)) ?? []) await extra.close().catch(() => {});
    const [list, qr] = await Promise.all([this.page.$(CHAT_LIST).catch(() => null), this.page.$(QR).catch(() => null)]);
    const was = this.loggedIn;
    this.loggedIn = !!list; this.needsQr = !list && !!qr;
    if (this.loggedIn && !was) {
      log.info("[whatsapp] linked and ready");
      try { fs.mkdirSync(path.dirname(this.linkedFile), { recursive: true }); fs.writeFileSync(this.linkedFile, new Date().toISOString()); } catch { /* fine */ }
      await this.window("minimized");
    }
  }

  /** Unread chats in the list, read without opening them (so they stay unread on your phone). */
  /**
   * New incoming messages. A chat counts when it has an unread badge OR its latest message changed since the last
   * look and isn't yours (no tick marks) — so a message you already glanced at on your phone, or one that arrived
   * in an open chat, is still caught. Group chats are left alone.
   */
  async scanInbox() {
    if (!this.loggedIn || Date.now() - this.lastScan < 3_000) return; // every 3 s: a new message is seen at once
    this.lastScan = Date.now();
    if (!this.sending) await this.closeChat();
    const rows = await this.page.$$eval(`${CHAT_LIST} [role="listitem"], ${CHAT_LIST} [role="row"]`, (els) =>
      els.slice(0, 25).map((e) => {
        // the chat's name is the first titled text in the row (the preview comes after it)
        const t = e.querySelector('span[dir="auto"][title]') || e.querySelector("span[title]");
        return {
          raw: e.innerText, title: t ? t.getAttribute("title") : "",
          unread: !!e.querySelector('[aria-label*="unread" i]'),
          // yours = tick marks (any icon style, or WhatsApp's "Read"/"Delivered"/"Sent" labels) or a "You:" preview
          mine: !!e.querySelector('[data-icon*="check"], [data-icon*="msg-time"], [data-icon*="status-"], [data-icon*="dblcheck"], [aria-label^="Read" i], [aria-label^="Delivered" i], [aria-label^="Sent" i], [aria-label*=" read " i], [aria-label*="delivered" i], [aria-label^="Pending" i]')
            || /(^|\n)You:\s/.test(e.innerText),
          group: !!e.querySelector('[data-icon*="group"]'),
        };
      })).catch(() => []);
    const at = new Date().toISOString();
    const picked = pickNew(rows, this.lastPreview ??= new Map(), !this.primed);
    this.primed = true;
    // our own reply showing as the chat's latest message (tick icon not drawn yet) is never "new from them"
    const echo = (p) => (this.recent ?? []).some((x) => x.chat === p.chat && sameStart(x.text, p.text));
    // read the chat so far (both sides) so the reply continues the conversation instead of starting a new one
    const fresh = picked.filter((p) => !echo(p));
    for (const [i, p] of fresh.entries()) {
      const read = !this.sending && i < 3 && process.env.WA_READ_HISTORY !== "off" ? await this.readHistory(p.chat).catch(() => []) : [];
      const h = read.length && !read.at(-1).me && sameStart(read.at(-1).text, p.text) ? read.slice(0, -1) : read;
      this.inbox.push({ ...p, at, ...(h.length ? { history: h.slice(-14).map((x) => ({ me: x.me, text: x.text.slice(0, 500) })) } : {}) });
    }
    // you answered a chat yourself (on the phone or here): JARVIS drops whatever it was about to ask you for that chat
    for (const p of yoursNow(rows, this.lastMine ??= new Map())) if (!echo(p)) (this.replied ??= []).push({ chat: p.chat, at });
    this.replied = (this.replied ?? []).slice(-30);
    this.inbox = this.inbox.slice(-50);
  }

  /**
   * The chat's last messages (oldest first; me = sent from this number), read by opening the chat for a moment.
   * It's closed straight after and marked unread again, so it still shows as new on your phone.
   */
  async readHistory(name) {
    const p = this.page;
    if (!p || !name) return [];
    const row = p.locator(`#pane-side span[title=${JSON.stringify(name)}]`).first();
    if (!(await row.isVisible().catch(() => false))) return [];
    try {
      await row.click({ timeout: 3000 });
      await p.waitForSelector("#main div.message-in, #main div.message-out", { timeout: 4000 }).catch(() => {});
      await p.waitForTimeout(350);
      return await p.$$eval("#main div.message-in, #main div.message-out", (els) => els.slice(-16).map((e) => ({
        me: e.classList.contains("message-out"),
        text: ((e.querySelector("span.selectable-text") || e.querySelector('[data-pre-plain-text] span[dir]') || {}).innerText || "").trim(),
      })).filter((x) => x.text)).catch(() => []);
    } finally {
      await this.closeChat();
      await this.markUnread(name).catch(() => {});
    }
  }

  /** WhatsApp's own "Mark as unread" (right-click the chat): opening it to read didn't take the new badge away. */
  async markUnread(name) {
    const p = this.page;
    const row = p.locator(`#pane-side span[title=${JSON.stringify(name)}]`).first();
    await row.click({ button: "right", timeout: 3000 });
    const item = p.locator('[role="application"] li, [role="menu"] [role="menuitem"], [role="menu"] li, div[role="button"]').filter({ hasText: /mark as unread/i }).first();
    if (await item.isVisible({ timeout: 1500 }).catch(() => false)) await item.click({ timeout: 2000 });
    else await p.keyboard.press("Escape").catch(() => {});
  }

  /**
   * Close the open chat. A message that arrives in an OPEN chat is read straight away (blue ticks, no unread badge),
   * so JARVIS would never see it — every chat is closed after a send, and before each scan.
   */
  async closeChat() {
    const p = this.page;
    if (!p) return;
    for (let i = 0; i < 2; i++) {
      const open = await p.$("#main footer, #main").catch(() => null);
      if (!open) return;
      await p.keyboard.press("Escape").catch(() => {});
      await p.waitForTimeout(200);
    }
  }

  /** A reply into a chat by its name (an unread chat from the list) — opened in WhatsApp itself, typed, sent. */
  async sendToChat(job) {
    const at = new Date().toISOString();
    const done = (ok, error) => ({ id: job.id, to: job.to || "", chat: job.chat, name: job.name || job.chat, text: job.text, ok, ...(error ? { error } : {}), at });
    try {
      const p = this.page;
      if (!p || !this.loggedIn) return done(false, "WhatsApp Web isn't linked.");
      const name = job.chat;
      const sel = `#pane-side span[title=${JSON.stringify(name)}]`;
      // is the chat open? (its name shows in the conversation header and the message box is there)
      const isOpen = () => p.evaluate((n) => {
        if (!document.querySelector('footer div[contenteditable="true"]')) return false;
        const main = document.querySelector("#main") || document.querySelector('[data-testid="conversation-panel-wrapper"]');
        if (main && (main.querySelector("header")?.innerText || "").includes(n)) return true;
        return [...document.querySelectorAll("header span[title], header span[dir='auto']")].some((x) => !x.closest("#pane-side") && !x.closest("#side") && ((x.getAttribute("title") || x.textContent || "").trim() === n));
      }, name).catch(() => false);
      const waitOpen = async (ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (await isOpen()) return true; await p.waitForTimeout(250); } return false; };
      let open = await isOpen();
      // 1. a real mouse click on the chat in the list
      if (!open && await p.locator(sel).first().isVisible().catch(() => false)) {
        await p.locator(sel).first().click({ timeout: 4000 }).catch(() => {});
        open = await waitOpen(5000);
      }
      // 2. WhatsApp's own search box: type the name, open the match
      if (!open) {
        const box = p.locator('#side div[contenteditable="true"], div[contenteditable="true"][data-tab="3"]').first();
        if (await box.isVisible().catch(() => false)) {
          await box.click({ timeout: 4000 }).catch(() => {});
          await p.keyboard.press("Control+A"); await p.keyboard.press("Backspace");
          await p.keyboard.insertText(name);
          await p.locator(sel).first().waitFor({ state: "visible", timeout: 6000 }).catch(() => {});
          if (await p.locator(sel).first().isVisible().catch(() => false)) await p.locator(sel).first().click({ timeout: 4000 }).catch(() => {});
          else await p.keyboard.press("Enter").catch(() => {});
          open = await waitOpen(6000);
          if (!open) await p.keyboard.press("Escape").catch(() => {});
        }
      }
      if (!open) return done(false, `Couldn't open the chat "${name}" in WhatsApp.`);
      await p.locator(BOX).first().click({ timeout: 4000 });
      await p.keyboard.insertText(job.text);
      await p.waitForTimeout(200);
      await p.keyboard.press("Enter");
      // sent = the box is empty again
      const cleared = await p.waitForFunction(() => !((document.querySelector('footer div[contenteditable="true"]')?.textContent || "").trim()), null, { timeout: 5000 }).then(() => true).catch(() => false);
      if (!cleared) return done(false, "WhatsApp didn't take the message (still in the box).");
      log.info(`[whatsapp] replied in ${name}`);
      await this.closeChat();
      return done(true);
    } catch (e) {
      return done(false, String(e.message).split("\n")[0].slice(0, 200));
    }
  }

  async sendOne(job) {
    if (job.chat && !job.to) return this.sendToChat(job);
    const at = new Date().toISOString();
    try {
      // ONE WhatsApp tab only: a second tab kicks the first one out ("open in another window") and replies get missed
      if (!this.page || this.page.isClosed()) this.page = this.ctx.pages()[0] ?? (await this.ctx.newPage());
      const p = this.page;
      // the quotation PDF downloads WHILE the chat opens (it used to start only after the message went)
      const doc = job.file ? this.download(job.file) : null;
      doc?.catch(() => {});
      const link = `${URL_HOME}send?phone=${job.to}&text=${encodeURIComponent(job.text)}`;
      // fast path: WhatsApp is already loaded → open the chat inside it (no full reload, ~1 s)
      let quick = false;
      if (p.url().startsWith(URL_HOME) && await p.$(BOX).catch(() => null)) {
        await p.evaluate((href) => { const a = document.createElement("a"); a.href = href; a.style.display = "none"; document.body.appendChild(a); a.click(); a.remove(); }, link).catch(() => {});
        quick = await p.waitForFunction((t) => { const b = document.querySelector('footer div[contenteditable="true"]'); return !!b && (b.textContent || "").includes(t.slice(0, 20)); }, job.text, { timeout: 4000 }).then(() => true).catch(() => false);
      }
      if (!quick) await p.goto(link, { waitUntil: "domcontentloaded" });
      const hit = await Promise.race([
        p.waitForSelector(BOX, { timeout: 30_000 }).then(() => "box"),
        p.waitForFunction(() => /phone number shared via url is invalid|not on whatsapp|isn't on whatsapp/i.test(document.body?.innerText || ""), null, { timeout: 30_000, polling: 500 }).then(() => "invalid"),
      ]).catch(() => "timeout");
      if (hit !== "box") return { ...job, ok: false, error: hit === "invalid" ? "That number isn't on WhatsApp." : "WhatsApp didn't open the chat in time.", at };
      await p.waitForTimeout(150);
      await p.focus(BOX); await p.keyboard.press("Enter");
      if (doc) { await p.waitForTimeout(250); await this.attach(p, job.file, await doc); }
      log.info(`[whatsapp] sent to ${job.name || job.to}${job.file ? ` (with ${job.file.name})` : ""}`);
      await this.closeChat();
      return { id: job.id, to: job.to, name: job.name, text: job.text, ok: true, at, ...(job.file ? { file: job.file } : {}) };
    } catch (e) {
      return { id: job.id, to: job.to, name: job.name, text: job.text, ok: false, error: String(e.message).split("\n")[0].slice(0, 200), at, ...(job.file ? { file: job.file } : {}) };
    }
  }

  /** Download the document from JARVIS (with this laptop's key) into a temp file → its path. */
  async download(file) {
    const link = this.link();
    if (!link) throw new Error("not linked to JARVIS");
    const res = await this.fetch(`${link.url}/api/whatsapp/file?${file.kind}=${encodeURIComponent(file.id)}`, { headers: { Authorization: `Bearer ${link.token}` }, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`couldn't get ${file.name} from JARVIS (${res.status})`);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-wa-"));
    const local = path.join(dir, docName(file.name));
    fs.writeFileSync(local, Buffer.from(await res.arrayBuffer()));
    return local;
  }

  /** Attach the (already downloaded) document in the open chat → send. No fixed waits: each step goes when WhatsApp is ready. */
  async attach(p, file, local) {
    local ??= await this.download(file);
    const dir = path.dirname(local);
    try {
      await p.click(ATTACH, { timeout: 15_000 });
      await p.waitForSelector('input[type="file"]', { state: "attached", timeout: 3000 }).catch(() => {});
      // the "Document" item takes any file; fall back to the file chooser it opens
      const inputs = await p.$$('input[type="file"]');
      let input = null;
      for (const el of inputs) { const acc = (await el.getAttribute("accept")) || "*"; if (!/^image|video/.test(acc)) { input = el; break; } }
      if (input) await input.setInputFiles(local);
      else {
        const [chooser] = await Promise.all([p.waitForEvent("filechooser", { timeout: 10_000 }), p.getByText(/^Document$/).first().click()]);
        await chooser.setFiles(local);
      }
      // the preview's send button (WhatsApp keeps renaming it) — or Enter, which sends the preview too
      const btn = await p.waitForSelector(SEND_DOC, { state: "visible", timeout: 15_000 }).catch(() => null);
      if (btn) await btn.click();
      else { await p.waitForTimeout(800); await p.keyboard.press("Enter"); }
      // sent once the preview closes (usually under a second) — then the page can move on
      await p.waitForSelector(SEND_DOC, { state: "detached", timeout: 8000 }).catch(() => {});
      await p.waitForTimeout(400);
    } finally { fs.rm(dir, { recursive: true, force: true }, () => {}); }
  }

  /** Check in with JARVIS: state + what went out + new chats → next messages (sent one by one, spaced out). */
  async tick() {
    if (this.busy) return;
    this.busy = true;
    try { await this.tickOnce(); } finally { this.busy = false; }
  }

  async tickOnce() {
    const link = this.link();
    if (!link) return;
    await this.readState();
    await this.scanInbox();
    const sent = this.sent.splice(0), inbox = this.inbox.splice(0), replied = (this.replied ?? []).splice(0);
    let r;
    try {
      const res = await this.fetch(`${link.url}/api/whatsapp/device`, {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${link.token}` },
        body: JSON.stringify({ loggedIn: this.loggedIn, needsQr: this.needsQr, sent, inbox, replied }), signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) throw new Error(`JARVIS said ${res.status}`);
      r = (await res.json()).data ?? {};
    } catch (e) { this.sent.unshift(...sent); this.inbox.unshift(...inbox); (this.replied ??= []).unshift(...replied); throw e; }
    if (r.open) await this.open(true);
    const jobs = Array.isArray(r.jobs) ? r.jobs : [];
    this.sending = jobs.length > 0;
    try {
      for (let i = 0; i < jobs.length; i++) {
        if (i) await sleep(gapMs());
        const r = await this.sendOne(jobs[i]);
        this.sent.push(r);
        if (r.ok && r.chat) (this.recent ??= []).push({ chat: r.chat, text: r.text, at: Date.now() });
        this.recent = (this.recent ?? []).filter((x) => Date.now() - x.at < 6 * 3600_000).slice(-40);
      }
    } finally { this.sending = false; }
    if (jobs.length) setTimeout(() => void this.tick().catch(() => {}), 300).unref?.(); // report at once
  }
}
