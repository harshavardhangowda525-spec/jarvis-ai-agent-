#!/usr/bin/env node
/**
 * Copy JARVIS's data from the old Neon (Postgres) database into Cloudflare D1. Safe to run more than once:
 * rows that are already in D1 are skipped, nothing in D1 is overwritten or deleted, and Neon is only read.
 *
 * Your account: if you signed up again on D1 with the same email, the old rows are moved onto that account
 * (their userId becomes the new account's id), so everything lands where you can see it.
 *
 * D1's free plan writes at most 100,000 rows a day, so the copy stops at --max-rows (default 90,000) and
 * carries on from where it stopped when you run it again the next day.
 *
 *   NEON_URL="postgresql://…" D1_URL=… D1_KEY=… node scripts/neon-to-d1.mjs [--dry] [--max-rows 90000] [--only Table,Table]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Each model's scalar columns with their kind, and the models it points to (its parents). Pure. */
export function readModels(schema) {
  const models = new Map();
  const names = new Set([...schema.matchAll(/^model (\w+) \{/gm)].map((m) => m[1]));
  for (const m of schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) {
    const cols = new Map(), parents = new Set();
    for (const raw of m[2].split("\n")) {
      const line = raw.replace(/\/\/.*$/, "").trim();
      const f = line.match(/^(\w+)\s+(\w+)(\[\])?(\?)?(\s|$)/);
      if (!f || line.startsWith("@@")) continue;
      const [, name, type, list] = f;
      if (names.has(type)) { if (!list && /@relation\([^)]*fields:/.test(line) && type !== m[1]) parents.add(type); continue; }
      cols.set(name, type === "Json" ? "json" : type === "DateTime" ? "date" : type === "Boolean" ? "bool" : type === "Bytes" ? "bytes" : type === "BigInt" ? "bigint" : "plain");
    }
    models.set(m[1], { cols, parents });
  }
  return models;
}

/** Models in an order where every parent comes before its children. Pure. */
export function order(models) {
  const out = [], seen = new Set(), busy = new Set();
  const visit = (n) => {
    if (seen.has(n) || busy.has(n)) return;
    busy.add(n);
    for (const p of models.get(n)?.parents ?? []) visit(p);
    busy.delete(n); seen.add(n); out.push(n);
  };
  for (const n of models.keys()) visit(n);
  return out;
}

/** One Postgres value as D1 should store it. Pure. */
export function toD1(v, kind) {
  if (v === null || v === undefined) return null;
  if (kind === "date") return new Date(v).toISOString().replace("Z", "+00:00");
  if (kind === "bool") return v ? 1 : 0;
  if (kind === "json") return JSON.stringify(v);
  if (kind === "bytes") return { $b: Buffer.from(v).toString("base64") };
  if (kind === "bigint") return Number(v);
  return v;
}

async function gateway(url, key, p, body) {
  const r = await fetch(`${url.replace(/\/+$/, "")}${p}`, { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(90_000) });
  const j = await r.json().catch(() => null);
  if (!j?.ok) throw new Error(j?.error ?? `D1 gateway answered ${r.status}`);
  return j;
}

export async function copy({ neonUrl = process.env.NEON_URL, url = process.env.D1_URL, key = process.env.D1_KEY, dry = false, maxRows = 90_000, only = null, log = console.log } = {}) {
  if (!neonUrl || !url || !key) throw new Error("Set NEON_URL (the old database), D1_URL and D1_KEY.");
  const { default: postgres } = await import("postgres");
  const sql = postgres(neonUrl, { max: 1, ssl: "require", idle_timeout: 20 });
  const models = readModels(fs.readFileSync(path.join(ROOT, "prisma", "schema.prisma"), "utf8"));
  const q = async (s, args = []) => { const j = await gateway(url, key, "/", { sql: s, args }); const [cols, ...rows] = j.rows; return rows.map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i]]))); };
  // your account: old user id → the id of the account with the same email on D1 (if you signed up again)
  const remap = new Map();
  const d1Users = await q(`SELECT id, email FROM "User"`);
  for (const u of await sql`select id, email from "User"`) {
    const now = d1Users.find((x) => String(x.email).toLowerCase() === String(u.email).toLowerCase());
    if (now && now.id !== u.id) remap.set(u.id, now.id);
  }
  if (remap.size) log(`Your old account's data goes onto your new account (${remap.size} account${remap.size === 1 ? "" : "s"} matched by email).`);
  let written = 0;
  const report = [];
  try {
    for (const table of order(models)) {
      if (only && !only.includes(table)) continue;
      const { cols } = models.get(table);
      const names = [...cols.keys()];
      const total = Number((await sql.unsafe(`select count(*)::int n from "${table}"`))[0].n);
      if (!total) continue;
      let done = 0, added = 0;
      for (let offset = 0; offset < total; offset += 200) {
        if (written >= maxRows) { log(`Stopped at ${written} rows (today's limit). Run this again tomorrow to carry on.`); report.push({ table, total, added, stoppedAt: offset }); return { written, report, stopped: true }; }
        const rows = await sql.unsafe(`select * from "${table}" order by 1 limit 200 offset ${offset}`);
        const items = [{ sql: "PRAGMA defer_foreign_keys = true" }];
        for (const r of rows) {
          if (table === "User" && remap.has(r.id)) continue; // you already have this account on D1
          const vals = names.map((n) => { let v = r[n]; if ((n === "userId" || n === "ownerId") && remap.has(v)) v = remap.get(v); return toD1(v, cols.get(n)); });
          items.push({ sql: `INSERT OR IGNORE INTO "${table}" (${names.map((n) => `"${n}"`).join(", ")}) VALUES (${names.map(() => "?").join(", ")})`, args: vals });
        }
        done += rows.length;
        if (items.length === 1) continue;
        if (dry) { added += items.length - 1; continue; }
        // 25 rows a request keeps each request well inside D1's limits
        for (let i = 1; i < items.length; i += 25) {
          await gateway(url, key, "/batch", { items: [items[0], ...items.slice(i, i + 25)] });
          added += Math.min(25, items.length - i); written += Math.min(25, items.length - i);
        }
      }
      report.push({ table, total, added });
      log(`  ${table}: ${added}/${total}${dry ? " (dry run)" : ""}`);
    }
    return { written, report, stopped: false };
  } finally { await sql.end({ timeout: 5 }); }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
  copy({ dry: process.argv.includes("--dry"), maxRows: Number(arg("--max-rows")) || 90_000, only: arg("--only")?.split(",") ?? null })
    .then((r) => console.log(`Done: ${r.written} rows written${r.stopped ? " (not finished, run again tomorrow)" : ""}.`))
    .catch((e) => { console.error(`Copy failed: ${e.message}`); process.exit(1); });
}
