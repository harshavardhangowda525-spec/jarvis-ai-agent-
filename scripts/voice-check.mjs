#!/usr/bin/env node
/**
 * npm run voice-check: is VoiceStudio ready to be JARVIS's voice? Asks it directly, says what's wrong
 * in plain words, and saves the line it spoke to voice-check.wav so you can hear it. Prints no keys.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const env = {};
try {
  for (const l of fs.readFileSync(path.join(ROOT, ".env.local"), "utf8").split(/\r?\n/)) {
    const m = l.match(/^\s*(VOICESTUDIO_[A-Z_]+)\s*=\s*(.*)$/); if (m) env[m[1]] = m[2].trim().replace(/^(['"])(.*)\1$/, "$2");
  }
} catch { console.log("✗ No .env.local in " + ROOT); process.exit(1); }

const voice = env.VOICESTUDIO_VOICE;
const url = (env.VOICESTUDIO_URL || "http://127.0.0.1:3900").replace(/\/+$/, "").replace(/\/\/localhost(?=[:/]|$)/i, "//127.0.0.1");
const model = env.VOICESTUDIO_MODEL || "tts-1";
const head = env.VOICESTUDIO_API_KEY ? { Authorization: `Bearer ${env.VOICESTUDIO_API_KEY}` } : {};
if (!voice) { console.log("✗ VOICESTUDIO_VOICE isn't in .env.local — run: npm run set-key -- VOICESTUDIO_VOICE \"Jarvis\""); process.exit(1); }
console.log(`Voice "${voice}" · VoiceStudio at ${url} · engine ${model === "tts-1" ? "(the one active in the app)" : model}`);

try {
  const r = await fetch(`${url}/v1/models`, { headers: head, signal: AbortSignal.timeout(8000) });
  console.log(r.ok ? "✓ VoiceStudio is running" : `✗ VoiceStudio answered ${r.status}`);
} catch {
  console.log("✗ VoiceStudio isn't running — open the VoiceStudio app (and keep it open), then try again.");
  process.exit(1);
}
try {
  const r = await fetch(`${url}/v1/voices`, { headers: head, signal: AbortSignal.timeout(8000) });
  if (r.ok) {
    const j = await r.json(); const list = (j.data ?? j.voices ?? j ?? []);
    const names = Array.isArray(list) ? list.map((v) => v.name ?? v.id ?? v.voice_id).filter(Boolean) : [];
    if (names.length) console.log(`  voices in VoiceStudio: ${names.slice(0, 15).join(", ")}`);
    if (names.length && !names.some((n) => String(n).trim().toLowerCase() === voice.toLowerCase())) console.log(`✗ No voice named "${voice}" — rename yours in VoiceStudio to exactly that, or set VOICESTUDIO_VOICE to one of the names above.`);
  }
} catch { /* not every version lists voices */ }

console.log("… making a test line (the first one can take a minute while the model loads)");
const t = Date.now();
try {
  const r = await fetch(`${url}/v1/audio/speech`, { method: "POST", headers: { "Content-Type": "application/json", ...head }, body: JSON.stringify({ model, voice, input: "Hello boss. JARVIS here, speaking in my new voice.", response_format: "wav" }), signal: AbortSignal.timeout(180_000) });
  if (!r.ok) {
    const j = await r.json().catch(() => null);
    console.log(`✗ VoiceStudio said ${r.status}: ${j?.error?.message ?? "error"}`);
    process.exit(1);
  }
  const out = path.join(ROOT, "voice-check.wav");
  fs.writeFileSync(out, Buffer.from(await r.arrayBuffer()));
  const secs = Math.round((Date.now() - t) / 1000);
  console.log(`✓ It works — took ${secs}s. Listen: ${out}`);
  if (secs > 60) console.log("  That's slow: JARVIS waits up to 75s a line, then uses the old voice. A smaller/faster engine in VoiceStudio helps.");
  console.log("  Now restart JARVIS (start-jarvis.cmd); its window shows [tts] speaking with VoiceStudio's voice.");
} catch (e) { console.log(`✗ No answer in 3 minutes (${e.message}) — the engine may still be downloading in VoiceStudio.`); process.exit(1); }
