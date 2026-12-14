#!/usr/bin/env node
/**
 * The Google bridge: your Google AI plan (the one Antigravity uses) as a brain for JARVIS — the backup
 * when Claude on this PC hits its limit. Antigravity itself is an editor with no way for apps to ask it
 * things, so this runs Google's Gemini CLI (`gemini`), signed in with the SAME Google account, on
 * 127.0.0.1 behind a secret key. Each request = one `gemini -p` run in an empty folder with its own
 * tools switched off: Gemini thinks and asks for JARVIS's tools; JARVIS runs them (like the Claude bridge).
 *
 * Started by `npm run local` when the `gemini` command is installed (npm i -g @google/gemini-cli, then
 * run `gemini` once and choose "Login with Google").
 */
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import { lowPriority } from "./priority.mjs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { BridgeError, buildRequest, toChunks, toCompletion } from "./src/claude-protocol.mjs";

const read = (n) => (process.env[n] ?? "").trim();
const MODEL = read("GOOGLE_CLI_MODEL"); // blank = the CLI's own best model for your plan
const PORT = Number(read("GOOGLE_BRIDGE_PORT") || 11512);
const TIMEOUT_MS = Math.max(30_000, Number(read("GOOGLE_TIMEOUT_MS")) || 240_000);
const MAX_PARALLEL = Math.max(1, Number(read("GOOGLE_MAX_PARALLEL")) || 2);
const WORKDIR = path.join(os.tmpdir(), "jarvis-google-bridge");

// Gemini CLI's own tools: none of them may run (it must never touch files or run commands)
const CLI_TOOLS = ["run_shell_command", "write_file", "replace", "edit", "read_file", "read_many_files", "list_directory", "glob", "search_file_content", "web_fetch", "google_web_search", "save_memory", "write_todos"];

/** The command line for one answer (no user text in it — that goes on stdin). Pure (tested). */
export function geminiArgs(model = "") {
  const m = /^[\w.-]{3,60}$/.test(model) ? ["-m", model] : [];
  return [...m, "--output-format", "json", "-p", "Answer the conversation above, following your instructions."];
}

/** What to append to the prompt so Gemini answers in the JSON JARVIS reads. Pure (tested). */
export function jsonInstructions(toolNames) {
  if (!toolNames.length) return "";
  return `\n\n[Reply with ONLY one JSON object, no prose around it, no code fence: {"reply": "<your answer to the user, or empty while you use tools>", "tool_calls": [{"name": "<one of: ${toolNames.join(", ")}>", "arguments": { ... }}]}. Use "tool_calls": [] when you're done.]`;
}

export const firstJson = (s) => {
  const t = String(s ?? "").replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, "");
  const i = t.indexOf("{");
  if (i < 0) return null;
  for (let j = t.lastIndexOf("}"); j > i; j = t.lastIndexOf("}", j - 1)) {
    try { return JSON.parse(t.slice(i, j + 1)); } catch { /* shorter */ }
  }
  return null;
};

/** Gemini CLI's output → { text, toolCalls }, or a BridgeError (429 for a plan limit, so JARVIS moves on). Pure (tested). */
export function parseGemini(stdout, stderr, toolNames) {
  const out = firstJson(stdout);
  const errMsg = String(out?.error?.message ?? (out ? "" : stderr) ?? "").trim();
  const text = typeof out?.response === "string" ? out.response : out ? "" : String(stdout ?? "").trim();
  if (!text.trim()) {
    const msg = errMsg || String(stderr || "").trim() || "Gemini gave no answer.";
    if (/quota|rate.?limit|resource.?exhausted|429|limit reached|too many requests/i.test(msg)) throw new BridgeError(429, `Google: ${msg}`.slice(0, 300));
    if (/log ?in|auth|credential|sign ?in|unauthenticated|401/i.test(msg)) throw new BridgeError(401, `Gemini CLI isn't signed in on this PC: ${msg}`.slice(0, 300));
    throw new BridgeError(502, `Google: ${msg}`.slice(0, 300));
  }
  return toolsFromText(text, toolNames);
}

/** A CLI's final text → { text, toolCalls } (the JSON answer when tools were offered). Pure (tested). */
export function toolsFromText(text, toolNames) {
  if (!toolNames.length) return { text, toolCalls: [] };
  const ans = firstJson(text);
  if (!ans || typeof ans !== "object") return { text, toolCalls: [] };
  const toolCalls = (Array.isArray(ans.tool_calls) ? ans.tool_calls : [])
    .filter((c) => c && toolNames.includes(c.name))
    .map((c, i) => ({ id: `call_${Date.now().toString(36)}_${i}`, name: c.name, arguments: JSON.stringify(c.arguments && typeof c.arguments === "object" ? c.arguments : {}) }));
  return { text: String(ans.reply ?? ""), toolCalls };
}

function runGemini(input, systemFile, signal) {
  return new Promise((resolve, reject) => {
    const child = spawn("gemini", geminiArgs(MODEL), {
      cwd: WORKDIR, windowsHide: true, shell: process.platform === "win32", // gemini is an npm .cmd on Windows; the args hold no user text
      env: { ...process.env, GEMINI_SYSTEM_MD: systemFile, NO_COLOR: "1" },
    });
    let out = "", err = "";
    const timer = setTimeout(() => { child.kill(); reject(new BridgeError(504, `Gemini took longer than ${Math.round(TIMEOUT_MS / 1000)}s.`)); }, TIMEOUT_MS);
    const abort = () => child.kill();
    signal?.addEventListener("abort", abort);
    child.stdout.on("data", (b) => { out += b; });
    child.stderr.on("data", (b) => { err += b; });
    child.on("error", (e) => { clearTimeout(timer); reject(new BridgeError(500, `Couldn't start Gemini CLI: ${e.message}`)); });
    child.on("close", () => { clearTimeout(timer); signal?.removeEventListener("abort", abort); resolve({ out, err }); });
    child.stdin.end(input);
  });
}

