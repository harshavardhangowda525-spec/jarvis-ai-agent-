import fs from "node:fs";
import { isOpenCompass } from "../crm/compass.mjs";
import os from "node:os";
import path from "node:path";
import { spawn, execFile } from "node:child_process";
import { mentionsSecondPc } from "../second/words.mjs";
import { log } from "../log.mjs";
import { readLink } from "../maps/finder.mjs";
import { hands as sharedHands } from "./worker.mjs";

/**
 * JARVIS's corner orb (Windows): always at the bottom-right, listening for "Jarvis".
 *  - "Jarvis open up"      → opens the full JARVIS dashboard
 *  - "Jarvis, <anything>"  → the same JARVIS brain and tools as the dashboard; it answers out loud
 *  - laptop jobs           → the orb turns amber and lists each step; Stop any time
 *  - anything risky        → it shows exactly what it will do and waits for your Send / No
 * The orb itself (drawing, Windows speech recognition, playing the voice) lives in orb.cs.
 */

/** "Jarvis open up" and friends. Pure (tested). */
export const isOpenUp = (t) => /\b(open\s*(it\s*)?up|open (the |your )?(dashboard|console|command cent(er|re))|show (me )?(the |your )?dashboard)\b/i.test(t)
  || /^\s*((hey|okay|ok)\s+)?(jarvis[\s,.!]*)?wake\s*up([\s,.!]*jarvis)?([\s,.!\u2014\u2013-]*(daddy'?s|dad'?s|i'?m|im|boss'?s?)\s+home)?[\s.!]*$/i.test(t);
