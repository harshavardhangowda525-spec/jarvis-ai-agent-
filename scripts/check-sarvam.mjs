// Which Sarvam agent + version JARVIS will use for business calls (reads .env.local; never prints keys).
import { readFileSync, existsSync } from "node:fs";
const env = { ...process.env };
for (const f of [".env", ".env.local"]) if (existsSync(f))
  for (const line of readFileSync(f, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
const g = (k) => (env[k] ?? "").trim();
const id = g("SARVAM_ORDER_APP_ID") || g("SARVAM_RESTAURANT_APP_ID") || "Conversatio-a91caafa-adee";
const v = Number(g("SARVAM_ORDER_APP_VERSION") || g("SARVAM_RESTAURANT_APP_VERSION"));
const ver = Number.isSafeInteger(v) && v >= 1 ? v : 4;
console.log(`Business / order calls use: ${id}  version ${ver}`);
for (const k of ["SARVAM_ORDER_APP_ID", "SARVAM_ORDER_APP_VERSION", "SARVAM_RESTAURANT_APP_ID", "SARVAM_RESTAURANT_APP_VERSION", "SARVAM_APP_ID", "SARVAM_APP_VERSION", "SARVAM_ME_APP_ID", "SARVAM_ME_APP_VERSION"])
  console.log(`  ${k.padEnd(31)} ${g(k) || "(not set)"}`);
for (const k of ["SARVAM_AGENT_API_KEY", "SARVAM_ORG_ID", "SARVAM_WORKSPACE_ID", "SARVAM_CONNECTION_ID", "SARVAM_AGENT_PHONE_NUMBER"])
  console.log(`  ${k.padEnd(31)} ${g(k) ? "set" : "MISSING"}`);
console.log("If the version isn't the one you published in Sarvam, set SARVAM_ORDER_APP_VERSION in .env.local and restart JARVIS.");
