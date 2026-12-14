#!/usr/bin/env node
/**
 * `npm run claude` — makes the Claude app on THIS PC (Claude Code, signed in
 * with your Claude plan — no API key) the brain for JARVIS and its agents.
 *
 *   1. Checks the `claude` command is installed and signed in.
 *   2. Starts a gateway on 127.0.0.1 that speaks the same chat API JARVIS uses
 *      for every brain, and REQUIRES a secret key on every request.
 *   3. Each request runs `claude -p` once with Claude's own tools switched off:
 *      Claude thinks and decides which of JARVIS's tools to call; JARVIS runs
 *      them, exactly as with Groq/Gemini.
 *   4. Opens a free Cloudflare tunnel and tells your online JARVIS its address
 *      every 2 minutes (like `npm run brain`). With `npm run local` it serves
 *      127.0.0.1 only.
 *
 * Usage counts against your Claude plan's limits. When a limit is reached (or
 * the PC is off) JARVIS uses the next brain in its list (e.g. Groq, Gemini).
 */
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import { lowPriority } from "./priority.mjs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loadEnv } from "./src/loadenv.mjs";
import { startTunnel, waitReachable, stopTunnel } from "./src/tunnel.mjs";
import { BridgeError, buildRequest, claudeArgs, parseResult, shimTarget, stdinFor, streamLine, toChunks, toCompletion, triedDirectToolCall } from "./src/claude-protocol.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
loadEnv(path.resolve(__dirname, ".env"));
const read = (n) => (process.env[n] ?? "").trim();

const MODEL = read("CLAUDE_MODEL") || "sonnet"; // sonnet | opus | haiku | a full model name
// a request may ask for another Claude model (screen reading uses the fast haiku); anything else → MODEL
const modelFor = (m) => (/^(haiku|sonnet|opus)$|^claude-[a-z0-9.-]+$/i.test(String(m ?? "")) ? String(m) : MODEL);
const PORT = Number(read("CLAUDE_BRIDGE_PORT") || 11510);
const JARVIS = read("JARVIS_URL").replace(/\/+$/, "");
const FIXED_URL = read("CLAUDE_BRIDGE_PUBLIC_URL").replace(/\/+$/, "");
const LOCAL_ONLY = read("CLAUDE_BRIDGE_LOCAL_ONLY") === "1";
const MAX_PARALLEL = Math.max(1, Number(read("CLAUDE_MAX_PARALLEL")) || 2);
const TIMEOUT_MS = Math.max(30_000, Number(read("CLAUDE_TIMEOUT_MS")) || 290_000);
const STREAM_MAX_MS = Math.max(TIMEOUT_MS, Number(read("CLAUDE_STREAM_MAX_MS")) || 20 * 60_000);
const KEY_FILE = path.resolve(__dirname, ".claude-bridge-key");
// CLAUDE_BRIDGE_DEBUG_DIR=folder → save each request and Claude's raw answer there (troubleshooting only)
const DEBUG_DIR = read("CLAUDE_BRIDGE_DEBUG_DIR");
const HEARTBEAT_MS = 120_000;
// an empty folder: Claude never sees your files or a CLAUDE.md
const WORKDIR = path.join(os.tmpdir(), "jarvis-claude-bridge");

const say = (...a) => console.log(...a);
const die = (msg) => { console.error(`\n✗ ${msg}\n`); process.exit(1); };

// ---- shared secret --------------------------------------------------------
function loadKey() {
  const fromEnv = read("CLAUDE_BRIDGE_KEY");
  if (fromEnv) return { key: fromEnv, fresh: false };
  try { const k = fs.readFileSync(KEY_FILE, "utf8").trim(); if (k) return { key: k, fresh: false }; } catch { /* first run */ }
  const k = `claude_${crypto.randomBytes(24).toString("base64url")}`;
  fs.writeFileSync(KEY_FILE, k, { mode: 0o600 });
  return { key: k, fresh: true };
}
const { key: KEY, fresh: FRESH_KEY } = loadKey();
const keyMatches = (header) => {
  const got = Buffer.from(String(header || "").replace(/^Bearer\s+/i, ""));
  const want = Buffer.from(KEY);
  return got.length === want.length && crypto.timingSafeEqual(got, want);
};

// ---- finding the claude command -------------------------------------------
/**
 * How to start Claude without a shell (a shell would mangle the JSON schema):
 * the native claude(.exe); or, for an npm install on Windows (a .cmd shim), node
 * with the package's cli.js.
 */
