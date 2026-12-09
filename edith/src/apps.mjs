/**
 * Desktop apps for JARVIS ("JARVIS, open Spotify") — the real installed app on
 * this computer, not a web page.
 *
 * Deliberately narrow: JARVIS can only LAUNCH an app that this computer itself
 * lists as installed (Windows Start menu via Get-StartApps — desktop and Store
 * apps; /Applications on macOS; .desktop entries on Linux). No paths, no
 * arguments, no shell: the launch is a fixed command with the app's own id.
 * Disable entirely with ULTRON_APPS=off.
 */
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { log } from "./log.mjs";
import { normalizeName, ALIASES, matchScore, findApp } from "./app-match.mjs";

export function appsEnabled(env = process.env) {
  return !/^(off|0|false|no)$/i.test(String(env.ULTRON_APPS || "").trim());
}

/* matching (pure — tested) lives in app-match.mjs, shared with the JARVIS page */
export { normalizeName, ALIASES, matchScore, findApp };

/* ---------------- discovery ---------------- */

const run = (file, args, timeout = 20_000) => new Promise((resolve) => {
  execFile(file, args, { timeout, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
    resolve({ ok: !err, stdout: String(stdout || ""), stderr: String(stderr || (err && err.message) || "") });
  });
});

// Always available on Windows even if missing from the Start-menu list.
const WINDOWS_SPECIAL = [
  { name: "File Explorer", launch: { file: "explorer.exe", args: [] } },
  { name: "Settings", launch: { file: "explorer.exe", args: ["ms-settings:"] } },
  { name: "Task Manager", launch: { file: "taskmgr.exe", args: [] } },
  { name: "Control Panel", launch: { file: "control.exe", args: [] } },
];

async function windowsApps() {
  const ps = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-StartApps | Select-Object Name,AppID | ConvertTo-Json -Compress";
  const r = await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", ps]);
  let list = [];
  if (r.ok && r.stdout.trim()) {
    try {
      const j = JSON.parse(r.stdout.trim().replace(/^\uFEFF/, ""));
      list = (Array.isArray(j) ? j : [j]).filter((x) => x && x.Name && x.AppID)
        .map((x) => ({ name: String(x.Name), launch: { file: "explorer.exe", args: [`shell:AppsFolder\\${x.AppID}`] } }));
    } catch (e) { log.warn(`Couldn't read the app list: ${e.message}`); }
  }
  if (!list.length) list = windowsShortcuts(); // older Windows without Get-StartApps
  const have = new Set(list.map((a) => normalizeName(a.name)));
  return [...list, ...WINDOWS_SPECIAL.filter((s) => !have.has(normalizeName(s.name)))];
}

function windowsShortcuts() {
  const roots = [
    path.join(process.env.ProgramData || "C:\\ProgramData", "Microsoft", "Windows", "Start Menu", "Programs"),
    path.join(process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"), "Microsoft", "Windows", "Start Menu", "Programs"),
  ];
  const out = [];
  const walk = (dir, depth) => {
    if (depth > 3) return;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, depth + 1);
      else if (/\.lnk$/i.test(e.name)) out.push({ name: e.name.replace(/\.lnk$/i, ""), launch: { file: "explorer.exe", args: [p] } });
    }
  };
  roots.forEach((r) => walk(r, 0));
  return out;
}

function macApps() {
  const dirs = ["/Applications", "/System/Applications", "/System/Applications/Utilities", path.join(os.homedir(), "Applications")];
  const out = [];
  for (const d of dirs) {
    let entries = [];
    try { entries = fs.readdirSync(d); } catch { continue; }
    for (const e of entries) if (e.endsWith(".app")) out.push({ name: e.replace(/\.app$/, ""), launch: { file: "open", args: ["-a", path.join(d, e)] } });
  }
  return out;
}

/** A .desktop Exec= line → { file, args } (field codes like %U removed, quotes respected, no shell). */
export function parseExec(line) {
  const parts = [];
  let cur = "", q = false, had = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === "\\" && i + 1 < line.length) { cur += line[++i]; had = true; continue; }
    if (c === '"') { q = !q; had = true; continue; }
    if (!q && /\s/.test(c)) { if (had || cur) parts.push(cur); cur = ""; had = false; continue; }
    cur += c; had = true;
  }
  if (had || cur) parts.push(cur);
  const args = parts.filter((p) => !/^%[fFuUdDnNickvm]$/.test(p)).map((p) => p.replace(/%%/g, "%"));
  if (!args.length || /^(sh|bash|zsh|env)$/.test(path.basename(args[0])) && args.includes("-c")) return null; // shell wrappers aren't launched
  return { file: args[0], args: args.slice(1) };
}

