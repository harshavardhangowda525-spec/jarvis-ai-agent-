#!/usr/bin/env node
/**
 * Move JARVIS's data from the old Neon (Postgres) databases into Cloudflare D1.
 *
 *   npm run move-data                 copy whatever isn't copied yet, then report
 *   npm run move-data -- --check      only count what is in the old databases (writes nothing)
 *   npm run move-data -- --until-done keep trying until everything is across (npm run local starts this itself)
 *
 * Settings (.env.local): D1_URL + D1_KEY; DATABASE_URL = the newest old database; OLD_DATABASE_URL = an earlier
 * one (optional). The newest goes first, and where both hold the same thing, the newer one is kept.
 *
 * - Neon is only read. Nothing in D1 is overwritten or deleted, and progress is saved, so it can stop and carry on.
 * - Same person: an account with the same email on D1 gets the old account's data.
 * - Same record under another id (a business found twice, say): the D1 one stays and the old one's history joins it.
 * - Anything that was waiting to be sent, posted or called arrives switched off, so nothing old goes out by itself.
 * - D1's free plan writes 100,000 rows a day (each index counts too): it stops at --max-writes (80,000) a day.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { INLINE_MAX, splitBlob } from "../src/lib/blob-parts.mjs";
import { sync } from "./d1-sync.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const KINDS = { Json: "json", DateTime: "date", Boolean: "bool", Bytes: "bytes", BigInt: "bigint" };

/** Each model: its columns with their kind, its id, its unique column sets, and which column points to which model. Pure. */
export function readModels(schema) {
  const models = new Map();
  const names = new Set([...schema.matchAll(/^model (\w+) \{/gm)].map((m) => m[1]));
  for (const m of schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) {
    const cols = new Map(), refs = new Map(), uniques = []; let id = null;
    for (const raw of m[2].split("\n")) {
      const line = raw.replace(/\/\/.*$/, "").trim();
      const u = line.match(/^@@unique\(\[([^\]]+)\]/);
      if (u) { uniques.push(u[1].split(",").map((x) => x.trim())); continue; }
      const f = line.match(/^(\w+)\s+(\w+)(\[\])?(\?)?(\s|$)/);
      if (!f || line.startsWith("@@")) continue;
      const [, name, type] = f;
      if (names.has(type)) { const r = line.match(/fields:\s*\[(\w+)\]/); if (r) refs.set(r[1], type); continue; }
      cols.set(name, KINDS[type] ?? "plain");
      if (/@id\b/.test(line)) id = name; else if (/@unique\b/.test(line)) uniques.push([name]);
    }
    models.set(m[1], { cols, refs, uniques, id });
  }
  return models;
}

/** Models in an order where every parent comes before its children. Pure. */
export function order(models) {
  const out = [], seen = new Set();
  const visit = (n) => {
    if (seen.has(n)) return;
    seen.add(n);
    for (const p of models.get(n)?.refs.values() ?? []) visit(p);
    out.push(n);
  };
  for (const n of models.keys()) visit(n);
  return out;
}

/** One Postgres value as D1 stores it. Dates arrive as text ("2026-12-01 10:00:00.123", always UTC). Pure. */
export function toD1(v, kind) {
  if (v === null || v === undefined) return null;
  if (kind === "date") return (v instanceof Date ? v : new Date(/[zZ]$|[+-]\d\d(:?\d\d)?$/.test(v) ? v : `${v.replace(" ", "T")}Z`)).toISOString().replace("Z", "+00:00");
  if (kind === "bool") return v ? 1 : 0;
  if (kind === "json") return JSON.stringify(v);
  if (kind === "bytes") return { $b: Buffer.from(v).toString("base64") };
  if (kind === "bigint") return Number(v);
  return v;
}

const OFF = {
  AgentJob: { planning: "cancelled", assigned: "cancelled", running: "cancelled" },
  ProspectCall: { approved: "proposed", dialing: "failed", in_call: "failed" },
  PersonalCall: { queued: "failed", dialing: "failed", in_call: "failed" },
  OwnerCall: { dialing: "failed", in_call: "failed" },
  AgentCall: { placing: "failed", ringing: "failed" },
  PhoneEvent: { queued: "failed", sending: "failed" },
  DesktopTask: { queued: "stopped", running: "stopped" },
  MapsSearch: { queued: "stopped", running: "stopped", stopping: "stopped" },
  OutreachMessage: { approved: "draft", sending: "failed" },
  DarwinMessage: { sending: "failed" },
  IgPost: { scheduled: "held", publishing: "held" },
  EvDaily: { generating: "failed", approved: "ready" },
  PulseLog: { queued: "uncertain", sending: "uncertain" },
  Notice: { pending: "acknowledged" },
};
/** Old work that was about to go out (messages, posts, calls, tasks) arrives switched off. Returns the row to write. Pure. */
export function switchOff(table, row) {
  const to = OFF[table]?.[row.status];
  if (to) return { ...row, status: to, ...(table === "IgPost" ? { holdReason: "From the old database: approve it again to post it." } : {}) };
  const m = row.metadata;
  if (table === "Integration" && m && typeof m === "object") {
    if (Array.isArray(m.queue) && m.queue.length) return { ...row, metadata: { ...m, queue: [] } };
    if (row.provider === "content_queue" && Array.isArray(m.items)) return { ...row, metadata: { ...m, items: m.items.map((i) => (i.status === "scheduled" || i.status === "posting" ? { ...i, status: "cancelled" } : i)) } };
  }
  return row;
}

export class DayLimit extends Error {}
export const isLocked = (e) => /quota|HTTP status 402/i.test(String(e?.message));

function d1(url, key) {
  const call = async (p, body) => {
    for (let i = 0; ; i++) {
      let r, j;
      try {
        r = await fetch(`${url.replace(/\/+$/, "")}${p}`, { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(90_000) });
        j = await r.json().catch(() => null);
      } catch (e) { if (i >= 3) throw new Error(`Can't reach Cloudflare (${e.message})`); await new Promise((s) => setTimeout(s, 800 * (i + 1))); continue; }
      if (j?.ok) return j;
      if (/daily row write limit|daily row read limit/i.test(j?.error ?? "")) throw new DayLimit(j.error);
      if ((r.status >= 500 || r.status === 429) && i < 3) { await new Promise((s) => setTimeout(s, 800 * (i + 1))); continue; }
      throw new Error(j?.error ?? (r.status === 401 ? "D1_KEY is wrong" : `Cloudflare answered ${r.status}`));
    }
  };
  return {
    q: async (sql, args = []) => { const [cols, ...rows] = (await call("/", { sql, args })).rows ?? []; return rows.map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i]]))); },
    run: (sql, args = []) => call("/", { sql, args, run: true }),
    batch: (items) => call("/batch", { items }),
  };
}