/** "Jarvis, wake up" (also counts as "open up" while asleep): the orb greets you. Pure (tested). */
export const isWakeUp = (t) => /\bwake\s*up\b/i.test(String(t || "")) && isOpenUp(t);
/** What the orb says when you wake it. ORB_WAKE_GREETING overrides it. */
export const wakeGreeting = (env = process.env) => String(env.ORB_WAKE_GREETING || "").trim() || "At your service, sir. May I know what we're working on today?";
/** "Pull up what we did yesterday" / "what went on yesterday" / "yesterday's recap". Pure (tested). */
export const isRecall = (t) => /\b(what (did )?(we|i) (do|did|work(ed)? on|get done)|what (went on|happened)|pull up|bring up|show (me )?|recap|summari[sz]e|catch me up on)\b.{0,40}\byesterday\b|\byesterday'?s (recap|summary|work|dashboards?|numbers)\b/i.test(String(t || ""));
/** "That's it for today" / "turn yourself off" / "shut down the laptop" → shut the laptop down. Pure (tested). */
export const isDoneForToday = (t) => /\b(that'?s (it|all) for (today|the day|tonight)|(i'?m|we'?re) done for (today|the day|tonight)|call it a day|turn (yourself|urself) off|turn off (yourself|urself)|shut (yourself|urself) (down|off)|shut down (yourself|urself)|switch (yourself|urself) off|(shut|turn|switch|power) (it )?(down|off) (the |my |this )?(laptop|computer|pc|system)|(shut|turn|switch|power) (the |my |this )?(laptop|computer|pc|system) (down|off))\b/i.test(t);
export const isCancelShutdown = (t) => /\b(cancel|stop|abort|don'?t)\b.{0,20}\b(shut\s*down|shutdown|turning off|power off)\b/i.test(t);
/** A spoken yes / no. null = neither. Pure (tested). */
export const yesNo = (t) => {
  const s = String(t || "").toLowerCase().replace(/[.!?,]+/g, " ").replace(/\s+/g, " ").trim();
  if (/^(yes|yeah|yep|yup|sure|ok(ay)?|do it|go ahead|please do|shut it down|turn it off|yes please)\b/.test(s)) return true;
  if (/^(no|nope|nah|cancel|don'?t|do not|stop|wait|never ?mind|not yet)\b/.test(s)) return false;
  return null;
};
export const SHUTDOWN_DELAY_SEC = 30;

const words = (t) => String(t || "").toLowerCase().replace(/[^\p{L}\p{N}' ]+/gu, " ").split(/\s+/).filter(Boolean);
/** JARVIS's own voice coming back through the mic (the tail of what it just said). Pure (tested). */
export const echoOf = (heard, spoken) => {
  const h = words(heard), s = new Set(words(spoken));
  if (!h.length || !s.size) return false;
  const hit = h.filter((w) => s.has(w)).length;
  return h.length <= 2 ? hit === h.length && h.length > 0 && words(spoken).length <= 6 : hit / h.length >= 0.6;
};
const EN = new Set("i you he she we they it me my your this that the a an to of and or in on at for with is are was be do did does can could will would should please just go ahead send play stop pause skip open show tell what whats how who where when why yes no yeah ok okay sure not dont don't it's i'm im let lets make get put turn set call message reply check order add remove start up down next back now again more less volume music song".split(" "));
/**
 * A follow-up said WITHOUT "Jarvis" only counts when it sounds like English spoken to JARVIS — not a song, a
 * video, a film or another language from the laptop's speakers. Pure (tested).
 */
export const likelyForMe = (t) => {
  const s = String(t || "");
  if (/[\u0400-\u04FF\u0600-\u06FF\u0900-\u097F\u0E00-\u0E7F\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]/.test(s)) return false;
  const w = words(s);
  if (!w.length) return false;
  return w.filter((x) => EN.has(x)).length / w.length >= 0.3;
};
/** What you said, without the wake word. Pure (tested). */
/**
 * Hands-free without Windows' speech pack: what JARVIS's speech-to-text read from something said near
 * the laptop → the "Jarvis …" part (wake word normalised, from where it was said), or null if Jarvis
 * wasn't called. Pure (tested).
 */
export const wakeText = (t) => {
  const s = String(t || "")
    // how speech-to-text tends to write "Jarvis" in an Indian accent / noisy room
    .replace(/\b(jarvis|jarvish|jarvees|jarviss|jarvi|jarviz|jervis|jervice|javis|jaavis|jaarvis|jarwis|jarves|jarbis|jarvies|jar\s?vis|jarvis's)\b|जार्विस|जारविस|जर्विस|जार्वीस|ಜಾರ್ವಿಸ್|ಜಾರ್ವೀಸ್|ஜார்விஸ்|ஜார்விஸ|జార్విస్|جاربیس|جارویس|جاروس|جارفيس|جارفس/gi, "Jarvis")
    // as the FIRST word only: what "Jarvis" gets misheard as in your logs ("Service, open up", "nervous open up")
    .replace(/^\s*(service|nervous|charvis|garvis|harvis|jarbiz)\b/i, "Jarvis")
    // "hey buddy / okay buddy …" at the start calls JARVIS too (how you usually start)
    // also how "hey buddy" gets misheard ("hey body", "a buddy", "hey bodhi", "hey baddie")
    .replace(/^\s*((hey|hi|ok|okay|yo|oye|a|hay|he)[\s,]+)?(buddy|budy|baddy|baddie)\b|^\s*(hey|hi|hay)[\s,]+(body|bodhi|bodi|buddhi)\b/i, "Jarvis");
  const i = s.search(/\bJarvis\b/);
  // only when you call it: "Jarvis" near the start ("ok so Jarvis, …"), not mentioned mid-sentence
  if (i < 0 || s.slice(0, i).trim().split(/\s+/).filter(Boolean).length > 3) return null;
  return s.slice(i).trim();
};
/**
 * Said WITHOUT "Jarvis" but clearly a command or question for it ("open Compass", "what's on my calendar",
 * "I want to send…"). Only used when the voiceprint says it's YOU. Pure (tested).
 */
export const commandLike = (t) => {
  const s = String(t || "").trim().toLowerCase().replace(/^(so|and|okay|ok|now|please|hey)[\s,]+/, "");
  if (s.split(/\s+/).length < 2) return false;
  return /^(open|close|play|pause|stop|skip|resume|send|call|message|reply|check|show|pull up|bring up|load up|launch|tell|read|find|search|get|give|add|set|analyse|analyze|remind|order|book|move|mark|create|make|prepare|draft|start|turn|switch|put|remove|delete|cancel|schedule|what|what's|whats|how|when|where|who|which|why|is there|are there|do i|did|can you|could you|will you|would you|i want|i wanted|i need|i'd like|let's|lets|go ahead)\b/.test(s);
};
/** A sentence you stopped in the middle of ("…send it to", "…and", "Jarvis, open"). Pure (tested). */
export const unfinished = (t) => {
  const s = String(t || "").trim().toLowerCase().replace(/[.!?]+$/, (m) => (m === "." ? "" : m));
  if (!s || /[?!]$/.test(s)) return false;
  if (/[,;:\-–—]$/.test(s)) return true;
  if (/\b(and|or|to|the|a|an|for|with|of|in|on|at|from|about|then|also|uh+|um+|like|so|but|because|that|my|your|his|her|their|this|is|are|can|could|would|please|which|who|when|where|if)$/.test(s)) return true;
  // just the wake word and a verb: "Jarvis, call", "hey buddy open"
  return /^(hey |ok |okay )?(jarvis|buddy|hey buddy)[,\s]+(open|call|send|play|check|tell|show|message|reply|pull up|bring up|search|find|book|order|set|make|create|remind)$/.test(s);
};
/** "Thank you", "okay", "cool" — nothing to do, so JARVIS stays quiet. Pure (tested). */
export const isSmallTalk = (t) => /^(thank(s| you)( (so|very) much| a lot)?|ok(ay)?|cool|great|nice|got it|alright|all right|fine|good|hmm+|uh+|um+|yeah|yes|no|bye|you)( (jarvis|boss|buddy))?[.!?, ]*$/i.test(String(t || "").trim());
/** A job's pop-up (from JARVIS) → the orb's card. Pure (tested). */
export const popupCard = (p, reply = "") => {
  if (!p || typeof p !== "object" || !p.head) return null;
  const clip = (x, n) => subtitle(String(x ?? ""), n);
  return {
    mode: "popup", head: clip(p.head, 40), accent: /^#[0-9a-f]{6}$/i.test(p.accent || "") ? p.accent : "", tag: clip(p.kind, 12),
    title: clip(p.title, 140), text: clip(reply, 220), wave: "0",
    rows: (Array.isArray(p.rows) ? p.rows : []).slice(0, 6).map((r) => ({ k: clip(r?.k, 14), v: clip(r?.v, 160) })).filter((r) => r.v),
    items: (Array.isArray(p.items) ? p.items : []).slice(0, 7).map((x) => clip(x, 110)).filter(Boolean),
  };
};
/** "Jarvis, learn my voice" / "forget my voice". Pure (tested). */
export const isLearnVoice = (t) => /\b(learn|train on|remember|recogni[sz]e|register|save)\b.{0,12}\bmy voice\b|\bonly (listen|respond|answer) to me\b/i.test(String(t || ""));
export const isForgetVoice = (t) => /\b(forget|delete|remove|reset|clear)\b.{0,12}\bmy voice\b|\blisten to (everyone|anyone)\b/i.test(String(t || ""));
export const command = (t) => String(t || "").replace(/^\s*((hey|okay|ok|hi)\s+)?(jarvis|orb)\b[\s,.!:-]*/i, "").trim();
/**
 * A reply split for speaking: whole sentences, tiny ones merged (each ≥ ~40 chars), long ones cut at a comma
 * (≤ ~220 chars) — so the first part is ready to play in a moment. Pure (tested).
 */
export function speechChunks(text, min = 40, max = 220) {
  const s = String(text || "").replace(/\s+/g, " ").trim();
  if (!s) return [];
  // a sentence ends at . ! ? … followed by a space (or the end) — so "0.4%" and "291.6" stay whole
  const sentences = s.match(/.+?(?:[.!?…]+["')\]]*(?=\s|$)|$)/g)?.map((x) => x.trim()).filter(Boolean) ?? [s];
  const pieces = [];
  for (const sen of sentences) {
    if (sen.length <= max) { pieces.push(sen); continue; }
    let rest = sen;
    while (rest.length > max) { const cut = Math.max(rest.lastIndexOf(", ", max), rest.lastIndexOf(" ", max)); const at = cut > min ? cut + 1 : max; pieces.push(rest.slice(0, at).trim()); rest = rest.slice(at).trim(); }
    if (rest) pieces.push(rest);
  }
  const out = [];
  for (const p of pieces) { if (out.length && (out[out.length - 1].length < min) && out[out.length - 1].length + p.length < max) out[out.length - 1] += ` ${p}`; else out.push(p); }
  return out;
}
/** What the orb says when you call it ("Orb"). ORB_GREETING overrides it. */
export const greeting = (env = process.env) => String(env.ORB_GREETING || "").trim() || "Yes boss, what can I do for you?";
/** A spoken answer, short enough for a subtitle. Pure (tested). */
export const subtitle = (t, max = 240) => { const s = String(t || "").replace(/[*_`#>]+/g, "").replace(/\s+/g, " ").trim(); return s.length > max ? `${s.slice(0, max - 1)}…` : s; };

/**
 * Where the orb talks to: the JARVIS running on THIS laptop when there is one (npm run local sets
 * JARVIS_LOCAL_URL) — its voice (Michael) and keys live here — else the online JARVIS. Pure (tested).
 */
export const orbLink = (read, env = process.env) => {
  const l = read();
  const local = String(env.JARVIS_LOCAL_URL || "").replace(/\/+$/, "");
  return l && local ? { ...l, url: local, cloud: l.url } : l;
};

export class CornerOrb {
  constructor({ handsImpl = null, fetchImpl = fetch, link = readLink, platform = process.platform, open = null, tmp = os.tmpdir(), env = process.env, power = null } = {}) {
    this.powerImpl = power; this.confirmOff = 0;
    this.h = handsImpl ?? sharedHands();
    this.fetch = fetchImpl; this.link = () => orbLink(link, env); this.platform = platform; this.tmp = tmp; this.env = env;
    this.openImpl = open;
    this.voiceTurn = 0; this.state = "idle"; this.steps = []; this.pending = null; this.n = 0; this.busy = false; this.idleTimer = null;
    this.speech = null; this.onStop = () => {}; this.active = false; this.openCompass = null;
    this.asleep = false; this.heardBuf = []; this.meetsOpened = new Set(); this.timers = []; this.enrolling = null; this.quiet = false; this.inCall = false;
  }

  start() {
    if (this.platform !== "win32" || this.env.OPERATOR_ORB === "off") return false;
    this.h.on((ev, a) => { void this.event(ev, a).catch((e) => log.warn(`[orb] ${e.message}`)); });
    // started at sign-in (JARVIS_QUIET=1): nothing on screen until you say "Jarvis, wake up"
    this.asleep = startsAsleep(this.env);
    if (this.asleep) this.h.cmd("orb-on", "hidden"); else this.h.cmd("orb-on");
    this.active = true;
    this.set("idle");
    // what it hears goes into JARVIS's memory every 45 s; Google Meet calls open by themselves when it's time
    this.timers.push(setInterval(() => { void this.flushHeard().catch((e) => log.warn(`[orb] memory: ${e.message}`)); }, 45_000).unref?.() ?? 0);
    this.timers.push(setInterval(() => { void this.meetWatch().catch(() => {}); }, 60_000).unref?.() ?? 0);
    this.timers.push(setInterval(() => { void this.presence().catch(() => {}); }, 15_000).unref?.() ?? 0); // 15 s: each check is a database read
    // your daily schedule: JARVIS says each block a few minutes before it starts (ORB_SCHEDULE=off turns it off)
    // founder videos → Instagram at 5 PM: the laptop's JARVIS checks your content folder every minute (CONTENT_AUTOPOST=off stops it)
    if (this.env.CONTENT_AUTOPOST !== "off") this.timers.push(setInterval(() => { const l = this.link(); if (l) void this.fetch(`${l.url}/api/content/tick`, { method: "POST", headers: { Authorization: `Bearer ${l.token}` }, signal: AbortSignal.timeout(9 * 60_000) }).catch(() => {}); }, 60_000).unref?.() ?? 0);
    // business autopilot: health check, morning brief, weekly report, reminders, updates (ORB_AUTOPILOT=off stops it)
    if (this.env.ORB_AUTOPILOT !== "off") this.timers.push(setInterval(() => { void this.opsTick().catch((e) => log.warn(`[orb] autopilot: ${e.message}`)); }, 5 * 60_000).unref?.() ?? 0);
    if (this.env.ORB_AUTOPILOT !== "off") setTimeout(() => { void this.opsTick().catch((e) => log.warn(`[orb] autopilot: ${e.message}`)); }, 45_000).unref?.();
    // reply desk: new WhatsApp / portal messages get a drafted reply; shown here when you're at the laptop (ORB_REPLIES=off stops it)
    // every 15 s: a new message comes up within seconds, without reading the whole reply desk from the database 17,000× a day
    if (this.env.ORB_REPLIES !== "off") this.timers.push(setInterval(() => { if (!this.replyChecking) { this.replyChecking = true; void this.replyTick().catch((e) => log.warn(`[orb] replies: ${e.message}`)).finally(() => { this.replyChecking = false; }); } }, 15_000).unref?.() ?? 0);
    if (this.env.ORB_SCHEDULE !== "off") this.timers.push(setInterval(() => { void this.scheduleTick().catch((e) => log.warn(`[orb] schedule: ${e.message}`)); }, 30_000).unref?.() ?? 0);
    log.info(this.asleep
      ? "[orb] JARVIS is listening quietly — say \"Jarvis, wake up\" to bring it up."
      : "[orb] JARVIS is in the corner — say \"Jarvis …\" or \"Orb\", or click the orb. \"Jarvis, open up\" opens the dashboard.");
    return true;
  }

  /**
   * Reply desk, every minute: new WhatsApp / portal messages are picked up on the server — business ones get an
   * instant acknowledgement by themselves. When you're at the laptop: "While you were away I replied to …", then
   * any full answers that need your yes (who said what, the reply, Send / No).
   */
  async replyTick() {
    const l = this.link();
    if (!l || this.inCall || this.replying) return;
    // how long since you last touched the laptop → JARVIS knows you're away (busy notes to everyone after 5 minutes)
    const idleNow = await (this.idleImpl ?? idleSeconds)().catch(() => 0);
    const r = await this.go(l, `/api/desktop/replies?idle=${Math.round(idleNow)}`, { headers: { Authorization: `Bearer ${l.token}` }, signal: AbortSignal.timeout(110_000) });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j?.ok) return;
    const { pending = [], autoSent = [], summary = "", calls = [] } = j.data ?? {};
    if (!pending.length && !autoSent.length && !calls.length) return;
    if (this.busy || this.pending || this.steps.length || this.enrolling) return;
    // a call the Sarvam receptionist answered for you: pop it up (urgent ones even when you're away)
    if (calls.length) {
      const idleC = await (this.idleImpl ?? idleSeconds)().catch(() => 0);
      const c = calls.find((x) => x.urgent) ?? calls[0];
      if (idleC <= 120 || c.urgent) {
        if (this.asleep) { this.asleep = false; this.h.cmd("orb-show"); }
        await this.api("/api/desktop/replies", { action: "calls_seen", ids: [c.id] }).catch(() => {});
        await this.say(c.say || "I answered a call for you.", [], c.popup);
        return;
      }
    }
    if (!pending.length && !autoSent.length) return;
    // only when you're here (keyboard / mouse in the last 2 minutes); otherwise it waits for you
    const idle = await (this.idleImpl ?? idleSeconds)().catch(() => 0);
    if (idle > 120) return;
    this.replying = true;
    try {
      if (this.asleep) { this.asleep = false; this.h.cmd("orb-show"); }
      if (autoSent.length) {
        await this.say(summary, [], { kind: "replies", head: "REPLY DIDN'T GO THROUGH", accent: "#ff5a6e", title: summary, items: autoSent.slice(0, 6).map((x) => `${subtitle(x.who, 40)}: "${subtitle(x.reply, 90)}"`) });
        await this.api("/api/desktop/replies", { action: "seen", ids: autoSent.map((x) => x.id) }).catch(() => {});
      }
      const next = pending[0];
      if (!next || this.busy || this.pending) return;
      await this.say(`Boss, you've got a message from ${next.who}${next.kind === "portal" ? " on the portal" : ""}. I've prepared a proper reply — is it okay to send it?`);
      if (this.speech === "vad") this.expectUntil = Date.now() + 30_000; // a spoken "yes" / "no" answers it
      const yes = await this.approve(`New message · ${subtitle(next.who, 60)} (${subtitle(next.where, 60)})`, `They said: "${subtitle(next.incoming, 220)}"\n\nMy reply: "${subtitle(next.reply, 400)}"`);
      const a = await this.api("/api/desktop/replies", { id: next.id, action: yes ? "send" : "skip" });
      await this.say(yes ? a.note : "Okay, I won't send that one.");
    } finally { this.replying = false; }
  }

  /** Autopilot (every 5 min): due jobs run on the server; here the cards are shown and SEND / SKIP asked — when you're at the laptop. */
  async opsTick() {
    const l = this.link();
    if (!l || this.inCall || this.opsRunning) return;
    this.opsRunning = true;
    try {
      const r = await this.go(l, "/api/ops/tick", { method: "POST", headers: { Authorization: `Bearer ${l.token}` }, signal: AbortSignal.timeout(280_000) });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j?.ok) return;
      const { cards = [], asks = [] } = j.data ?? {};
      if (!cards.length && !asks.length) return;
      if (this.busy || this.pending || this.steps.length || this.enrolling || this.replying) return;
      const idle = await (this.idleImpl ?? idleSeconds)().catch(() => 0);
      if (idle > 120) return; // waits until you're back
      if (this.asleep) { this.asleep = false; this.h.cmd("orb-show"); }
      for (const c of cards.slice(0, 3)) {
        await this.say(c.say, [], { kind: c.kind, head: c.head, accent: c.accent, title: c.title, rows: c.rows, items: c.items ?? [] });
      }
      if (cards.length) await this.api("/api/ops/answer", { action: "shown", count: Math.min(3, cards.length) }).catch(() => {});
      const a = asks[0];
      if (!a || this.busy || this.pending) return;
      await this.say(`${a.title}. Shall I send this?`);
      if (this.speech === "vad") this.expectUntil = Date.now() + 30_000;
      const yes = await this.approve(`${a.head} — ${subtitle(a.who, 60)}`, `WhatsApp: "${subtitle(a.text, 420)}"`);
      const res = await this.api("/api/ops/answer", { id: a.id, action: yes ? "send" : "skip" });
      await this.say(yes ? res.note : "Okay, skipped.");
    } finally { this.opsRunning = false; }
  }

  /** Schedule reminders that are due (each comes once): the orb comes up and JARVIS says it. */
  async scheduleTick() {
    const l = this.link();
    if (!l || this.inCall) return;
    const r = await this.go(l, "/api/schedule/tick", { method: "POST", headers: { Authorization: `Bearer ${l.token}` }, signal: AbortSignal.timeout(15_000) });
    const j = await r.json().catch(() => null);
    const due = r.ok && j?.ok ? j.data?.due ?? [] : [];
    // away from the laptop (no keyboard / mouse for ORB_AWAY_MIN minutes, default 5): JARVIS phones you instead
    const awayMin = Number(this.env.ORB_AWAY_MIN) || 5;
    const idle = due.length && this.env.ORB_AWAY_CALLS === "on" ? await (this.idleImpl ?? idleSeconds)().catch(() => 0) : 0;
    if (idle >= awayMin * 60) {
      const d = due[0];
      log.info(`[orb] schedule: ${d.title} — you've been away ${Math.round(idle / 60)} min, calling your phone`);
      const c = await this.go(l, "/api/schedule/call", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${l.token}` }, body: JSON.stringify({ title: due.map((x) => x.title).join(" and "), at: d.at || undefined }), signal: AbortSignal.timeout(30_000) }).catch(() => null);
      const cj = await c?.json().catch(() => null);
      if (cj?.ok && cj.data?.called) return;
      log.info(`[orb] schedule: no call (${cj?.data?.why ?? cj?.error?.message ?? cj?.error ?? "couldn't reach JARVIS"}) — saying it here instead`);
    }
    for (const d of due) {
      log.info(`[orb] schedule: ${d.title} (${d.at}${d.end ? `–${d.end}` : ""})`);
      if (this.asleep) { this.asleep = false; this.h.cmd("orb-show"); }
      await this.say(d.text);
      // a task: wait for "done" / "snooze 10" / "skip" (no "Jarvis" needed)
      if (d.taskId) { this.taskAsk = { id: d.taskId, title: d.title, until: Date.now() + 20_000 }; this.h.cmd("listen"); if (this.speech === "vad") this.expectUntil = Date.now() + 20_000; }
    }
  }

  /** "done" / "snooze 10" / "skip" right after a task reminder. Returns true if it was an answer. */
  async taskAnswer(cmd) {
    const t = this.taskAsk;
    if (!t || t.until < Date.now()) return false;
    const a = taskReply(cmd);
    if (!a) return false;
    this.taskAsk = null;
    const l = this.link();
    if (!l) return true;
    try {
      await this.go(l, "/api/schedule/task", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${l.token}` }, body: JSON.stringify({ id: t.id, ...a }), signal: AbortSignal.timeout(15_000) });
      await this.say(a.action === "done" ? `Nice work, buddy. ${t.title} is done.` : a.action === "snooze" ? `Okay, I'll remind you again in ${a.minutes} minutes.` : `Skipped. I won't remind you about it again.`);
    } catch { await this.say("I couldn't update that task — check Tasks on the dashboard."); }
    return true;
  }

  set(state, card = null) {
    this.state = state;
    this.h.cmd("orb", state);
    this.h.card(card ?? { mode: "none" });
    clearTimeout(this.idleTimer);
  }
  idleSoon(ms = 5000) { clearTimeout(this.idleTimer); this.idleTimer = setTimeout(() => { if (!this.pending && !this.steps.length) this.set("idle"); }, ms); }

  async event(ev, a) {
    if (ev === "error") { if (this.lastErr !== a[0]) { this.lastErr = a[0]; log.warn(`[orb] skipped an error in the orb window: ${subtitle(a[0], 300)}`); } return; }
    // the orb's window closed (crash / killed): bring it back (at most every 5 s), in the same state
    if (ev === "helper-exit") {
      if (!this.active || Date.now() - (this.lastRestart ?? 0) < 5000) return;
      this.lastRestart = Date.now();
      log.warn(`[orb] the orb window closed (${a[0] || "?"}) — starting it again`);
      setTimeout(() => { this.h.cmd("orb-on", ...(this.asleep ? ["hidden"] : [])); if (this.quiet) this.h.cmd("mute", "1"); }, 1000).unref?.();
      return;
    }
    if (ev === "ambient") { this.hear(a[0]); return; }
    if (ev === "vad") { void this.vad(a[0]).catch((e) => log.warn(`[orb] ${e.message}`)); return; }
    if (ev === "ears") { log.info("[orb] the mic went quiet — listening again"); return; }
    // asleep: just "Jarvis" wakes it ("Jarvis" alone → "Yes, sir?" and it listens; "Jarvis, <command>" → wakes and does it)
    if (this.asleep) {
      if (ev === "openup" || (ev === "heard" && isOpenUp(command(a[0] || "")))) return this.openUp(a[0] || "");
      // ("wake" = Windows already started recording what you say next → just come up and show it's listening)
      if (ev === "wake" || ev === "heard") { this.asleep = false; this.h.cmd("orb-show"); }
      else return;
    }
    if (ev === "speech") {
      if (a[0] === "vad") {
        this.speech = "vad";
        log.info(`[orb] listening hands-free with JARVIS's own speech-to-text (${a[1] || "no Windows speech recognizer"}) — say "Jarvis, …"`);
        return;
      }
      this.speech = a[0] === "on";
      if (!this.speech) {
        log.warn(`[orb] Windows speech recognition is off (${a[1] || "unknown"}) — "Jarvis…" by voice needs it; clicking the orb still works (JARVIS's own speech-to-text).`);
        const why = a[1] === "no-recognizer" ? "double-click fix-voice.cmd in the JARVIS folder once (it adds Windows' English speech pack), then restart me" : `Windows speech recognition failed: ${a[1] || "unknown"}`;
        this.set("idle", { mode: "speaking", tag: "SETUP", text: `To hear "Jarvis" hands-free all the time, ${why}. Till then, click me and talk.` });
        this.idleSoon(15_000);
      }
      return;
    }
    if (ev === "orb-click") {
      if (this.pending) return;
      this.cancelVoice();
      // no Windows speech recognition → record what you say and let JARVIS's own speech-to-text read it
      if (this.speech !== true) { this.recording = !this.recording; this.h.cmd("rec", this.recording ? "start" : "stop"); if (this.recording) this.set("listening", { mode: "listening", tag: "MIC", text: "I'm listening… (click again when you're done)", wave: "1" }); return; }
      // already listening → a click means "I'm done, go"
      if (this.state === "listening") { this.h.cmd("rec", "stop"); return; }
      this.h.cmd("listen"); return;
    }
    if (ev === "rec-done") { this.recording = false; return; }
    if (ev === "hint") { if (!this.busy && !this.pending && !this.steps.length) this.h.cmd("orb", "listening"); return; }
    if (ev === "wake") { if (this.pending || this.steps.length) return; this.cancelVoice(); this.set("listening", { mode: "listening", tag: "MIC", text: "I'm listening… (I'll go when you stop talking)", wave: "1" }); this.idleSoon(12_000); return; }
    if (ev === "summon") return this.summon();
    if (ev === "listen-timeout") { if (this.state === "listening") this.set("idle"); return; }
    if (ev === "openup" && mentionsSecondPc(a[0])) return this.heard(a[0], a[1] || "");
    if (ev === "openup" || ev === "orb-open") return this.openUp(ev === "openup" ? a[0] || "" : "");
    if (ev === "orb-btn") return this.button(a[0]);
    if (ev === "heard") return this.heard(a[0] || "", a[1] || "");
  }

  /** What you said: JARVIS's own speech-to-text on the recording (better than Windows'), else Windows' words. */
  async heard(sapiText, wavB64) {
    if (this.busy) return;
    this.busy = true;
    try {
      this.set("listening", { mode: "listening", tag: "MIC", text: subtitle(command(sapiText) || "…"), wave: "1" });
      let text = sapiText;
      if (wavB64) { const t = await this.stt(wavB64).catch((e) => { log.warn(`[orb] speech-to-text: ${e.message}`); return null; }); if (t) text = t; }
      if (!String(text).trim() && wavB64) { await this.say("Sorry, I didn't catch that — try again?"); return; }
      const cmd = command(text);
      // a question on screen (Send / No): a spoken yes or no answers it
      if (this.pending) { const yn = yesNo(cmd || text); if (yn !== null) { this.expectUntil = 0; this.pending.resolve(yn); return; } }
      if (await this.taskAnswer(cmd || text)) return;
      // waiting for "yes" to "Shall I shut the laptop down?"
      if (this.confirmOff > Date.now()) {
        const yn = yesNo(cmd);
        if (yn !== null) { this.confirmOff = 0; if (yn) await this.shutdown(); else await this.say("No problem, boss. I'll stay on."); return; }
        this.confirmOff = 0;
      }
      if (isCancelShutdown(cmd)) { this.power("cancel"); await this.say("Shutdown cancelled. I'm staying on."); return; }
      if (!mentionsSecondPc(cmd) && isDoneForToday(cmd)) {
        await this.say("Done for today, boss? Say yes and I'll shut the laptop down.");
        this.confirmOff = Date.now() + 20_000;
        this.h.cmd("listen");
        if (this.speech === "vad") this.expectUntil = Date.now() + 20_000;
        return;
      }
      if (!cmd || isSmallTalk(cmd) || /^(nothing|never ?mind|cancel|stop)\.?$/i.test(cmd)) { this.set("idle"); return; }
      const there = mentionsSecondPc(cmd); // "open up TradingView on my second laptop" is never for this screen
      if (!there && isRecall(cmd)) { await this.recall(); return; }
      if (!there && (isOpenUp(cmd) || isOpenUp(text))) { await this.openUp(cmd || text); return; }
      if (isForgetVoice(cmd)) { await this.forgetVoice(); return; }
      if (isLearnVoice(cmd)) { await this.startEnroll(); return; }
      // "open Compass / my CRM": straight to the CRM, signed in (no trip to the server)
      if (!there && isOpenCompass(cmd) && this.openCompass) {
        this.set("working", { mode: "working", tag: "CRM", title: "Opening Compass and signing you in…", wave: "0" });
        const r = await this.openCompass().catch((e) => ({ ok: false, note: `Couldn't open Compass: ${e.message}` }));
        await this.say(r.note, [], { kind: "crm", head: "COMPASS CRM", accent: "#67e8f9", title: r.ok ? "Open in front of you" : "Didn't open", items: [] });
        return;
      }
      this.set("thinking", { mode: "thinking", tag: "BRAIN", title: subtitle(cmd, 160), wave: "0" });
      const r = await this.api("/api/desktop/ask", { text: cmd });
      // "pull up the calendar", "show me the nearest cafés", "show me the studio": open that page in front of you
      if (typeof r.navigate === "string" && r.navigate.startsWith("/dashboard")) {
        const l = this.link();
        if (l) { try { (this.openImpl ?? openApp)(`${l.url}${r.navigate}`); this.h.cmd("front", "JARVIS"); } catch (e) { log.warn(`[orb] couldn't open ${r.navigate}: ${e.message}`); } }
      }
      if (typeof r.openUrl === "string" && /^https?:\/\//.test(r.openUrl)) { try { (this.openImpl ?? openApp)(r.openUrl); } catch (e) { log.warn(`[orb] couldn't open ${r.openUrl}: ${e.message}`); } }
      const did = (r.did ?? []).slice(0, 4).map((t) => ({ t: subtitle(t, 70), s: "done" }));
      // you already asked for something else ("Jarvis, …" mid-way): skip reading this one out, go to yours
      if (this.queued) return;
      await this.say(r.reply || "Done.", did, r.popup);
    } catch (e) {
      await this.say(`Sorry, I couldn't do that: ${String(e.message || e).slice(0, 140)}`);
    } finally {
      this.busy = false;
      // a "Jarvis …" said while this one was running goes next
      if (this.queued) { const q = this.queued; this.queued = null; setTimeout(() => { void this.heard(q, ""); }, 0); }
    }
  }

  /** Speak (JARVIS's voice from the server, played on the laptop) with the subtitle beside the orb. */
  cancelVoice() {
    this.voiceTurn++;
    this.voiceAbort?.abort();
    this.voiceAbort = null;
    this.h.cmd("stopplay");
  }

  async say(text, steps = [], popup = null, greetingOnly = false) {
    this.cancelVoice();
    this.lastSpoken = { text: String(text || ""), at: Date.now() };
    const turn = this.voiceTurn;
    const current = () => this.voiceTurn === turn;
    const card = popupCard(popup, text);
    const line = subtitle(text, 600).replace(/[\t\r\n]+/g, " ");
    const display = card ?? { mode: "speaking", tag: "VOICE", text: subtitle(text), steps };
    this.set("thinking", display);
    const started = () => { if (current()) this.set("speaking", card ?? { ...display, wave: "1" }); };
    let file, played = false;
    this.voiceAbort = new AbortController();
    const parts = greetingOnly ? [line] : speechChunks(line);
    try {
      if (parts.length > 1) {
        // sentence by sentence: the first one plays while the next is being made — no long silence before a long answer
        const signal = this.voiceAbort.signal;
        const make = (t) => this.tts(t, signal).catch(() => null);
        let next = make(parts[0]);
        for (let i = 0; i < parts.length; i++) {
          const f = await next;
          if (!current()) { if (f) fs.rm(f, { force: true }, () => {}); return; }
          next = i + 1 < parts.length ? make(parts[i + 1]) : null;
          if (!f) { if (!played) break; continue; }
          try { if ((await this.h.play(f, played ? () => {} : started)) === true) played = true; }
          finally { fs.rm(f, { force: true }, () => {}); }
          if (!current()) return;
        }
      } else {
        file = greetingOnly && this.greetFile && fs.existsSync(this.greetFile)
          ? this.greetFile : await this.tts(line, this.voiceAbort.signal);
        if (!current()) return;
        if (file) {
          played = (await this.h.play(file, started)) === true;
          if (greetingOnly && played) this.greetFile = file;
        }
      }
    } catch { if (current()) log.warn("[orb] server audio unavailable, trying Windows voice"); }
    finally {
      if (current()) this.voiceAbort = null;
      if (file && !(greetingOnly && played)) {
        if (file === this.greetFile) this.greetFile = null;
        fs.rm(file, { force: true }, () => {});
      }
    }
    if (!current()) return;
    if (!played && line) {
      try { played = await this.h.play(null, started, line); } catch { played = false; }
    }
    if (!current()) return;
    if (!played) log.warn("[orb] no speech output. Check Windows voice and playback device.");
    this.set("idle", display);
    this.idleSoon(card ? 25_000 : 4500);
  }

  /** Listen only once the greeting or its Windows fallback finishes. */
  async summon() {
    if (this.pending || this.steps.length || this.busy) return;
    const turn = this.voiceTurn + 1;
    await this.say(greeting(this.env), [], null, true);
    if (turn === this.voiceTurn) this.h.cmd("listen");
  }

  /** Shut the laptop down (Windows' own shutdown, with a 30 s grace so "cancel shutdown" still works). */
  async shutdown() {
    await this.say(`Alright boss, great work today. Shutting down in ${SHUTDOWN_DELAY_SEC} seconds — say "Jarvis, cancel shutdown" if you need me.`);
    this.power("shutdown");
  }
  power(action) {
    if (this.powerImpl) return this.powerImpl(action);
    if (this.platform !== "win32") return;
    const args = action === "cancel" ? ["/a"] : ["/s", "/t", String(SHUTDOWN_DELAY_SEC), "/c", "JARVIS: shutting down. Run shutdown /a to cancel."];
    try { spawn("shutdown.exe", args, { detached: true, stdio: "ignore", windowsHide: true }).unref(); } catch (e) { log.warn(`[orb] shutdown: ${e.message}`); }
  }

  /** "Jarvis" (alone) while asleep: the orb comes up, says "Yes, sir?" and listens. */
  wakeQuick() {
    this.asleep = false;
    this.h.cmd("orb-show");
    void this.say(this.env.ORB_WAKE_REPLY || "Yes, sir?").then(() => {
      this.h.cmd("listen");
      if (this.speech === "vad") this.expectUntil = Date.now() + 15_000;
    }).catch(() => {});
  }

  /** "Jarvis, open up": the orb flies to the centre and the dashboard opens full-size. */
  /** "Jarvis, wake up" greets you and listens; "Jarvis, open up" opens the dashboard. */
  async openUp(said = "") {
    const l = this.link();
    if (this.asleep) { this.asleep = false; this.h.cmd("orb-show"); }
    if (isWakeUp(said)) {
      await this.say(wakeGreeting(this.env));
      this.h.cmd("listen");
      if (this.speech === "vad") this.expectUntil = Date.now() + 15_000;
      return;
    }
    this.set("openup");
    if (!l) { await this.say("This laptop isn't connected to JARVIS yet."); return; }
    const url = `${l.url}/dashboard`;
    try { (this.openImpl ?? openApp)(url); } catch (e) { log.warn(`[orb] couldn't open the dashboard: ${e.message}`); }
    // straight in front of you, maximised: no click on the taskbar needed
    this.h.cmd("front", "JARVIS");
    await new Promise((r) => setTimeout(r, 2300));
    this.set("idle");
  }

  /** "Pull up what we did yesterday": the recall screen (liquid glass) opens full size and JARVIS sums the day up. */
  async recall() {
    const l = this.link();
    if (!l) { await this.say("This laptop isn't connected to JARVIS yet."); return; }
    this.set("openup");
    // a one-time pass from JARVIS (laptop key), so the screen opens straight to yesterday — no "locked" / sign-in in that window
    let pass = "";
    try {
      const t = await this.go(l, "/api/recall/ticket", { method: "POST", headers: { Authorization: `Bearer ${l.token}` }, signal: AbortSignal.timeout(10_000) });
      const tj = await t.json().catch(() => null);
      if (t.ok && tj?.ok && tj.data?.ticket) pass = `?t=${encodeURIComponent(tj.data.ticket)}`;
    } catch { /* opens without it: the page asks to unlock */ }
    try { (this.openImpl ?? openApp)(`${l.url}/recall${pass}`); } catch (e) { log.warn(`[orb] couldn't open the recall screen: ${e.message}`); }
    this.h.cmd("front", "JARVIS");
    let line = "Here's yesterday, sir.";
    try {
      const r = await this.go(l, "/api/recall", { headers: { Authorization: `Bearer ${l.token}` }, signal: AbortSignal.timeout(30_000) });
      const j = await r.json().catch(() => null);
      if (r.ok && j?.ok && j.data?.line) line = j.data.line;
    } catch { /* the screen still shows it */ }
    await this.say(line);
  }

  // ---- laptop jobs (DesktopWorker) ----
  working(goal) {
    this.steps = [];
    this.goal = subtitle(goal, 120);
    this.h.cmd("frame", "1");
    this.render();
  }
  step(say) {
    for (const s of this.steps) s.s = "done";
    this.steps.push({ t: subtitle(say, 70), s: "now" });
    this.render();
  }
  render() {
    this.set("working", {
      mode: "working", tag: `STEP ${this.steps.length || 1}`, title: this.goal, steps: this.steps.slice(-5),
      buttons: [{ id: "stop", label: "■  Stop", kind: "stop" }],
    });
  }
  finished(status, result) {
    this.h.cmd("frame", "0");
    for (const s of this.steps) s.s = "done";
    const steps = this.steps.slice(-4); this.steps = [];
    void this.say(result || (status === "done" ? "Done." : "Stopped."), steps);
  }

  /** Before anything risky: the exact action with Send / No. No answer within 2 minutes = no. */
  approve(question, detail = "") {
    return new Promise((resolve) => {
      const id = `a${++this.n}`;
      const t = setTimeout(() => { if (this.pending?.id === id) { this.pending = null; this.render(); resolve(false); } }, 120_000);
      this.pending = { id, resolve: (v) => { clearTimeout(t); this.pending = null; resolve(v); } };
      this.set("approve", { mode: "approve", tag: "CONFIRM", meta: subtitle(question, 160), text: subtitle(detail || question, 400), buttons: [{ id: "yes", label: "Yes, go ahead", kind: "main" }, { id: "no", label: "No", kind: "stop" }] });
    });
  }
  button(id) {
    if (this.pending && (id === "yes" || id === "no")) { const p = this.pending; p.resolve(id === "yes"); if (this.steps.length) this.render(); else this.set("idle"); return; }
    if (id === "stop") { this.onStop(); }
  }

  /** Hands-free (no Windows speech pack): one thing said near the laptop, read by JARVIS's speech-to-text. */
  async vad(b64) {
    if (this.enrolling) return this.enrollClip(b64);
    // busy (thinking / talking) no longer means deaf: "Jarvis …" still gets through (barge-in, below)
    if (!b64 || this.recording || (this.vadBusy ?? 0) >= 3) return;
    this.vadBusy = (this.vadBusy ?? 0) + 1;
    try {
      const r = await this.sttFull(b64, true).catch((e) => { log.warn(`[orb] speech-to-text: ${e.message}`); return null; });
      let said = r?.text;
      if (!said) return;
      // the rest of a sentence you paused in: joined to the first half, so it runs as ONE command
      if (this.carry && Date.now() - this.carry.at < 5000) {
        clearTimeout(this.carry.timer);
        said = `${this.carry.text} ${said}`.trim();
        r.text = said; r.me = r.me ?? this.carry.me; r.near = r.near || this.carry.near;
        this.carry = null;
      }
      // it sounds unfinished ("Jarvis, send the quotation to…"): wait a moment for the rest
      if (unfinished(said) && !this.enrolling) {
        const keep = { text: said, me: r.me, near: r.near, at: Date.now() };
        keep.timer = setTimeout(() => { if (this.carry === keep) { this.carry = null; void this.vadText({ ...r, text: keep.text }).catch((e) => log.warn(`[orb] ${e.message}`)); } }, 2600);
        this.carry = keep;
        return;
      }
      return await this.vadText(r);
    } finally { this.vadBusy--; }
  }

  /** What you said (one whole sentence), from the hands-free mic. */
  async vadText(r) {
    const said = r.text;
    {
      const wake = wakeText(said);
      // its own voice coming back through the mic (what it said in the last 30 s) is never you
      const mine = this.lastSpoken && Date.now() - this.lastSpoken.at < 30_000 + this.lastSpoken.text.length * 80;
      if (mine && echoOf(said, this.lastSpoken.text) && !(wake && !echoOf(wake, this.lastSpoken.text))) { log.info(`[orb] heard my own voice, ignored: "${subtitle(said, 80)}"`); return; }
      // once it knows your voice, only you can give it commands (the TV / people around you can't)
      // a near miss on your voiceprint still counts when you clearly said "Jarvis" (colds, mics, distance)
      if ((wake || this.expectUntil > Date.now()) && r.me === false && !(wake && r.near)) {
        log.info(`[orb] heard: "${subtitle(said, 120)}" — not your voice (${r.score}), ignored`);
        if (!this.asleep && this.env.ORB_AMBIENT !== "off" && !wake) this.hear(said);
        return;
      }
      // what it heard, so you can see why it did / didn't react (ORB_LOG_HEARD=off hides it)
      if (this.env.ORB_LOG_HEARD !== "off") log.info(`[orb] heard: "${subtitle(said, 120)}"${wake ? " → for me" : ""}`);
      // busy with the last thing: "Jarvis" stops the talking and the new command runs right after
      if (this.busy) {
        if (!wake) return;
        // a reply is never cut by a noise, music or a near-miss "Jarvis" from the TV: only your own voice
        // (when it knows it) saying "Jarvis …" stops it
        if (r.me === false) return;
        this.cancelVoice();
        const next = command(wake);
        if (next) { this.queued = wake; this.set("listening", { mode: "listening", tag: "MIC", text: subtitle(next), wave: "1" }); }
        else { this.expectUntil = Date.now() + 10_000; this.set("listening", { mode: "listening", tag: "MIC", text: "Yes boss? I'm listening…", wave: "1" }); }
        return;
      }
      // right after "Jarvis" (or "Shall I shut down?") the next sentence is the command, no "Jarvis" needed
      if (!wake && this.expectUntil > Date.now() && !this.asleep) {
        // waiting for a yes/no: only a yes or a no answers it (music / a video / the TV can't)
        if (this.pending || this.confirmOff > Date.now()) { if (yesNo(said) === null) { this.hear(said); return; } }
        else if (isSmallTalk(said) || !likelyForMe(said)) { if (this.env.ORB_AMBIENT !== "off") this.hear(said); return; }
        this.expectUntil = 0; return this.heard(said, "");
      }
      // no "Jarvis" at all: still a command when the voiceprint says it's YOU and it sounds like one (ORB_NO_WAKE=off turns it off)
      if (!wake && r.me === true && !this.asleep && this.env.ORB_NO_WAKE !== "off" && !this.pending && likelyForMe(said) && commandLike(said) && !isSmallTalk(said)) {
        log.info(`[orb] heard you (no wake word needed — your voice): "${subtitle(said, 80)}"`);
        this.expectUntil = 0; return this.heard(said, "");
      }
      if (!wake) { if (!this.asleep && this.env.ORB_AMBIENT !== "off") this.hear(said); return; }
      const cmd = command(wake);
      if (this.asleep) {
        if (isOpenUp(cmd) || isOpenUp(wake)) { await this.openUp(wake); return; }
        // just "Jarvis" wakes it
        this.asleep = false; this.h.cmd("orb-show");
        if (!cmd) { this.wakeQuick(); return; }
      }
      if (!cmd) {
        if (this.pending || this.steps.length) return;
        this.expectUntil = Date.now() + 10_000;
        this.set("listening", { mode: "listening", tag: "MIC", text: "Yes boss? I'm listening…", wave: "1" });
        this.idleSoon(10_000);
        return;
      }
      this.expectUntil = 0;
      return this.heard(wake, "");
    }
  }

  /** Something said near the laptop (not a "Jarvis …" command): kept for JARVIS's memory. */
  hear(text) {
    const t = String(text || "").replace(/\s+/g, " ").trim();
    if (t.length < 8) return;
    this.heardBuf.push({ at: new Date().toISOString(), text: t.slice(0, 400) });
    if (this.heardBuf.length > 200) this.heardBuf.splice(0, this.heardBuf.length - 200);
  }
  async flushHeard() {
    if (!this.heardBuf.length || !this.link()) return;
    const lines = this.heardBuf.splice(0, 60);
    try { await this.api("/api/desktop/heard", { lines }); }
    catch (e) { this.heardBuf.unshift(...lines); throw e; }
  }
  /** A Google Meet on your calendar starts in the next 2 minutes → say so and open it in front of you. */
  async meetWatch() {
    if (!this.link()) return;
    const r = await this.api("/api/desktop/upcoming", {});
    for (const m of r?.meets ?? []) {
      if (!m.meet || this.meetsOpened.has(m.id)) continue;
      this.meetsOpened.add(m.id);
      if (this.asleep) { this.asleep = false; this.h.cmd("orb-show"); }
      try { (this.openImpl ?? openApp)(m.meet, false); } catch (e) { log.warn(`[orb] couldn't open the Meet: ${e.message}`); }
      this.h.cmd("front", "Meet");
      await this.say(`Boss, your Meet "${subtitle(m.title, 80)}" starts ${m.minutes <= 0 ? "now" : `in ${m.minutes} minute${m.minutes === 1 ? "" : "s"}`}. I've opened it for you.`, [], { kind: "meet", head: "MEET STARTING", accent: "#34d399", title: subtitle(m.title, 120), rows: [{ k: "Starts", v: m.minutes <= 0 ? "now" : `in ${m.minutes} min` }, { k: "Meet", v: m.meet }], items: ["Opened in front of you"] });
    }
  }

  /** During a phone call the orb stops listening (it would hear the call). */
  setInCall(on) { this.inCall = !!on; this.applyMute(); }
  /** Quiet during a phone call, and while the JARVIS dashboard is open on screen (it has its own mic). */
  applyMute() { this.h.cmd("mute", this.inCall || this.quiet ? "1" : "0"); }
  async presence() {
    if (!this.link() || this.env.ORB_QUIET_WITH_DASHBOARD === "off") return;
    const r = await this.api("/api/desktop/presence", { action: "check" });
    const quiet = !!r?.dashboard;
    if (quiet === !!this.quiet) return;
    this.quiet = quiet;
    log.info(quiet ? "[orb] the JARVIS dashboard is open — the orb stops listening" : "[orb] the dashboard is closed — the orb is listening again");
    this.applyMute();
  }

  // ---- the server ----
  /** This laptop's JARVIS first; the online one if it isn't answering (still starting, stopped). */
  async go(l, p, init) {
    try { return await this.fetch(`${l.url}${p}`, init); }
    catch (e) { if (!l.cloud || e?.name === "TimeoutError") throw e; return this.fetch(`${l.cloud}${p}`, init); }
  }
  async api(p, body) {
    const l = this.link();
    if (!l) throw new Error("this laptop isn't connected to JARVIS");
    const r = await this.go(l, p, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${l.token}` }, body: JSON.stringify(body), signal: AbortSignal.timeout(120_000) });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j?.ok) throw new Error(j?.error || `JARVIS answered ${r.status}`);
    return j.data;
  }
  /** Words + (with speaker) whether it's the owner's voice: { text, me?, score? }. */
  async sttFull(b64, speaker = false) {
    const l = this.link(); if (!l) return null;
    const form = new FormData();
    form.append("audio", new Blob([Buffer.from(b64, "base64")], { type: "audio/wav" }), "orb.wav");
    if (speaker) form.append("speaker", "1");
    const r = await this.go(l, "/api/voice/stt", { method: "POST", headers: { Authorization: `Bearer ${l.token}` }, body: form, signal: AbortSignal.timeout(60_000) });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j?.ok) return null;
    return { text: String(j.data?.text || "").trim(), me: typeof j.data?.me === "boolean" ? j.data.me : null, score: j.data?.score ?? null, near: j.data?.near === true };
  }

  /** "Jarvis, learn my voice": the next 4 things you say become your voiceprint (kept on this laptop). */
  async startEnroll() {
    await this.say("Sure boss. Now say four sentences, anything at all, in your normal voice, with a short pause after each one.");
    this.enrolling = { clips: [], until: Date.now() + 120_000 };
    this.set("listening", { mode: "listening", tag: "VOICE ID", text: "Learning your voice… 0 of 4", wave: "1" });
  }
  async enrollClip(b64) {
    const e = this.enrolling;
    if (!e || !b64) return;
    if (Date.now() > e.until) { this.enrolling = null; await this.say("I didn't get enough to learn your voice. Say 'Jarvis, learn my voice' to try again."); return; }
    if (Buffer.from(b64, "base64").length < 44 + 16000 * 2) return; // under ~1 s: say a bit more
    e.clips.push(b64);
    this.set("listening", { mode: "listening", tag: "VOICE ID", text: `Learning your voice… ${e.clips.length} of 4`, wave: "1" });
    if (e.clips.length < 4) return;
    this.enrolling = null;
    this.set("thinking", { mode: "thinking", tag: "VOICE ID", title: "Learning your voice…", wave: "0" });
    try {
      const l = this.link(); if (!l) throw new Error("this laptop isn't connected to JARVIS");
      const form = new FormData();
      e.clips.forEach((c, i) => form.append("audio", new Blob([Buffer.from(c, "base64")], { type: "audio/wav" }), `me-${i}.wav`));
      const r = await this.go(l, "/api/voice/enroll", { method: "POST", headers: { Authorization: `Bearer ${l.token}` }, body: form, signal: AbortSignal.timeout(180_000) });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j?.ok) throw new Error(j?.error || `JARVIS answered ${r.status}`);
      log.info(`[orb] learned your voice (${j.data.samples} samples, match ≥ ${j.data.threshold})`);
      await this.say("Got it, boss. From now on I only take commands in your voice. Say 'Jarvis, forget my voice' to undo that.");
    } catch (err) { await this.say(`Sorry, I couldn't learn your voice: ${String(err.message || err).slice(0, 140)}`); }
  }
  async forgetVoice() {
    const l = this.link();
    if (l) await this.go(l, "/api/voice/enroll", { method: "DELETE", headers: { Authorization: `Bearer ${l.token}` }, signal: AbortSignal.timeout(15_000) }).catch(() => null);
    await this.say("Done. I'll listen to anyone who says Jarvis again.");
  }

  async stt(b64) {
    const l = this.link(); if (!l) return null;
    const form = new FormData();
    form.append("audio", new Blob([Buffer.from(b64, "base64")], { type: "audio/wav" }), "orb.wav");
    const r = await this.go(l, "/api/voice/stt", { method: "POST", headers: { Authorization: `Bearer ${l.token}` }, body: form, signal: AbortSignal.timeout(60_000) });
    const j = await r.json().catch(() => null);
    return r.ok && j?.ok ? String(j.data?.text || "").trim() || null : null;
  }
  async tts(text, signal) {
    const l = this.link(); if (!l) return null;
    const timeout = AbortSignal.timeout(Number(this.env.ORB_VOICE_TIMEOUT_MS) || 12000);
    const r = await this.go(l, "/api/voice/tts", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${l.token}` }, body: JSON.stringify({ text, agent: "jarvis" }), signal: signal && AbortSignal.any ? AbortSignal.any([signal, timeout]) : timeout });
    if (!r.ok) { const j = await r.json().catch(() => null); throw new Error(j?.error || `voice ${r.status}`); }
    const bytes = Buffer.from(await r.arrayBuffer());
    const type = r.headers.get("content-type") || "";
    if (!bytes.length || /json|text\//i.test(type)) throw new Error("Invalid speech audio");
    const ext = bytes.toString("ascii", 0, 4) === "RIFF" || /wav/i.test(type) ? "wav" : "mp3";
    const file = path.join(this.tmp, `jarvis-orb-${process.pid}-${++this.n}.${ext}`);
    fs.writeFileSync(file, bytes);
    return file;
  }
}

/** Started at sign-in to wait quietly for "Jarvis, wake up". Pure (tested). */
/** The answer to a task reminder: "done / finished / yes" · "snooze (10) / later / remind me in 20 minutes" · "skip / cancel". Pure (tested). */
export function taskReply(t) {
  const s = String(t || "").toLowerCase();
  if (/\b(skip|cancel|drop it|forget it|not today)\b/.test(s)) return { action: "skip" };
  if (/\b(snooze|later|remind me|in a bit|not now|after)\b/.test(s)) { const m = s.match(/(\d{1,3})\s*(min|minute|m\b)?/); const h = /\bhour\b/.test(s) ? 60 : 0; return { action: "snooze", minutes: m ? Math.min(1440, Number(m[1]) * (/\bhours?\b/.test(s) ? 60 : 1)) : h || 10 }; }
  if (/\b(done|finished|completed|did it|yes|yeah|yep|it's done|all done)\b/.test(s)) return { action: "done" };
  return null;
}

/** Seconds since the last keyboard / mouse input on this Windows PC (0 if it can't tell). */
export function idleSeconds() {
  return new Promise((resolve) => {
    if (process.platform !== "win32") return resolve(0);
    const ps = "Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;public static class JvIdle{[StructLayout(LayoutKind.Sequential)]struct L{public uint s;public uint t;}[DllImport(\"user32.dll\")]static extern bool GetLastInputInfo(ref L l);public static uint Ms(){L l=new L();l.s=8;GetLastInputInfo(ref l);return (uint)Environment.TickCount-l.t;}}'; [JvIdle]::Ms()";
    execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], { windowsHide: true, timeout: 8000 }, (err, out) => resolve(err ? 0 : Math.floor((Number(String(out).trim()) || 0) / 1000)));
  });
}

export const startsAsleep = (env = process.env) => /^(1|true|yes|on)$/i.test(String(env.JARVIS_QUIET || "").trim());

/** Open the dashboard as its own full-size app window (Edge), else in the default browser. A Meet opens as a normal tab. */
function openApp(url, asApp = true) {
  if (!/^https?:\/\/[^\s"]+$/.test(url)) throw new Error("bad dashboard address");
  const edge = ["ProgramFiles(x86)", "ProgramFiles"].map((k) => process.env[k] && path.join(process.env[k], "Microsoft", "Edge", "Application", "msedge.exe")).find((p) => p && fs.existsSync(p));
  const args = edge ? [edge, asApp ? [`--app=${url}`, "--start-maximized"] : ["--new-window", "--start-maximized", url]] : ["cmd.exe", ["/c", "start", "", url]];
  spawn(args[0], args[1], { detached: true, stdio: "ignore", windowsHide: !edge }).unref();
}