/**
 * Where Windows installs of Claude Code usually live, when `where claude` can't
 * see them (PATH not refreshed, or installed by the Claude desktop app):
 * the native installer, winget, and the copy the desktop app downloads.
 */
function knownInstalls() {
  const home = process.env.USERPROFILE ?? os.homedir();
  const appdata = process.env.APPDATA ?? path.join(home, "AppData", "Roaming");
  const local = process.env.LOCALAPPDATA ?? path.join(home, "AppData", "Local");
  const out = [
    path.join(home, ".local", "bin", "claude.exe"),
    path.join(local, "Microsoft", "WinGet", "Links", "claude.exe"),
    path.join(appdata, "npm", "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe"),
  ];
  // versioned folders (newest first): the desktop app's Claude Code, winget packages
  const newest = (dir, pick) => {
    try {
      return fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)
        .sort((a, b) => b.localeCompare(a, undefined, { numeric: true })).map((n) => pick(path.join(dir, n)));
    } catch { return []; }
  };
  out.push(...newest(path.join(appdata, "Claude", "claude-code"), (d) => path.join(d, "claude.exe")));
  out.push(...newest(path.join(local, "AnthropicClaude"), (d) => path.join(d, "resources", "claude-code", "claude.exe")));
  out.push(...newest(path.join(local, "Microsoft", "WinGet", "Packages"), (d) => path.join(d, "claude.exe")).filter((f) => /anthropic/i.test(f)));
  return out;
}

export function resolveClaude() {
  const custom = read("CLAUDE_BIN");
  if (custom) return { cmd: custom, pre: [] };
  if (process.platform !== "win32") return { cmd: "claude", pre: [] };
  const found = spawnSync("where claude", { shell: true, encoding: "utf8" }).stdout?.split(/\r?\n/).map((s) => s.trim()).filter(Boolean) ?? [];
  const exe = found.find((f) => /\.exe$/i.test(f)) ?? knownInstalls().find((f) => fs.existsSync(f));
  if (exe) return { cmd: exe, pre: [] };
  const npmShim = path.join(process.env.APPDATA ?? "", "npm", "claude.cmd");
  if (process.env.APPDATA && fs.existsSync(npmShim) && !found.includes(npmShim)) found.push(npmShim);
  for (const shim of found.filter((f) => /\.cmd$/i.test(f))) {
    // the shim names what it runs (a native claude.exe or cli.js inside the npm package)
    let t = null;
    try { t = shimTarget(fs.readFileSync(shim, "utf8")); } catch { /* unreadable */ }
    const target = t && path.join(path.dirname(shim), t.file);
    if (target && fs.existsSync(target)) return t.node ? { cmd: process.execPath, pre: [target] } : { cmd: target, pre: [] };
    for (const rel of [["bin", "claude.exe"], ["cli.js"]]) {
      const f = path.join(path.dirname(shim), "node_modules", "@anthropic-ai", "claude-code", ...rel);
      if (fs.existsSync(f)) return f.endsWith(".exe") ? { cmd: f, pre: [] } : { cmd: process.execPath, pre: [f] };
    }
  }
  return null;
}
const CLAUDE = resolveClaude();

function runClaude(args, input, signal, onDelta, onThinking) {
  return new Promise((resolve, reject) => {
    const child = spawn(CLAUDE.cmd, [...CLAUDE.pre, ...args], { cwd: WORKDIR, windowsHide: true, env: { ...process.env, CLAUDE_CODE_ENTRYPOINT: "jarvis-bridge" } });
    let out = "", err = "";
    // A streamed answer that keeps writing (a whole website file) may run long: there the limit is
    // TIMEOUT_MS without any new output, up to STREAM_MAX_MS in total. Otherwise TIMEOUT_MS in total.
    const started = Date.now();
    let timer;
    const arm = () => {
      clearTimeout(timer);
      const left = onDelta ? Math.min(TIMEOUT_MS, STREAM_MAX_MS - (Date.now() - started)) : TIMEOUT_MS;
      timer = setTimeout(() => { child.kill(); reject(new BridgeError(504, onDelta && Date.now() - started >= STREAM_MAX_MS ? `Claude was still writing after ${Math.round(STREAM_MAX_MS / 60000)} minutes and was stopped.` : `Claude ${onDelta ? "went quiet for" : "took longer than"} ${Math.round(TIMEOUT_MS / 1000)}s.`)); }, Math.max(1000, left));
    };
    arm();
    const abort = () => child.kill();
    signal?.addEventListener("abort", abort);
    let buf = "", resultLine = "";
    child.stdout.on("data", (b) => {
      if (!onDelta) { out += b; return; }
      arm(); // still writing — keep going
      // streaming: pass each piece of text on as it's written; keep the final result line
      buf += b;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        const r = streamLine(line);
        if (r.delta) onDelta(r.delta);
        else if (r.thinking) onThinking?.();
        else if (r.result) resultLine = r.result;
      }
      out = resultLine;
    });
    child.stderr.on("data", (b) => { err += b; });
    child.on("error", (e) => { clearTimeout(timer); reject(new BridgeError(500, `Couldn't start Claude: ${e.message}`)); });
    child.on("close", (code) => {
      clearTimeout(timer); signal?.removeEventListener("abort", abort);
      if (onDelta && buf.trim()) { const r = streamLine(buf); if (r.result) out = r.result; }
      if (out.trim()) resolve(out);
      else reject(new BridgeError(502, `Claude exited (${code})${err.trim() ? `: ${err.trim().slice(0, 300)}` : ""}`));
    });
    child.stdin.end(input);
  });
}