let running = 0;
const waiting = [];
const slot = () => new Promise((r) => { if (running < MAX_PARALLEL) { running++; r(); } else waiting.push(r); });
const release = () => { const n = waiting.shift(); if (n) n(); else running--; };

async function think(body, signal) {
  const { system, prompt, toolNames } = buildRequest(body);
  const sysFile = path.join(WORKDIR, `system-${crypto.randomBytes(6).toString("hex")}.md`);
  fs.writeFileSync(sysFile, system || "You are a helpful assistant.");
  await slot();
  try {
    const { out, err } = await runGemini(prompt + jsonInstructions(toolNames), sysFile, signal);
    return parseGemini(out, err, toolNames);
  } finally { release(); fs.rm(sysFile, { force: true }, () => {}); }
}

const readBody = (req) => new Promise((resolve, reject) => { const p = []; req.on("data", (c) => p.push(c)); req.on("end", () => resolve(Buffer.concat(p).toString("utf8"))); req.on("error", reject); });

/** The local chat endpoint JARVIS talks to (same format as every brain). */
export function serveBridge({ key: KEY, kind, label, model, think, busy, extra = null }) {
  lowPriority();
  const keyOk = (h) => { const a = Buffer.from(String(h || "").replace(/^Bearer\s+/i, "")), b = Buffer.from(KEY); return a.length === b.length && crypto.timingSafeEqual(a, b); };
  return http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://bridge");
    const json = (code, body) => { if (!res.headersSent) { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); } else res.end(); };
    if (url.pathname === "/health") return json(200, { ok: true, kind, model: model || "default", busy: busy() });
    // a bridge's own extra routes (Codex: /v1/images), behind the same key
    if (extra && req.method === "POST" && url.pathname !== "/v1/chat/completions") {
      if (!keyOk(req.headers.authorization)) return json(401, { error: { message: "Invalid bridge key" } });
      let b; try { b = JSON.parse(await readBody(req)); } catch { return json(400, { error: { message: "Invalid JSON body" } }); }
      try { const out = await extra(url.pathname, b); if (out) return json(200, out); } catch (e) { return json(e instanceof BridgeError ? e.status : 500, { error: { message: e.message } }); }
    }
    if (url.pathname !== "/v1/chat/completions" || req.method !== "POST") return json(404, { error: { message: "Not found" } });
    if (!keyOk(req.headers.authorization)) return json(401, { error: { message: "Invalid bridge key" } });
    let body;
    try { body = JSON.parse(await readBody(req)); } catch { return json(400, { error: { message: "Invalid JSON body" } }); }
    body.__lane = String(req.headers["x-jarvis-lane"] ?? "");
    const ac = new AbortController();
    res.on("close", () => { if (!res.writableFinished) ac.abort(); });
    const t0 = Date.now();
    try {
      const r = await think(body, ac.signal);
      console.log(`  ${new Date().toLocaleTimeString()}  ✓ ${label} answered in ${((Date.now() - t0) / 1000).toFixed(1)}s${r.toolCalls.length ? ` — calls ${r.toolCalls.map((c) => c.name).join(", ")}` : ""}`);
      const name = model || kind;
      if (body.stream) {
        res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
        for (const c of toChunks(name, r)) res.write(`data: ${JSON.stringify(c)}\n\n`);
        res.write("data: [DONE]\n\n"); res.end();
      } else json(200, toCompletion(name, r));
    } catch (e) {
      const status = e instanceof BridgeError ? e.status : 500;
      console.log(`  ${new Date().toLocaleTimeString()}  ✗ ${e.message}`);
      json(status, { error: { message: e.message } });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const KEY = read("GOOGLE_BRIDGE_KEY");
  if (!KEY) { console.error("✗ GOOGLE_BRIDGE_KEY missing (npm run local sets it)."); process.exit(1); }
  const ver = spawnSync("gemini", ["--version"], { encoding: "utf8", windowsHide: true, shell: process.platform === "win32" });
  if (ver.status !== 0) { console.error("✗ Gemini CLI isn't installed. Install it with:  npm install -g @google/gemini-cli   then run  gemini  once and pick \"Login with Google\" (the account with your Antigravity / Google AI plan)."); process.exit(1); }
  fs.mkdirSync(path.join(WORKDIR, ".gemini"), { recursive: true });
  fs.writeFileSync(path.join(WORKDIR, ".gemini", "settings.json"), JSON.stringify({ excludeTools: CLI_TOOLS, tools: { exclude: CLI_TOOLS } }, null, 1));
  serveBridge({ key: KEY, kind: "google", label: "Google", model: MODEL || "gemini", think, busy: () => running }).listen(PORT, "127.0.0.1", () => console.log(`  Google bridge ready at http://127.0.0.1:${PORT} (Gemini CLI ${ver.stdout.trim()}${MODEL ? `, model ${MODEL}` : ""})`));
}
void fileURLToPath;