const marks = (n) => Array(n).fill("?").join(", ");
const today = () => new Date().toISOString().slice(0, 10);

/** Copy one old database. Returns { rows: [{ table, total, copied, there, merged, failed }], done, errors }. */
export async function copy({ neonUrl, url, key, check = false, maxWrites = 80_000, log = console.log }) {
  const { default: postgres } = await import("postgres");
  const u = new URL(neonUrl), source = `${u.hostname}${u.pathname}`;
  // dates as plain text: read as Date they would shift by this PC's time zone
  const sql = postgres(neonUrl, { max: 1, ssl: /^(localhost|127\.)/.test(u.hostname) ? false : "require", idle_timeout: 20, connect_timeout: 40, onnotice: () => {}, types: { date: { to: 1184, from: [1082, 1114, 1184], serialize: (x) => x, parse: (x) => x } } });
  const db = d1(url, key), models = readModels(fs.readFileSync(path.join(ROOT, "prisma", "schema.prisma"), "utf8"));
  try {
    const live = new Map();
    for (const r of await sql`select table_name t, column_name c from information_schema.columns where table_schema = current_schema()`) live.set(r.t, (live.get(r.t) ?? new Set()).add(r.c));
    const tables = order(models).filter((t) => live.has(t));
    if (check) {
      const rows = [];
      for (const t of tables) { const n = Number((await sql.unsafe(`select count(*) n from "${t}"`))[0].n); if (n) rows.push({ table: t, total: n }); }
      return { rows, done: false, errors: [] };
    }
    await db.run(`CREATE TABLE IF NOT EXISTS "_move" ("source" TEXT, "tbl" TEXT, "last" TEXT, "done" INTEGER DEFAULT 0, "total" INTEGER DEFAULT 0, "copied" INTEGER DEFAULT 0, "there" INTEGER DEFAULT 0, "merged" INTEGER DEFAULT 0, PRIMARY KEY ("source", "tbl"))`);
    await db.run(`CREATE TABLE IF NOT EXISTS "_move_ids" ("source" TEXT, "tbl" TEXT, "old" TEXT, "new" TEXT, PRIMARY KEY ("source", "tbl", "old"))`);
    await db.run(`CREATE TABLE IF NOT EXISTS "_move_failed" ("source" TEXT, "tbl" TEXT, "id" TEXT, "why" TEXT, PRIMARY KEY ("source", "tbl", "id"))`);
    const progress = new Map((await db.q(`SELECT * FROM "_move" WHERE "source" = ?`, [source])).map((r) => [r.tbl, r]));
    const ids = new Map(); // table → old id → the D1 record it became
    for (const r of await db.q(`SELECT "tbl", "old", "new" FROM "_move_ids" WHERE "source" = ?`, [source])) (ids.get(r.tbl) ?? ids.set(r.tbl, new Map()).get(r.tbl)).set(r.old, r.new);
    const idx = new Map((await db.q(`SELECT tbl_name t, count(*) n FROM sqlite_master WHERE type = 'index' GROUP BY tbl_name`)).map((r) => [r.t, Number(r.n)]));
    let spent = Number((await db.q(`SELECT "copied" FROM "_move" WHERE "source" = '_day' AND "tbl" = ?`, [today()]))[0]?.copied ?? 0);
    const spend = (n) => { spent += n; };
    const saveDay = () => db.run(`INSERT INTO "_move" ("source", "tbl", "copied") VALUES ('_day', ?, ?) ON CONFLICT DO UPDATE SET "copied" = max("copied", excluded."copied")`, [today(), spent]);
    const mapId = async (t, from, to) => {
      (ids.get(t) ?? ids.set(t, new Map()).get(t)).set(from, to);
      await db.run(`INSERT INTO "_move_ids" VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING`, [source, t, from, to]); spend(2);
    };

    for (const table of tables) {
      const m = models.get(table), names = [...m.cols.keys()].filter((c) => live.get(table).has(c)), pk = m.id;
      const p = progress.get(table) ?? { last: "", done: 0, total: 0, copied: 0, there: 0, merged: 0 };
      progress.set(table, p);
      if (p.done) continue;
      p.total = Number((await sql.unsafe(`select count(*) n from "${table}"`))[0].n);
      const hasBytes = [...m.cols.values()].includes("bytes"), page = hasBytes ? 5 : 50, cost = 1 + (idx.get(table) ?? 1);
      const save = async (done = 0) => {
        p.done = done;
        await db.run(`INSERT INTO "_move" ("source", "tbl", "last", "done", "total", "copied", "there", "merged") VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET "last" = excluded."last", "done" = excluded."done", "total" = excluded."total", "copied" = excluded."copied", "there" = excluded."there", "merged" = excluded."merged"`, [source, table, p.last, done, p.total, p.copied, p.there, p.merged]);
        spend(2); await saveDay();
      };
      const present = async (list) => new Set(list.length ? (await db.q(`SELECT "${pk}" k FROM "${table}" WHERE "${pk}" IN (${marks(list.length)})`, list)).map((r) => r.k) : []);
      for (;;) {
        const rows = await sql.unsafe(`select ${names.map((n) => `"${n}"`).join(", ")} from "${table}" where "${pk}"::text collate "C" > $1 order by "${pk}"::text collate "C" limit ${page}`, [p.last]);
        if (!rows.length) break;
        if (spent + rows.length * (cost + 2) > maxWrites) { await saveDay(); throw new DayLimit("today's share is used"); }
        // links to records that live on D1 under another id
        const ready = rows.map((r) => {
          const x = { ...r };
          for (const [c, parent] of [...m.refs, ...(m.cols.has("userId") ? [["userId", "User"]] : [])]) { const to = ids.get(parent)?.get(x[c]); if (to) x[c] = to; }
          return { old: r[pk], row: switchOff(table, x) };
        });
        if (table === "User") for (const r of ready) {
          const same = (await db.q(`SELECT "id" FROM "User" WHERE lower("email") = lower(?)`, [r.row.email]))[0];
          if (same && same.id !== r.old) await mapId("User", r.old, same.id);
        }
        const had = await present(ready.map((r) => r.row[pk]));
        const todo = ready.filter((r) => !had.has(r.row[pk]) && !ids.get(table)?.has(r.old)), failed = new Map();
        const statements = (r) => {
          const extra = [], vals = names.map((n) => {
            const kind = m.cols.get(n), v = r.row[n];
            if (kind === "bytes" && v && v.length > INLINE_MAX && (table === "EvMedia" || table === "CrmBackup")) {
              const { marker, parts } = splitBlob(r.row[pk], v);
              for (const b of parts) extra.push({ sql: `INSERT INTO "BlobPart" ("id", "ownerId", "n", "data") VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING`, args: [b.id, b.ownerId, b.n, b.data] });
              return toD1(marker, "bytes");
            }
            return toD1(v, kind);
          });
          return [...extra, { sql: `INSERT INTO "${table}" (${names.map((n) => `"${n}"`).join(", ")}) VALUES (${marks(names.length)}) ON CONFLICT DO NOTHING`, args: vals }];
        };
        const one = async (r) => {
          // a big file goes piece by piece, its own row last
          try { for (const s of statements(r)) { await db.run(s.sql, s.args); spend(s.args.length === 4 ? 3 : cost); } }
          catch (e) { if (e instanceof DayLimit || /Can't reach/.test(e.message)) throw e; failed.set(r.old, e.message.slice(0, 300)); }
        };
        let group = [], size = 0;
        const flush = async () => {
          if (!group.length) return;
          const g = group; group = []; size = 0;
          try { await db.batch(g.flatMap((x) => x.s)); spend(g.length * cost); }
          catch (e) { if (e instanceof DayLimit || /Can't reach/.test(e.message)) throw e; for (const x of g) await one(x.r); }
        };
        for (const r of todo) {
          const s = statements(r), bytes = s.reduce((n, x) => n + x.args.reduce((k, a) => k + (typeof a === "string" ? a.length : a?.$b?.length ?? 8), 0), 0);
          if (s.length > 1) { await one(r); continue; }
          if (size + bytes > 700_000) await flush();
          group.push({ r, s }); size += bytes;
        }
        await flush();
        // whatever still isn't there is the same thing under another id: link the old id to it
        const now = await present(todo.map((r) => r.row[pk]));
        let merged = ready.filter((r) => ids.get(table)?.has(r.old)).length;
        for (const r of todo) {
          if (now.has(r.row[pk]) || failed.has(r.old)) continue;
          let twin = null;
          for (const set of m.uniques) {
            const vals = set.map((c) => toD1(r.row[c], m.cols.get(c)));
            if (vals.some((v) => v === null)) continue;
            twin = (await db.q(`SELECT "${pk}" k FROM "${table}" WHERE ${set.map((c) => `"${c}" = ?`).join(" AND ")}`, vals))[0]?.k ?? null;
            if (twin !== null) break;
          }
          if (twin !== null) { await mapId(table, r.old, twin); merged++; } else failed.set(r.old, "not accepted by Cloudflare");
        }
        for (const [id, why] of failed) { await db.run(`INSERT INTO "_move_failed" VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET "why" = excluded."why"`, [source, table, String(id), why]); spend(2); }
        p.copied += now.size; p.there += had.size; p.merged += merged;
        p.last = String(rows.at(-1)[pk]);
        await save();
      }
      await save(1);
      if (p.total) log(`  ${table}: ${p.copied} copied${p.there ? `, ${p.there} already there` : ""}${p.merged ? `, ${p.merged} joined to the newer record` : ""}`);
    }
    const errors = await db.q(`SELECT "tbl", "id", "why" FROM "_move_failed" WHERE "source" = ?`, [source]);
    const rows = tables.map((t) => { const p = progress.get(t); return { table: t, total: p.total, copied: p.copied, there: p.there, merged: p.merged, failed: errors.filter((e) => e.tbl === t).length }; }).filter((r) => r.total);
    await db.run(`INSERT INTO "_move" ("source", "tbl", "done") VALUES (?, '_all', 1) ON CONFLICT DO UPDATE SET "done" = 1`, [source]);
    return { rows, done: true, errors };
  } finally { await sql.end({ timeout: 5 }).catch(() => {}); }
}

/** Is this old database fully across already? (asks D1 only) */
export async function moved({ neonUrl, url, key }) {
  const u = new URL(neonUrl);
  try { return !!(await d1(url, key).q(`SELECT "done" FROM "_move" WHERE "source" = ? AND "tbl" = '_all'`, [`${u.hostname}${u.pathname}`]))[0]?.done; }
  catch (e) { if (/no such table/i.test(e.message)) return false; throw e; }
}

const isPg = (v) => /^postgres(ql)?:\/\//i.test(v ?? "");
/** The old databases to copy, newest first (DATABASE_URL, then OLD_DATABASE_URL). Pure. */
export function sources(env) {
  const out = [];
  for (const name of ["DATABASE_URL", "OLD_DATABASE_URL"]) { const v = String(env[name] ?? "").trim(); if (isPg(v) && !out.some((s) => s.neonUrl === v)) out.push({ name, neonUrl: v }); }
  return out;
}

async function main() {
  const { parseEnvFiles } = await import("./rubin.mjs");
  const read = (f) => { try { return fs.readFileSync(path.join(ROOT, f), "utf8"); } catch { return ""; } };
  const file = parseEnvFiles([read(".env"), read(".env.local")]), env = { ...file, ...Object.fromEntries(Object.entries(process.env).filter(([, v]) => v)) };
  const has = (k) => process.argv.includes(k), wait = has("--until-done"), check = has("--check");
  const url = env.D1_URL, key = env.D1_KEY, list = sources(env);
  const i = process.argv.indexOf("--max-writes"), maxWrites = (i > 0 && Number(process.argv[i + 1])) || 80_000;
  if (!url || !key) { console.error("D1_URL and D1_KEY aren't in .env.local yet."); process.exit(1); }
  if (!list.length) { if (!wait) console.log("No old database address (DATABASE_URL) in .env.local, so there is nothing to copy."); return; }
  if (!check) await sync({ url, key, log: () => {} });
  const said = new Set(), tell = (k, m) => { if (!said.has(k)) { said.add(k); console.log(m); } };
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  let bad = 0;
  for (const s of list) {
    for (;;) {
      try {
        if (!check && (await moved({ ...s, url, key }))) { if (!wait) console.log(`${s.name}: already copied.`); break; }
        console.log(`${s.name}: ${check ? "counting" : "copying to Cloudflare"}…`);
        const r = await copy({ ...s, url, key, check, maxWrites });
        if (check) { for (const x of r.rows) console.log(`  ${x.table}: ${x.total}`); console.log(`  Total: ${r.rows.reduce((n, x) => n + x.total, 0)} rows.`); break; }
        const sum = (k) => r.rows.reduce((n, x) => n + x[k], 0);
        console.log(`✓ ${s.name}: ${sum("total")} rows in the old database: ${sum("copied")} copied, ${sum("there")} already there, ${sum("merged")} joined to a newer record${r.errors.length ? `, ${r.errors.length} NOT copied` : ""}.`);
        for (const e of r.errors.slice(0, 20)) console.log(`  ! ${e.tbl} ${e.id}: ${e.why}`);
        bad += r.errors.length;
        break;
      } catch (e) {
        const locked = isLocked(e), day = e instanceof DayLimit;
        tell(`${s.name}${locked ? "L" : day ? "D" : e.message}`, locked ? `${s.name}: Neon still has the old database locked (monthly limit; it opens on the 1st).${wait ? " I'll keep trying." : " Run this again then."}`
          : day ? `Today's free Cloudflare writes are used. ${wait ? "It carries on by itself tomorrow." : "Run this again tomorrow and it carries on."}` : `${s.name}: ${e.message}`);
        // the newest database always goes first, so an earlier one waits for it
        if (!wait) { process.exitCode = 1; return; }
        await pause(day ? Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate() + 1, 0, 10) - Date.now() : locked ? 30 * 60_000 : 10 * 60_000);
      }
    }
  }
  if (bad) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main().catch((e) => { console.error(`Copy failed: ${e.message}`); process.exit(1); });
