/**
 * Connects your second PC (connect-second-pc.cmd). Makes the private key the two PCs share and one folder,
 * JARVIS-Second-PC, to copy to the other PC. Nothing goes over the internet.
 *   node scripts/second-pc.mjs          make the folder (keeps the same key)
 *   node scripts/second-pc.mjs --new    a new key: the old folder stops working
 *   node scripts/second-pc.mjs --off    disconnect the second PC
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { newKey } from "../operator/src/second/link.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
/** Everything the second PC needs. No orb, no keys of yours except the shared one. */
export const FILES = ["operator/src/log.mjs", "operator/src/maps/finder.mjs", "operator/src/maps/extract.mjs", "operator/src/desktop/worker.mjs", "operator/src/desktop/computer.mjs", "operator/src/desktop/hands.cs", "operator/src/second/link.mjs", "operator/src/second/pc.mjs", "scripts/windows/ensure-node.cmd"];

/** Where the second PC looks for this one: its Wi-Fi / LAN addresses, then its name (the address can change). Pure (tested). */
export function addresses(nets, host, port) {
  const ip = Object.entries(nets).filter(([n]) => !/vethernet|virtualbox|vmware|wsl|docker|loopback|tailscale|zerotier/i.test(n)).flatMap(([, l]) => l ?? [])
    .filter((a) => (a.family === "IPv4" || a.family === 4) && !a.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)).map((a) => a.address);
  return [...new Set([...ip, host.toLowerCase(), `${host.toLowerCase()}.local`])].map((h) => `http://${h}:${port}`);
}

export function makeFolder({ root = ROOT, out, key, urls }) {
  for (const f of FILES) { const to = path.join(out, f); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(path.join(root, f), to); }
  for (const f of ["start-second-pc.cmd", "stop-second-pc.cmd"]) fs.copyFileSync(path.join(root, "scripts/windows/second-pc", f), path.join(out, f));
  fs.writeFileSync(path.join(out, "package.json"), '{ "name": "jarvis-second-pc", "private": true, "type": "module" }\n');
  fs.writeFileSync(path.join(out, "second-pc.json"), JSON.stringify({ key, urls }, null, 2), { mode: 0o600 });
}

function main() {
  const keyFile = path.join(ROOT, ".second-pc.json");
  if (process.argv.includes("--off")) { fs.rmSync(keyFile, { force: true }); console.log("Your second PC is disconnected. It can't take orders any more."); return; }
  let key = null;
  if (!process.argv.includes("--new")) { try { key = JSON.parse(fs.readFileSync(keyFile, "utf8")).key; } catch { /* first time */ } }
  if (!key) { key = newKey(); fs.writeFileSync(keyFile, JSON.stringify({ key }), { mode: 0o600 }); }
  const port = Number(process.env.JARVIS_LOCAL_PORT || 3000), urls = addresses(os.networkInterfaces(), os.hostname(), port);
  const home = [process.env.OneDrive && path.join(process.env.OneDrive, "Desktop"), path.join(os.homedir(), "Desktop")].filter(Boolean).find((d) => fs.existsSync(d)) ?? ROOT;
  const out = path.join(home, "JARVIS-Second-PC");
  makeFolder({ out, key, urls });
  if (process.platform === "win32") firewall(port);
  console.log(`\nDone. The folder is here: ${out}\n`);
  console.log("1. Copy the whole JARVIS-Second-PC folder to the second PC with a USB stick.");
  console.log("2. There, open it and double-click start-second-pc.cmd. Then delete the folder from the stick and from this desktop.");
  console.log('3. Here, with JARVIS running, say: "Jarvis, open TradingView on my second laptop".\n');
  console.log("Keep that folder to yourself: whoever has it could take the second PC's place.");
  if (process.platform === "win32") { try { execFileSync("explorer.exe", [out], { stdio: "ignore" }); } catch { /* explorer always answers 1 */ } }
}

/** Windows blocks other PCs by default: allow only JARVIS's port, only from this network, only on Private Wi-Fi. */
function firewall(port) {
  const ps = (c) => execFileSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", c], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const have = () => { try { return ps("(Get-NetFirewallRule -DisplayName 'JARVIS second PC' -ErrorAction SilentlyContinue | Measure-Object).Count") !== "0"; } catch { return false; } };
  if (!have()) {
    console.log("Windows will ask for permission: say Yes, so the second PC may reach JARVIS on this PC.");
    try { ps(`Start-Process netsh -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList 'advfirewall firewall add rule name="JARVIS second PC" dir=in action=allow protocol=TCP localport=${port} remoteip=localsubnet profile=private'`); } catch { /* you said No */ }
    if (!have()) console.log("  That wasn't allowed, so the second PC may not get through. Run this again and say Yes.");
  }
  try { if (/Public/.test(ps("(Get-NetConnectionProfile).NetworkCategory"))) console.log("  Your Wi-Fi is set to Public, so Windows keeps other PCs out. At home, change it: Settings > Network & internet > Wi-Fi > your network > Private."); } catch { /* fine */ }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