// ---- one request at a time per slot ----------------------------------------
let running = 0;
const queue = [];
// lanes: ASTON's builds ("x-jarvis-lane: build") use all but ONE slot, so your chat always has one; chat jumps ahead of waiting builds
import { laneCanRun } from "./claude-lanes.mjs";
const slot = (build = false) => new Promise((r) => { if (laneCanRun(running, MAX_PARALLEL, build)) { running++; r(); } else if (build) queue.push({ r, build }); else queue.unshift({ r, build }); });
const release = () => {
  running--;
  const i = queue.findIndex((q) => laneCanRun(running, MAX_PARALLEL, q.build));
  if (i >= 0) { const [q] = queue.splice(i, 1); running++; q.r(); }
};

/** One JARVIS turn → one `claude -p` run → { text, toolCalls }. */
async function think(body, signal, onDelta, onThinking) {
  const model = modelFor(body?.model);
  const { system, prompt, schema, toolNames, images } = buildRequest(body);
  const pics = images.length > 0;
  const live = !!onDelta && !toolNames.length; // tool turns need the whole structured answer first
  const sysFile = path.join(WORKDIR, `system-${crypto.randomBytes(6).toString("hex")}.txt`);
  fs.writeFileSync(sysFile, system || "You are a helpful assistant.");
  await slot(body?.__lane === "build");
  try {
    const stdout = await runClaude(claudeArgs({ model, systemFile: sysFile, schema, stream: live, images: pics }), stdinFor(prompt, images), signal, live ? onDelta : undefined, live ? onThinking : undefined);
    if (DEBUG_DIR) fs.writeFileSync(path.join(DEBUG_DIR, `${Date.now()}.json`), JSON.stringify({ system, prompt, schema, stdout }, null, 1));
    const r = parseResult(stdout, toolNames);
    if (!toolNames.length || !triedDirectToolCall(r)) return r;
    // it tried to call the app's tools itself → once more, with a plain reminder
    say("  (Claude tried to run a tool itself — asking again the right way)");
    const again = await runClaude(claudeArgs({ model, systemFile: sysFile, schema, images: pics }), stdinFor(`${prompt}\n\n[Reminder: you cannot call ${toolNames.slice(0, 6).join(", ")}${toolNames.length > 6 ? "…" : ""} yourself. Request them in tool_calls in your JSON answer; the app runs them.]`, images), signal);
    return parseResult(again, toolNames);
  } finally {
    release();
    fs.rm(sysFile, { force: true }, () => {});
  }
}

function readBody(req, limit = 16 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const parts = [];
    req.on("data", (c) => { size += c.length; if (size > limit) { reject(new Error("too large")); req.destroy(); } else parts.push(c); });
    req.on("end", () => resolve(Buffer.concat(parts).toString("utf8")));
    req.on("error", reject);
  });
}

