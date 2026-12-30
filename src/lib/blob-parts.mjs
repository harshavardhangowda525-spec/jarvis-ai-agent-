/**
 * Cloudflare D1 refuses any single value over 2 MB, but EV's videos and images can be bigger. A big file is
 * stored as numbered text pieces in BlobPart, and the row itself keeps a short marker saying where they are.
 * Pure helpers, shared by the app (db-blobs.ts) and the copy script (scripts/neon-to-d1.mjs).
 */
/** Files up to this size stay in their own row. */
export const INLINE_MAX = 256 * 1024;
/** Bytes per piece (≈ 0.9 MB once written as text). */
export const PART_BYTES = 690 * 1024;
const MARK = "JVPARTS1:";

/** @param {string} ownerId @param {Uint8Array} bytes */
export function splitBlob(ownerId, bytes) {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const parts = [];
  for (let i = 0, n = 0; i < buf.length; i += PART_BYTES, n++) parts.push({ id: `${ownerId}:${n}`, ownerId, n, data: buf.subarray(i, i + PART_BYTES).toString("base64") });
  return { marker: new Uint8Array(Buffer.from(`${MARK}${ownerId}:${parts.length}:${buf.length}`)), parts };
}

/** The marker's details, or null when these are the file's own bytes. @param {unknown} data */
export function readMarker(data) {
  if (!(data instanceof Uint8Array) || data.length < MARK.length || data.length > 200) return null;
  const m = Buffer.from(data).toString("latin1").match(/^JVPARTS1:(.+):(\d+):(\d+)$/);
  return m ? { ownerId: m[1], parts: Number(m[2]), bytes: Number(m[3]) } : null;
}

/** @param {{ parts: number, bytes: number }} mark @param {{ n: number, data: string }[]} parts */
export function joinBlob(mark, parts) {
  const out = Buffer.concat([...parts].sort((a, b) => a.n - b.n).map((p) => Buffer.from(p.data, "base64")));
  if (parts.length !== mark.parts || out.length !== mark.bytes) throw new Error("Part of this file is missing from the database.");
  return new Uint8Array(out);
}
