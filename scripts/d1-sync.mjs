#!/usr/bin/env node
/**
 * Bring the Cloudflare D1 database up to this version's schema (prisma/schema.prisma), additively:
 * missing tables are created, missing columns added, missing indexes built. Nothing is ever dropped or
 * changed, so it is safe to run on every deploy and every laptop start.
 *
 * Talks to D1 through the jarvis-db Worker (D1_URL + D1_KEY). Never fails a build: without the settings,
 * or if D1 can't be reached, it says so and carries on.
 *   node scripts/d1-sync.mjs           apply
 *   node scripts/d1-sync.mjs --dry     only print what it would do
 */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** The full SQLite schema Prisma would create, split into its statements. */
export function schemaStatements(root = ROOT) {
  const sql = execFileSync(process.execPath, [path.join(root, "node_modules", "prisma", "build", "index.js"), "migrate", "diff", "--from-empty", "--to-schema-datamodel", path.join(root, "prisma", "schema.prisma"), "--script"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  return splitSql(sql);
}

/** Split a script into statements (Prisma's output: one statement per block, ';' at the end). Pure. */
export function splitSql(sql) {
  return sql.split(/;\s*(?:\n|$)/).map((s) => fixDefaults(s.replace(/^\s*--.*$/gm, "").trim())).filter(Boolean);
}
/** Prisma writes JSON list defaults as DEFAULT [] — SQLite reads [..] as a name, so quote them: DEFAULT '[]'. Pure. */
export const fixDefaults = (s) => s.replace(/DEFAULT (\[[^\]\n]*\]|\{[^}\n]*\})/g, (_, v) => `DEFAULT '${v.replace(/'/g, "''")}'`);

/** A CREATE TABLE's name and its column definitions (name → full definition). Pure. */
export function parseTable(stmt) {
  const m = stmt.match(/^CREATE TABLE "([^"]+)" \(([\s\S]*)\)$/);
  if (!m) return null;
  const cols = new Map();
  for (const line of m[2].split(/,\n/)) {
    const t = line.trim();
    const c = t.match(/^"([^"]+)"\s+(.*)$/);
    if (c) cols.set(c[1], c[2]);
  }
  return { name: m[1], cols };
}

/** ALTER TABLE … ADD COLUMN for a column a live table lacks (SQLite needs a default for NOT NULL). Pure. */
export function addColumnSql(table, col, def) {
  let d = def.replace(/\s+PRIMARY KEY.*/i, "");
  if (/NOT NULL/i.test(d) && !/DEFAULT/i.test(d)) {
    const fill = /^INTEGER|^REAL|^DECIMAL|^BIGINT/i.test(d) ? "0" : /^DATETIME/i.test(d) ? "'1970-01-01T00:00:00.000+00:00'" : /^BOOLEAN/i.test(d) ? "false" : "''";
    d = d.replace(/NOT NULL/i, `NOT NULL DEFAULT ${fill}`);
  }
  // CURRENT_TIMESTAMP isn't allowed as a default when adding a column
  d = d.replace(/DEFAULT CURRENT_TIMESTAMP/i, "DEFAULT '1970-01-01T00:00:00.000+00:00'");
  return `ALTER TABLE "${table}" ADD COLUMN "${col}" ${d}`;
}

/** What to run to bring the live schema (rows of sqlite_master) up to the wanted statements. Pure. */
export function plan(wanted, live) {
  const tables = new Map(live.filter((r) => r.type === "table").map((r) => [r.name, r.sql ?? ""]));
  const indexes = new Set(live.filter((r) => r.type === "index").map((r) => r.name));
  const out = [];
  for (const s of wanted) {
    if (/^CREATE TABLE/.test(s)) {
      const t = parseTable(s);
      if (!t) continue;
      if (!tables.has(t.name)) { out.push(s); continue; }
      const have = parseTable(tables.get(t.name).replace(/^CREATE TABLE\s+"?([^"\s(]+)"?\s*/i, 'CREATE TABLE "$1" ')) ?? { cols: new Map() };
      for (const [col, def] of t.cols) if (!have.cols.has(col)) out.push(addColumnSql(t.name, col, def));
    } else if (/^CREATE (UNIQUE )?INDEX "([^"]+)"/.test(s)) {
      const name = s.match(/^CREATE (?:UNIQUE )?INDEX "([^"]+)"/)[1];
      if (!indexes.has(name)) out.push(s.replace(/^CREATE (UNIQUE )?INDEX /, "CREATE $1INDEX IF NOT EXISTS "));
    }
  }
  return out;
}

async function gateway(url, key, pathName, body) {
  const r = await fetch(`${url.replace(/\/+$/, "")}${pathName}`, { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(60_000) });
  const j = await r.json().catch(() => null);
  if (!j?.ok) throw new Error(j?.error ?? `answered ${r.status}`);
  return j;
}

export async function sync({ url = process.env.D1_URL, key = process.env.D1_KEY, dry = false, log = console.log } = {}) {
  if (!url || !key) { log("[d1] D1_URL / D1_KEY not set — skipping the database update."); return { skipped: true }; }
  const wanted = schemaStatements();
  const live = (await gateway(url, key, "/", { sql: `SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'` })).rows;
  const [cols, ...rows] = live;
  const liveRows = rows.map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i]])));
  const todo = plan(wanted, liveRows);
  if (!todo.length) { log("[d1] Database is up to date."); return { applied: [] }; }
  log(`[d1] ${todo.length} change${todo.length === 1 ? "" : "s"} to apply${dry ? " (dry run)" : ""}:`);
  for (const s of todo) log(`  ${s.split("\n")[0].slice(0, 120)}`);
  if (dry) return { applied: [], todo };
  const applied = [], failed = [];
  for (const s of todo) {
    try { await gateway(url, key, "/", { sql: s, run: true }); applied.push(s); }
    catch (e) { failed.push({ s, error: e.message }); log(`[d1] ! ${s.split("\n")[0].slice(0, 80)}: ${e.message}`); }
  }
  log(`[d1] Applied ${applied.length}${failed.length ? `, ${failed.length} failed` : ""}.`);
  return { applied, failed };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  sync({ dry: process.argv.includes("--dry") }).catch((e) => console.warn(`[d1] Couldn't update the database (continuing): ${e.message}`));
}