// ---- gateway ------------------------------------------------------------------
export const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://gateway");
  const json = (code, body) => { if (!res.headersSent) { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); } else res.end(); };
  if (url.pathname === "/health") return json(200, { ok: true, kind: "claude", model: MODEL, busy: running, waiting: queue.length });
  if (url.pathname === "/v1/models") return keyMatches(req.headers.authorization) ? json(200, { object: "list", data: [{ id: MODEL, object: "model" }] }) : json(401, { error: { message: "Invalid bridge key" } });
  if (url.pathname !== "/v1/chat/completions" || req.method !== "POST") return json(404, { error: { message: "Not found" } });
  if (!keyMatches(req.headers.authorization)) return json(401, { error: { message: "Invalid bridge key" } });

  let body;
  try { body = JSON.parse(await readBody(req)); } catch { return json(400, { error: { message: "Invalid JSON body" } }); }
  body.__lane = String(req.headers["x-jarvis-lane"] ?? "");
  const t0 = Date.now();
  const stamp = () => new Date().toLocaleTimeString();
  say(`  ${stamp()}  ← request from JARVIS (${(body.tools ?? []).length} tools${queue.length || running >= MAX_PARALLEL ? `, waiting for a free slot` : ""})`);
  const ac = new AbortController();
  res.on("close", () => { if (!res.writableFinished) ac.abort(); });

  // stream: headers now, keep-alive comments while Claude thinks
  let ping = null;
  if (body.stream) {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", "X-Accel-Buffering": "no" });
    res.write(": thinking\n\n");
    ping = setInterval(() => res.write(": still thinking\n\n"), 5000);
  }
  // a plain (no tools) streamed answer goes out piece by piece as Claude writes it
  let sent = false;
  const base = { id: `claude-${Date.now()}`, object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model: MODEL };
  const onDelta = body.stream && !(body.tools ?? []).length ? (text) => {
    if (!sent) { if (ping) clearInterval(ping); res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: "assistant", content: "" }, finish_reason: null }] })}\n\n`); sent = true; }
    res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { content: text }, finish_reason: null }] })}\n\n`);
  } : undefined;
  // while Claude reasons (no text yet) say so every few seconds — OpenAI-style reasoning_content
  let lastThought = 0;
  const onThinking = onDelta ? () => {
    if (Date.now() - lastThought < 3000) return;
    lastThought = Date.now();
    if (!sent) { if (ping) clearInterval(ping); res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: "assistant", content: "" }, finish_reason: null }] })}\n\n`); sent = true; }
    res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { reasoning_content: "…" }, finish_reason: null }] })}\n\n`);
  } : undefined;
  try {
    const r = await think(body, ac.signal, onDelta, onThinking);
    if (ping) clearInterval(ping);
    if (sent) {
      say(`  ${stamp()}  ✓ answered in ${((Date.now() - t0) / 1000).toFixed(1)}s (streamed)`);
      res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`);
      res.write("data: [DONE]\n\n");
      return res.end();
    }
    say(`  ${stamp()}  ✓ answered in ${((Date.now() - t0) / 1000).toFixed(1)}s${r.toolCalls.length ? ` — calls ${r.toolCalls.map((c) => c.name).join(", ")}` : ""}`);
    if (body.stream) {
      for (const c of toChunks(MODEL, r)) res.write(`data: ${JSON.stringify(c)}\n\n`);
      res.write("data: [DONE]\n\n");
      res.end();
    } else json(200, toCompletion(MODEL, r));
  } catch (e) {
    if (ping) clearInterval(ping);
    const status = e instanceof BridgeError ? e.status : 500;
    const message = e instanceof BridgeError ? e.message : `Bridge error: ${e?.message ?? e}`;
    say(`  ${stamp()}  ✗ ${message}`);
    // a stream already said 200: report the error inside it (JARVIS falls back to the next brain)
    if (body.stream && res.headersSent) { res.write(`data: ${JSON.stringify({ error: { message, code: status } })}\n\n`); res.end(); }
    else json(status, { error: { message } });
  }
});

// ---- registration with JARVIS -------------------------------------------------
async function register(publicUrl) {
  if (!JARVIS) return "no-jarvis";
  try {
    const r = await fetch(`${JARVIS}/api/brain/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${KEY}` },
      body: JSON.stringify({ kind: "claude", url: publicUrl, model: MODEL }),
      signal: AbortSignal.timeout(15_000),
    });
    if (r.ok) return "ok";
    if (r.status === 503) return "key-missing";
    if (r.status === 401) return "key-mismatch";
    if (r.status === 404 || r.status === 400) return "old-deploy";
    return `http-${r.status}`;
  } catch {
    return "unreachable";
  }
}
function explainReg(res) {
  const setKey = `Add this on Vercel → Settings → Environment Variables, then Redeploy:\n    CLAUDE_BRIDGE_KEY=${KEY}`;
  return {
    "ok": "✓ Connected. Agents whose brain list starts with \"claude\" (e.g. JARVIS_PROVIDER=claude,groq,gemini) now think with Claude on this PC.",
    "no-jarvis": "✗ JARVIS_URL isn't set. Add to edith/.env:  JARVIS_URL=https://your-app.vercel.app",
    "key-missing": `✗ JARVIS doesn't have the bridge key yet. ${setKey}`,
    "key-mismatch": `✗ The bridge key on Vercel doesn't match this PC. ${setKey}`,
    "old-deploy": "✗ Your Vercel app is on an older version without the Claude bridge — redeploy the latest code.",
    "unreachable": `✗ Couldn't reach ${JARVIS} — check JARVIS_URL and your internet.`,
  }[res] ?? `✗ JARVIS answered ${res}.`;
}

