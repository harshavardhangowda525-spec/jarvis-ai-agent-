#!/usr/bin/env node
/**
 * The Codex bridge: OpenAI's Codex CLI on this PC, signed in with your ChatGPT plan — JARVIS's brain after
 * Claude and Google. Each request = one `codex exec` run in an empty folder, read-only sandbox, never asking
 * to run anything: Codex thinks and asks for JARVIS's tools in its JSON answer; JARVIS runs them.
 *
 * Started by `npm run local` when `codex` is installed (npm i -g @openai/codex, then `codex login`).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { BridgeError, buildRequest } from "./src/claude-protocol.mjs";
import { jsonInstructions, serveBridge, toolsFromText } from "./google-bridge.mjs";

const read = (n) => (process.env[n] ?? "").trim();
const MODEL = read("CODEX_MODEL"); // blank = Codex's own default for your plan
const EFFORT = read("CODEX_REASONING") || "medium";
const PORT = Number(read("CODEX_BRIDGE_PORT") || 11514);
const TIMEOUT_MS = Math.max(30_000, Number(read("CODEX_TIMEOUT_MS")) || 240_000);
const MAX_PARALLEL = Math.max(1, Number(read("CODEX_MAX_PARALLEL")) || 2);
const WORKDIR = path.join(os.tmpdir(), "jarvis-codex-bridge");

/** The command line (the conversation goes on stdin, the answer to a file). Pure (tested). */
export function codexArgs(outFile, model = "", effort = "") {
  const m = /^[\w.-]{2,60}$/.test(model) ? ["-m", model] : [];
  // CODEX_REASONING: low / medium / high (how hard the model thinks); blank = Codex's default
  const e = /^(minimal|low|medium|high|xhigh)$/i.test(effort) ? ["-c", `model_reasoning_effort=${effort.toLowerCase()}`] : [];
  return ["exec", ...m, ...e, "--skip-git-repo-check", "-s", "read-only", "--color", "never", "--output-last-message", outFile, "-"];
}

/** Codex's final answer (or its error output) → { text, toolCalls }, 429 on a plan limit. Pure (tested). */
export function parseCodex(answer, stderr, toolNames) {
  const text = String(answer ?? "").trim();
  if (!text) {
    const msg = String(stderr ?? "").trim().split("\n").filter(Boolean).slice(-3).join(" ") || "Codex gave no answer.";
    if (/usage limit|rate.?limit|quota|429|too many requests|limit reached/i.test(msg)) throw new BridgeError(429, `Codex: ${msg}`.slice(0, 300));
    if (/log ?in|auth|unauthori[sz]ed|401|sign ?in/i.test(msg)) throw new BridgeError(401, `Codex isn't signed in on this PC: ${msg}`.slice(0, 300));
    throw new BridgeError(502, `Codex: ${msg}`.slice(0, 300));
  }
  return toolsFromText(text, toolNames);
}

function runCodex(input, signal) {
  return new Promise((resolve, reject) => {
    const outFile = path.join(WORKDIR, `answer-${crypto.randomBytes(6).toString("hex")}.txt`);
    const child = spawn("codex", codexArgs(outFile, MODEL, EFFORT), { cwd: WORKDIR, windowsHide: true, shell: process.platform === "win32", env: { ...process.env, NO_COLOR: "1" } });
    let err = "";
    const timer = setTimeout(() => { child.kill(); reject(new BridgeError(504, `Codex took longer than ${Math.round(TIMEOUT_MS / 1000)}s.`)); }, TIMEOUT_MS);
    const abort = () => child.kill();
    signal?.addEventListener("abort", abort);
    child.stdout.on("data", () => {}); // progress — the answer is in outFile
    child.stderr.on("data", (b) => { err += b; });
    child.on("error", (e) => { clearTimeout(timer); reject(new BridgeError(500, `Couldn't start Codex: ${e.message}`)); });
    child.on("close", () => {
      clearTimeout(timer); signal?.removeEventListener("abort", abort);
      let answer = "";
      try { answer = fs.readFileSync(outFile, "utf8"); } catch { /* no answer */ }
      fs.rm(outFile, { force: true }, () => {});
      resolve({ answer, err });
    });
    child.stdin.end(input);
  });
}

let running = 0;
const waiting = [];
import { laneCanRun } from "./claude-lanes.mjs";
const slot = (build = false) => new Promise((r) => { if (laneCanRun(running, MAX_PARALLEL, build)) { running++; r(); } else if (build) waiting.push({ r, build }); else waiting.unshift({ r, build }); });
const release = () => {
  running--;
  const i = waiting.findIndex((q) => laneCanRun(running, MAX_PARALLEL, q.build));
  if (i >= 0) { const [q] = waiting.splice(i, 1); running++; q.r(); }
};

async function think(body, signal) {
  const { system, prompt, toolNames } = buildRequest(body);
  // Codex has no separate system prompt: JARVIS's instructions go first, plainly marked
  const input = `# Your instructions (follow them exactly; do not run commands or edit files — just answer)\n${system || "You are a helpful assistant."}\n\n# The conversation\n${prompt}${jsonInstructions(toolNames)}`;
  await slot(body?.__lane === "build");
  try { const { answer, err } = await runCodex(input, signal); return parseCodex(answer, err, toolNames); }
  finally { release(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const KEY = read("CODEX_BRIDGE_KEY");
  if (!KEY) { console.error("✗ CODEX_BRIDGE_KEY missing (npm run local sets it)."); process.exit(1); }
  const ver = spawnSync("codex", ["--version"], { encoding: "utf8", windowsHide: true, shell: process.platform === "win32" });
  if (ver.status !== 0) { console.error("✗ Codex CLI isn't installed. Install it with:  npm install -g @openai/codex   then run  codex login  (sign in with ChatGPT)."); process.exit(1); }
  fs.mkdirSync(WORKDIR, { recursive: true });
  serveBridge({ key: KEY, kind: "codex", label: "Codex", model: MODEL || "codex", think, busy: () => running })
    .listen(PORT, "127.0.0.1", () => console.log(`  Codex bridge ready at http://127.0.0.1:${PORT} (${ver.stdout.trim()}${MODEL ? `, model ${MODEL}` : ""})`));
}
