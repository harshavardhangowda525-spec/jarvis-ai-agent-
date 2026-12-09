/**
 * "Jarvis, wake up — daddy's home": Wake-on-LAN. Pure and client-safe.
 * The magic packet must come from a device on the laptop's own network (your
 * phone in the JARVIS app, or another PC with `npm run wake`): a cloud server
 * can't reach a sleeping laptop on home Wi-Fi.
 */

const WAKE = /\b(?:jarvis[,\s]+)?wake\s*up\b.*\b(?:daddy'?s|dad'?s|i'?m|im|boss'?s?)\s+home\b|\b(?:jarvis[,\s]+)?(?:wake|turn on|switch on|start)\s+(?:up\s+)?(?:my|the)\s+(?:laptop|computer|pc)\b|^(?:hey\s+)?jarvis[,\s]+wake\s*up[!.\s]*$/i;

export function isWakeCommand(text: string): boolean {
  return WAKE.test(text.trim().replace(/[“”"’]/g, (c) => (c === "’" ? "'" : "")));
}

/** "AA-BB-CC-DD-EE-FF" / "aa:bb:…" / "aabbccddeeff" → "AA:BB:CC:DD:EE:FF", or null. */
export function normalizeMac(mac: string): string | null {
  const hex = mac.replace(/[^0-9a-f]/gi, "");
  if (hex.length !== 12) return null;
  if (/^0{12}$|^f{12}$/i.test(hex)) return null;
  return hex.toUpperCase().match(/.{2}/g)!.join(":");
}

/** The 102-byte magic packet: 6 × 0xFF then the MAC 16 times. */
export function magicPacket(mac: string): Uint8Array {
  const m = normalizeMac(mac);
  if (!m) throw new Error("That isn't a valid MAC address (it looks like AA-BB-CC-DD-EE-FF).");
  const bytes = m.split(":").map((h) => parseInt(h, 16));
  const out = new Uint8Array(102);
  out.fill(0xff, 0, 6);
  for (let i = 0; i < 16; i++) out.set(bytes, 6 + i * 6);
  return out;
}