/** A tiny real request, so a sign-in problem shows up now — not in the middle of a conversation. */
async function selfCheck() {
  try {
    const r = await think({ messages: [{ role: "user", content: "Reply with exactly: ready" }] });
    return { ok: true, text: r.text.trim().slice(0, 40) };
  } catch (e) { return { ok: false, text: e.message }; }
}

// ---- main ---------------------------------------------------------------------
{
  say(`\nJARVIS Claude bridge — model ${MODEL}`);
  if (!CLAUDE) die("Couldn't find Claude Code on this PC (looked on PATH and in the usual install folders). If Claude Code is installed, add CLAUDE_BIN=<full path> to .env.local, using the full path of claude.exe (run `where claude` to see it).\n  Not installed? Install Claude Code (claude.com/claude-code), run `claude` once and sign in with your Claude account, then try again.");
  const ver = spawnSync(CLAUDE.cmd, [...CLAUDE.pre, "--version"], { encoding: "utf8", windowsHide: true });
  if (ver.status !== 0) die(`\`claude --version\` failed${ver.stderr ? `: ${ver.stderr.trim().slice(0, 200)}` : ""}. Reinstall Claude Code, then try again.`);
  say(`  Using ${CLAUDE.pre[0] ?? CLAUDE.cmd}`);
  say(`  Claude Code ${ver.stdout.trim()} · up to ${MAX_PARALLEL} at once · ${Math.round(TIMEOUT_MS / 1000)}s limit per answer`);
  fs.mkdirSync(WORKDIR, { recursive: true });
  say("  Checking you're signed in…");
  const chk = await selfCheck();
  if (!chk.ok) die(`${chk.text}\n  Open a terminal, run \`claude\`, sign in with your Claude account (/login), then try again.`);
  say(`  ✓ Claude answered: "${chk.text}"`);

  lowPriority();
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(PORT, "127.0.0.1", resolve); })
    .catch((e) => die(e.code === "EADDRINUSE" ? `Port ${PORT} is busy — is another "npm run claude" already running?` : e.message));

  if (LOCAL_ONLY) {
    say(`\n  Claude bridge ready at http://127.0.0.1:${PORT} (no tunnel — JARVIS runs on this PC).`);
    process.on("SIGINT", () => process.exit(0));
    process.on("SIGTERM", () => process.exit(0));
  } else {
    let publicUrl = FIXED_URL;
    let tunnel = null;
    if (!publicUrl) {
      say("  Opening a secure tunnel…");
      const t = await startTunnel(PORT, say);
      if (!t.url) die("Couldn't open a Cloudflare tunnel. Install it with:  winget install --id Cloudflare.cloudflared   then run npm run claude again.");
      publicUrl = t.url; tunnel = t.child;
      if (!(await waitReachable(publicUrl))) say("  (tunnel is slow to come up — continuing; JARVIS will retry)");
    }
    const first = await register(publicUrl);
    let lastOk = first === "ok";
    say(`\n  Bridge URL: ${publicUrl}`);
    say(`  ${explainReg(first)}`);
    if (FRESH_KEY && !lastOk) say("  (Your bridge key is saved in edith/.claude-bridge-key — keep it private.)");
    say("\n  Keep this window open. Ctrl+C to stop.\n");
    setInterval(async () => {
      const r = await register(publicUrl);
      if ((r === "ok") !== lastOk) say(`  ${new Date().toLocaleTimeString()}  ${explainReg(r)}`);
      lastOk = r === "ok";
    }, HEARTBEAT_MS);
    const shutdown = async () => {
      say("\n  Stopping — telling JARVIS the Claude bridge is offline…");
      if (JARVIS) {
        await fetch(`${JARVIS}/api/brain/register`, {
          method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${KEY}` },
          body: JSON.stringify({ kind: "claude", url: null }), signal: AbortSignal.timeout(5000),
        }).catch(() => {});
      }
      stopTunnel(tunnel);
      process.exit(0);
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
  }
}