function linuxApps() {
  const dirs = ["/usr/share/applications", "/usr/local/share/applications", path.join(os.homedir(), ".local/share/applications"), "/var/lib/flatpak/exports/share/applications"];
  const out = [];
  for (const d of dirs) {
    let entries = [];
    try { entries = fs.readdirSync(d); } catch { continue; }
    for (const e of entries) {
      if (!e.endsWith(".desktop")) continue;
      let txt = "";
      try { txt = fs.readFileSync(path.join(d, e), "utf8"); } catch { continue; }
      if (/^NoDisplay=true/m.test(txt) || /^Hidden=true/m.test(txt) || /^Terminal=true/m.test(txt) || /^Type=(?!Application)/m.test(txt)) continue;
      const entry = txt.split(/^\[/m).find((sec) => sec.startsWith("Desktop Entry]")) ?? txt;
      const name = entry.match(/^Name=(.+)$/m)?.[1]?.trim();
      const exec = parseExec(entry.match(/^Exec=(.+)$/m)?.[1] ?? "");
      if (name && exec) out.push({ name, launch: exec });
    }
  }
  return out;
}

let cache = { at: 0, apps: [] };
const TTL = 10 * 60_000;
let reading = null;

async function readApps() {
  reading ??= (async () => {
    const apps = process.platform === "win32" ? await windowsApps() : process.platform === "darwin" ? macApps() : linuxApps();
    const seen = new Set();
    const uniq = apps.filter((a) => { const k = normalizeName(a.name); if (!k || seen.has(k)) return false; seen.add(k); return true; });
    cache = { at: Date.now(), apps: uniq };
    return uniq;
  })().finally(() => { reading = null; });
  return reading;
}

/**
 * Installed apps. Opening an app never waits for the (slow) Start-menu scan
 * once a list exists: an older list is used at once and refreshed in the
 * background. `fresh` waits for a new read (e.g. after a miss).
 */
export async function listApps({ fresh = false } = {}) {
  if (!fresh && cache.apps.length) {
    if (Date.now() - cache.at > TTL) void readApps().catch(() => {});
    return cache.apps;
  }
  return readApps();
}

/** Read the app list now (at start-up), so the first "open …" is instant. */
export function warmApps() { if (appsEnabled()) void readApps().catch(() => {}); }

/* ---------------- launching ---------------- */

function launch(app) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (r) => { if (!done) { done = true; resolve(r); } };
    try {
      // explorer.exe exits with code 1 even when the app launched — only a spawn error is a failure
      const child = spawn(app.launch.file, app.launch.args, { detached: true, stdio: "ignore", windowsHide: false });
      child.on("error", (e) => finish({ ok: false, error: e.message }));
      child.on("spawn", () => finish({ ok: true }));
      child.unref();
      setTimeout(() => finish({ ok: true }), 400);
    } catch (e) { finish({ ok: false, error: e.message }); }
  });
}

/**
 * Your own names for things: "crm" → "Business Analyzer" by default.
 * ULTRON_APP_ALIASES="crm=Business Analyzer; books=Tally" adds or changes them. Pure (tested).
 */
export function userAlias(name, env = process.env) {
  const map = { crm: "Business Analyzer", "my crm": "Business Analyzer", "the crm": "Business Analyzer" };
  for (const pair of String(env.ULTRON_APP_ALIASES || "").split(/[;\n]/)) {
    const [k, v] = pair.split("=").map((x) => x?.trim());
    if (k && v) map[k.toLowerCase()] = v;
  }
  return map[String(name || "").trim().toLowerCase()] ?? null;
}

/** Bookmarks in Chrome and Edge (all profiles): [{ name, url, browser }]. */
export function browserBookmarks(home = os.homedir(), local = process.env.LOCALAPPDATA || path.join(home, "AppData", "Local")) {
  const roots = process.platform === "win32"
    ? [["chrome", path.join(local, "Google", "Chrome", "User Data")], ["edge", path.join(local, "Microsoft", "Edge", "User Data")]]
    : process.platform === "darwin"
      ? [["chrome", path.join(home, "Library", "Application Support", "Google", "Chrome")], ["edge", path.join(home, "Library", "Application Support", "Microsoft Edge")]]
      : [["chrome", path.join(home, ".config", "google-chrome")], ["edge", path.join(home, ".config", "microsoft-edge")]];
  const out = [];
  const walk = (n, browser) => {
    if (!n || typeof n !== "object") return;
    if (n.type === "url" && n.name && n.url) out.push({ name: String(n.name), url: String(n.url), browser });
    for (const c of n.children ?? []) walk(c, browser);
  };
  for (const [browser, root] of roots) {
    let profiles = [];
    try { profiles = fs.readdirSync(root).filter((d) => d === "Default" || /^Profile \d+$/.test(d)); } catch { continue; }
    for (const p of profiles) {
      try { const j = JSON.parse(fs.readFileSync(path.join(root, p, "Bookmarks"), "utf8")); for (const r of Object.values(j.roots ?? {})) walk(r, browser); } catch { /* no bookmarks */ }
    }
  }
  return out;
}

