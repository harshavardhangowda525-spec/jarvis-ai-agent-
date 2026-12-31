/**
 * The private line between the main PC and the second PC (same Wi-Fi). Everything on it is sealed with a key only
 * the two PCs hold (AES-256-GCM), so nobody else on the network can read it, give orders or pretend to be either PC.
 */
import crypto from "node:crypto";

export const newKey = () => crypto.randomBytes(32).toString("base64url");

/** `way`: "up" (second → main) or "down" (main → second), so one side's message can't be played back to the other. */
export function seal(key, way, value) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", Buffer.from(key, "base64url"), iv);
  c.setAAD(Buffer.from(way));
  const data = Buffer.concat([c.update(JSON.stringify(value), "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), data]).toString("base64");
}
/** The message, or null if it wasn't sealed with this key. */
export function open(key, way, text) {
  try {
    const b = Buffer.from(String(text), "base64");
    const d = crypto.createDecipheriv("aes-256-gcm", Buffer.from(key, "base64url"), b.subarray(0, 12), { authTagLength: 16 });
    d.setAAD(Buffer.from(way)); d.setAuthTag(b.subarray(12, 28));
    return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8"));
  } catch { return null; }
}
