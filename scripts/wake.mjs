#!/usr/bin/env node
/**
 * `npm run wake` — wake the laptop over Wi-Fi (Wake-on-LAN) from ANOTHER device
 * on the same network (a second PC, a tablet with Node). Uses LAPTOP_MAC from
 * .env.local, or: npm run wake -- AA-BB-CC-DD-EE-FF
 * Works from sleep / hibernate; from a full shutdown only if the laptop's BIOS allows it.
 */
import dgram from "node:dgram";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fromEnv = () => {
  const f = path.join(ROOT, ".env.local");
  if (!fs.existsSync(f)) return "";
  const m = fs.readFileSync(f, "utf8").match(/^\s*LAPTOP_MAC\s*=\s*"?([^"\r\n]+)"?/m);
  return m ? m[1].trim() : "";
};
const raw = process.argv[2] || process.env.LAPTOP_MAC || fromEnv();
const hex = raw.replace(/[^0-9a-f]/gi, "");
if (hex.length !== 12) { console.log("Set your laptop's MAC first: npm run set-key -- LAPTOP_MAC AA-BB-CC-DD-EE-FF  (on the laptop: getmac /v)"); process.exit(1); }
const mac = Buffer.from(hex, "hex");
const packet = Buffer.alloc(102, 0xff);
for (let i = 0; i < 16; i++) mac.copy(packet, 6 + i * 6);
const s = dgram.createSocket("udp4");
s.bind(() => {
  s.setBroadcast(true);
  const addr = process.env.LAPTOP_BROADCAST || "255.255.255.255";
  let n = 0;
  for (const port of [9, 7]) s.send(packet, port, addr, (e) => { if (e) console.log("✗", e.message); if (++n === 2) { console.log(`Sent the wake-up packet to ${hex.match(/../g).join(":").toUpperCase()}.`); s.close(); } });
});