/** Open a link in a specific browser (Chrome / Edge); falls back to the default browser. */
async function openInBrowser(url, browser) {
  if (process.platform === "win32") {
    const r = await launch({ launch: { file: "cmd.exe", args: ["/c", "start", "", browser === "edge" ? "msedge" : "chrome", url] } });
    if (r.ok) return r;
  }
  return launch({ launch: process.platform === "win32" ? { file: "rundll32.exe", args: ["url.dll,FileProtocolHandler", url] } : process.platform === "darwin" ? { file: "open", args: [url] } : { file: "xdg-open", args: [url] } });
}

/** Open an installed app by (spoken) name. Resolves { ok, message, app?, suggestions? }. */
export async function openApp(name) {
  if (!appsEnabled()) return { ok: false, message: "Opening apps is turned off on this computer (ULTRON_APPS=off)." };
  const q = (userAlias(name) ?? String(name || "").trim()).slice(0, 80);
  if (!q) return { ok: false, message: "Which app should I open?" };
  let apps = await listApps();
  let hit = findApp(q, apps);
  // just installed? re-read the list — but not on every miss (reading the Start menu takes seconds on Windows)
  if (!hit.app && Date.now() - cache.at > 2 * 60_000) { apps = await listApps({ fresh: true }); hit = findApp(q, apps); }
  if (!hit.app) {
    // a Chrome / Edge shortcut (bookmark) by that name — e.g. "Business Analyzer"
    const marks = browserBookmarks().map((b) => ({ ...b, s: matchScore(q, b.name) })).filter((b) => b.s >= 62 && safeWebUrl(b.url)).sort((a, b) => b.s - a.s);
    if (marks.length) {
      const m = marks[0];
      const r = await openInBrowser(safeWebUrl(m.url), m.browser);
      if (r.ok) { log.info(`Opened the ${m.browser} shortcut "${m.name}" (asked for "${name}").`); return { ok: true, message: `Opening ${m.name}.`, app: m.name }; }
    }
    return { ok: false, notFound: true, message: `I couldn't find "${q}" installed on this computer.`, suggestions: hit.suggestions };
  }
  const r = await launch(hit.app);
  if (!r.ok) return { ok: false, message: `${hit.app.name} didn't start: ${r.error}.`, app: hit.app.name };
  log.info(`Opened ${hit.app.name} (asked for "${q}").`);
  return { ok: true, message: `Opening ${hit.app.name}.`, app: hit.app.name };
}

/* ---------------- web links ---------------- */

/** Only plain web addresses: http(s), no credentials, sane length. Null otherwise. */
export function safeWebUrl(raw) {
  const s = String(raw || "").trim();
  if (!s || s.length > 2048 || /[\s\u0000-\u001f\u007f]/.test(s)) return null;
  let u;
  try { u = new URL(s); } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.username || u.password || !u.hostname) return null;
  return u.href;
}

/**
 * Open a web link in this computer's default browser (a new tab in the window
 * you already have). Used when the browser's pop-up blocker stops the JARVIS
 * page from opening it itself — e.g. a voice command, which isn't a click.
 * No shell: the URL is one argument to the system's own URL opener.
 */
export async function openUrl(raw, browser) {
  if (!appsEnabled()) return { ok: false, message: "Opening things on this computer is turned off (ULTRON_APPS=off)." };
  const url = safeWebUrl(raw);
  if (!url) return { ok: false, message: "That isn't a web address I can open." };
  if (browser === "chrome" || browser === "edge") {
    const r = await openInBrowser(url, browser);
    if (r.ok) { log.info(`Opened ${new URL(url).host} in ${browser}.`); return { ok: true, message: `Opening it in ${browser === "edge" ? "Edge" : "Chrome"}.`, url }; }
  }
  const launchCmd = process.platform === "win32" ? { file: "rundll32.exe", args: ["url.dll,FileProtocolHandler", url] }
    : process.platform === "darwin" ? { file: "open", args: [url] }
    : { file: "xdg-open", args: [url] };
  const r = await launch({ launch: launchCmd });
  if (!r.ok) return { ok: false, message: `Your browser didn't open: ${r.error}.` };
  log.info(`Opened ${new URL(url).host} in the default browser.`);
  return { ok: true, message: "Opening it in your browser.", url };
}
