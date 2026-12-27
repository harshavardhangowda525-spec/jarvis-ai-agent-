#!/usr/bin/env node
/**
 * JARVIS Operator — entrypoint.
 *
 * Starts the local control server and launches the visible browser lazily on
 * the first command. Loads environment from a local .env if present (so it can
 * reuse the same AI keys as your JARVIS deployment) without extra dependencies.
 *
 * Usage:
 *   node run.mjs
 *   OPERATOR_PORT=7317 node run.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BrowserManager } from "./src/browser/manager.mjs";
import { Session } from "./src/session.mjs";
import { startServer } from "./src/server.mjs";
import { hasProvider, providerName } from "./src/provider.mjs";
import { log } from "./src/log.mjs";
import { MapsFinder } from "./src/maps/finder.mjs";
import { CallsWindow } from "./src/calls/caller.mjs";
import { DesktopWorker } from "./src/desktop/worker.mjs";
import { CornerOrb } from "./src/desktop/orb.mjs";
import { RemoteTicks } from "./src/ticks.mjs";
import { WhatsAppWeb } from "./src/whatsapp/web.mjs";
import { OrbSpeaker } from "./src/spotify/speaker.mjs";
import { TvBridge } from "./src/tv/tv.mjs";
import { InstagramDM } from "./src/outreach/instagram.mjs";
import { CompassOpener } from "./src/crm/compass.mjs";
import { InstagramInbox } from "./src/instagram/inbox.mjs";
import { ProactiveVoice } from "./src/proactive/voice.mjs";
import { Watchdog } from "./src/desktop/watchdog.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Tiny .env loader (KEY=VALUE per line) — avoids a dotenv dependency.
loadEnv(path.resolve(__dirname, ".env"));

const port = Number(process.env.OPERATOR_PORT || 7317);

if (!hasProvider()) {
  log.warn("No AI provider key found. Set GROQ_API_KEY (or GEMINI/CEREBRAS/OPENROUTER/OPENAI)");
  log.warn("in operator/.env or your shell, or planning will fail. Continuing so you can pair.");
} else {
  log.info(`Brain ready: ${providerName()}`);
}

const mgr = new BrowserManager({
  profileDir: process.env.OPERATOR_PROFILE_DIR || undefined,
  executablePath: process.env.OPERATOR_CHROME_PATH || undefined,
});
const session = new Session({ mgr, send: () => {} });
startServer({ port, session, mgr });

// JARVIS CRM: the Google Maps lead finder (searches JARVIS queues run here, in the visible browser)
const finder = new MapsFinder({ mgr });
if (process.env.OPERATOR_MAPS !== "off") finder.start();
// JARVIS in the corner of the screen: says "Jarvis…", "Jarvis, open up" (OPERATOR_ORB=off turns it off)
const orb = new CornerOrb();
if (process.env.OPERATOR_DESKTOP !== "off") orb.start();
// JARVIS's calls (to you and to leads): its own small window, opened by itself when calling is on
const calls = new CallsWindow();
// while a call is on, the orb stops listening (it would hear the call); back after hang-up (or 30 min at most)
{
  const phone = calls.phone; let unmute = null;
  calls.phone = async (op, arg) => {
    const r = await phone(op, arg);
    if (op === "dial" && r?.ok) { orb.setInCall(true); clearTimeout(unmute); unmute = setTimeout(() => orb.setInCall(false), 30 * 60_000); }
    if (op === "hangup" || (op === "state" && r?.ok && r.inCall === false)) { clearTimeout(unmute); orb.setInCall(false); }
    return r;
  };
}
// Phone Link calling is OFF unless you turn it on (OPERATOR_CALLS=on or JARVIS_CALLS=on in operator\.env)
if (/^(1|on|true|yes)$/i.test(process.env.OPERATOR_CALLS ?? process.env.JARVIS_CALLS ?? "")) calls.start();
// JARVIS on your laptop: opening apps and working on the screen (no orb)
// "Jarvis, open Compass": opens your CRM in JARVIS's browser and signs you in (COMPASS_EMAIL / COMPASS_PASSWORD)
const compass = new CompassOpener({ mgr });
orb.openCompass = () => compass.open();
const desktop = new DesktopWorker({ orb, compass });
orb.onStop = () => desktop.stop();
if (process.env.OPERATOR_DESKTOP !== "off") desktop.start();
// JARVIS on Vercel: its every-minute background jobs run from here (off when JARVIS runs on this laptop)
new RemoteTicks().start();
// WhatsApp from your own number: WhatsApp Web kept open in JARVIS's browser (OPERATOR_WHATSAPP=off turns it off)
const whatsapp = new WhatsAppWeb();
whatsapp.start();
// the TV (OnePlus / Android TV on the same Wi-Fi) over adb (OPERATOR_TV=off turns it off)
// the orb plays music: a hidden Spotify speaker ("JARVIS") that runs with the orb, no dashboard needed
const speaker = new OrbSpeaker();
if (process.env.OPERATOR_DESKTOP !== "off") speaker.start();

const tv = new TvBridge();
tv.start();
// Instagram DMs from your own account: Instagram in JARVIS's browser (OPERATOR_INSTAGRAM=off turns it off)
const instagram = new InstagramDM();
instagram.start();
// Instagram Manager: videos dropped in Jarvis\Instagram\Inbox are captioned and posted (official API only)
const igManager = new InstagramInbox({ orb });
igManager.start();
// Proactive JARVIS: speaks up by itself when something needs you (JARVIS decides what and when)
const proactive = new ProactiveVoice({ orb });
if (process.env.OPERATOR_DESKTOP !== "off") proactive.start();
// the Stop button on the "JARVIS is working" label stops whatever JARVIS is doing
// add-ons #1 #2 #5: health watchdog, this machine's check-in, nightly backup to this disk (JARVIS_WATCHDOG=off stops it)
const watchdog = new Watchdog({ orb, whatsapp });
watchdog.start();
mgr.onUserStop = () => { session.stop(); finder.stop(); desktop.stop(); };

// Graceful shutdown — keep the browser open on Ctrl+C? No: close cleanly.
for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, async () => {
    log.info("Shutting down…");
    desktop.stopLoop();
    watchdog.stop();
    instagram.stop?.();
    igManager.stop();
    proactive.stop();
    await calls.close();
    await whatsapp.stop();
    await speaker.stop();
    await mgr.close();
    process.exit(0);
  });
}

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const s = line.trim();
    if (!s || s.startsWith("#")) continue;
    const eq = s.indexOf("=");
    if (eq === -1) continue;
    const key = s.slice(0, eq).trim();
    let val = s.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = val;
  }
}
