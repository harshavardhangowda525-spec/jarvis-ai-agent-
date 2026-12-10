import "server-only";
import { z } from "zod";
import type { ToolDefinition } from "./types";
import { ToolError } from "./types";
import { env } from "@/lib/env";

/**
 * Infinity Compass tool — reads the user's Compass CRM (a Lovable app backed by
 * Supabase) so JARVIS can answer "what are the follow-ups today?", show overdue
 * follow-ups, and list contacts/leads/deals.
 *
 * SECURITY:
 *  - The Compass service_role key lives ONLY in server env, never sent to the browser.
 *  - Reads, and writes only what the user asks: add / update rows (by an exact match, at most 20 rows),
 *    delete only after the user confirms (at most 5 rows). Columns are checked against the schema.
 *  - Table/column names are validated against a strict identifier pattern.
 *
 * SCHEMA-AGNOSTIC: Compass's exact table/column names aren't known ahead of
 * time, so the tool discovers them from the PostgREST OpenAPI spec and
 * auto-detects the follow-up table + follow-up-date column. The model can also
 * call list_tables to inspect the schema and pass explicit names.
 */

const IDENT = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

type Auth = Record<string, string>;

/** Compass's database address + public (anon/publishable) key, as its own web page carries them. Pure (tested). */
export function findSupabaseInBundle(js: string): { url: string; anon: string } | null {
  const url = js.match(/https:\/\/[a-z0-9]{15,30}\.supabase\.co/)?.[0];
  const anon = js.match(/sb_publishable_[A-Za-z0-9_-]{20,}/)?.[0]
    ?? [...js.matchAll(/eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/g)].map((m) => m[0])
      .find((t) => { try { return JSON.parse(Buffer.from(t.split(".")[1], "base64url").toString()).role === "anon"; } catch { return false; } });
  return url && anon ? { url, anon } : null;
}

let found: { url: string; anon: string } | null = null;
let session: { token: string; until: number } | null = null;

async function discover(site: string) {
  if (found) return found;
  const get = async (u: string) => { const r = await fetch(u, { signal: AbortSignal.timeout(15_000) }); if (!r.ok) throw new Error(String(r.status)); return r.text(); };
  let html: string;
  try { html = await get(site); } catch { throw new ToolError(`Couldn't open Compass (${site}).`); }
  const scripts = [...html.matchAll(/<script[^>]+src="([^"]+\.js)"/g)].map((m) => new URL(m[1], site).toString());
  for (const src of [site, ...scripts]) {
    const js = src === site ? html : await get(src).catch(() => "");
    const hit = findSupabaseInBundle(js);
    if (hit) return (found = hit);
  }
  throw new ToolError("Couldn't find Compass's database details in its web page — add COMPASS_SUPABASE_URL and COMPASS_SUPABASE_ANON_KEY to .env.local.");
}

/** Service-role key if given; else sign in as the user with their Compass login (sees exactly what they see). */
async function connect(): Promise<{ url: string; key: Auth }> {
  const url = env.compassSupabaseUrl.replace(/\/$/, "");
  if (url && env.compassSupabaseServiceRoleKey) return { url, key: authHeaders(env.compassSupabaseServiceRoleKey) };
  if (!env.compassEmail || !env.compassPassword) {
    throw new ToolError("Infinity Compass isn't connected yet. Add COMPASS_EMAIL and COMPASS_PASSWORD (your Compass login) to .env.local and restart JARVIS.");
  }
  const anonEnv = process.env.COMPASS_SUPABASE_ANON_KEY?.trim();
  const d = url && anonEnv ? { url, anon: anonEnv } : await discover(env.compassSiteUrl.replace(/\/$/, ""));
  if (!session || Date.now() > session.until) {
    const r = await fetch(`${d.url}/auth/v1/token?grant_type=password`, {
      method: "POST", headers: { apikey: d.anon, "Content-Type": "application/json" },
      body: JSON.stringify({ email: env.compassEmail, password: env.compassPassword }), signal: AbortSignal.timeout(15_000),
    });
    if (r.status === 400 || r.status === 401) throw new ToolError("Compass didn't accept the login — check COMPASS_EMAIL / COMPASS_PASSWORD (if you sign in to Compass with Google, set a password there first).");
    if (!r.ok) throw new ToolError(`Compass sign-in failed (${r.status}).`);
    const j = (await r.json()) as { access_token: string; expires_in?: number };
    session = { token: j.access_token, until: Date.now() + Math.max(60, (j.expires_in ?? 3600) - 120) * 1000 };
  }
  return { url: d.url, key: { apikey: d.anon, Authorization: `Bearer ${session.token}` } };
}

function ident(name: string, kind: "table" | "column"): string {
  if (!IDENT.test(name)) throw new ToolError(`Invalid ${kind} name: "${name}".`);
  return name;
}

function authHeaders(key: string | Auth): Record<string, string> {
  if (typeof key !== "string") return key;
  return { apikey: key, Authorization: `Bearer ${key}` };
}

/** Fetch the PostgREST OpenAPI spec → { table: [columns] }. */
const LIKELY = ["leads", "contacts", "clients", "customers", "deals", "opportunities", "follow_ups", "followups", "follow_up", "reminders", "tasks", "activities", "notes", "interactions", "projects", "companies", "quotations", "proposals", "payments", "invoices", "meetings"];

async function fetchSchema(url: string, key: string | Auth): Promise<Record<string, string[]>> {
  const res = await fetch(`${url}/rest/v1/`, {
    headers: { ...authHeaders(key), Accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  const out: Record<string, string[]> = {};
  if (res?.ok) {
    const spec: any = await res.json().catch(() => ({}));
    for (const [table, def] of Object.entries<any>(spec.definitions ?? {})) out[table] = Object.keys(def?.properties ?? {});
    if (Object.keys(out).length) return out;
  } else if (typeof key === "string" && (res?.status === 401 || res?.status === 403)) {
    throw new ToolError("The Compass Supabase key was rejected. Use the service_role secret (not the anon key) for COMPASS_SUPABASE_SERVICE_ROLE_KEY.");
  }
  // signed in as the user: Supabase may not list tables → try the usual CRM table names; columns come from a row
  await Promise.all(LIKELY.map(async (t) => {
    const r = await fetch(`${url}/rest/v1/${t}?select=*&limit=1`, { headers: authHeaders(key), signal: AbortSignal.timeout(10_000) }).catch(() => null);
    if (!r?.ok) return;
    const rows: any[] = await r.json().catch(() => []);
    out[t] = rows[0] ? Object.keys(rows[0]) : [];
  }));
  if (!Object.keys(out).length) throw new ToolError("Signed in to Compass but couldn't see any CRM tables.");
  return out;
}

/** Score a table name by how likely it holds follow-ups / CRM rows. */
function scoreTable(name: string): number {
  const n = name.toLowerCase();
  if (/follow.?up/.test(n)) return 100;
  if (/reminder/.test(n)) return 80;
  if (/activit|task/.test(n)) return 60;
  if (/lead|deal|opportunit|pipeline/.test(n)) return 50;
  if (/contact|client|customer/.test(n)) return 40;
  return 0;
}

/** Pick the column most likely to hold the follow-up date. */
function pickFollowUpColumn(columns: string[]): string | undefined {
  const lower = columns.map((c) => ({ c, l: c.toLowerCase() }));
  const rank = (l: string): number => {
    if (/follow.?up.?(date|at|on)/.test(l)) return 100;
    if (/follow.?up/.test(l) && /(date|at|on|due)/.test(l)) return 95;
    if (/next.?(follow|contact|action|step|touch)/.test(l)) return 90;
    if (/(due|reminder|scheduled).?(date|at|on)?/.test(l)) return 70;
    if (/follow.?up/.test(l)) return 60;
    if (/\b(due|date|scheduled|next)\b/.test(l)) return 40;
    return 0;
  };
  return lower
    .map((x) => ({ ...x, r: rank(x.l) }))
    .filter((x) => x.r > 0)
    .sort((a, b) => b.r - a.r)[0]?.c;
}

/** A column that marks a follow-up as done/complete, if any (to exclude those). */
function pickStatusColumn(columns: string[]): string | undefined {
  const lower = new Map(columns.map((c) => [c.toLowerCase(), c]));
  for (const k of ["status", "state", "stage", "completed", "is_completed", "done", "is_done", "resolved"]) {
    const hit = lower.get(k);
    if (hit) return hit;
  }
  return undefined;
}

/** Today's date (YYYY-MM-DD) and tomorrow's, in the user's timezone. */
function dayBounds(timezone: string): { today: string; tomorrow: string; label: string } {
  const now = new Date();
  const fmt = (d: Date) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  const today = fmt(now);
  const tomorrow = fmt(new Date(now.getTime() + 86_400_000));
  const label = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone, weekday: "long", month: "short", day: "numeric",
  }).format(now);
  return { today, tomorrow, label };
}

async function getRows(
  url: string, key: string | Auth, table: string, params: URLSearchParams,
): Promise<any[]> {
  const res = await fetch(`${url}/rest/v1/${table}?${params.toString()}`, {
    headers: authHeaders(key),
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status === 404) throw new ToolError(`Table "${table}" was not found in Compass.`);
  if (!res.ok) throw new ToolError(`Couldn't read "${table}" from Compass.`);
  return res.json();
}

const Val = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const schema = z.object({
  action: z
    .enum(["follow_ups", "list_tables", "recent", "search", "add", "update", "delete"])
    .describe("follow_ups: follow-ups due (default today). list_tables: discover schema. recent: latest rows in a table. search: find rows by text. add: insert a row. update: change rows matching `match`. delete: remove rows matching `match` (user must confirm)."),
  query: z.string().max(100).optional().describe("search: text to look for (name, company, phone, email…)."),
  values: z.record(Val).optional().describe("add/update: column → new value, using the table's real column names (list_tables first if unsure)."),
  match: z.record(Val).optional().describe("update/delete: column → exact value that picks the rows, ideally { id: '…' } from a search."),
  confirmed: z.boolean().optional().describe("delete: true only after the user said yes to deleting exactly these rows."),
  table: z.string().optional().describe("Override the follow-up/CRM table. Auto-detected if omitted."),
  dateColumn: z.string().optional().describe("Override the follow-up-date column. Auto-detected if omitted."),
  scope: z
    .enum(["today", "overdue", "upcoming", "week"])
    .optional()
    .describe("Which follow-ups: today (default), overdue, upcoming, or week (next 7 days)."),
  limit: z.number().int().min(1).max(100).optional().describe("Max rows. Default 50."),
});

export const compassTool: ToolDefinition<z.infer<typeof schema>> = {
  name: "compass",
  description:
    "The user's Infinity Compass CRM (Supabase-backed): read AND run it. 'follow_ups' for 'what are my " +
    "follow-ups today?' (scope: overdue, upcoming, week); 'list_tables' shows tables + columns; 'recent' latest rows; " +
    "'search' finds a contact/lead/deal by text; 'add' inserts (new lead, contact, follow-up, note, deal…); 'update' changes rows " +
    "(stage, status, next follow-up date, notes…) picked by `match` (use the row's id from search); 'delete' only after the user confirms. " +
    "Do what the user asks: look up the table/columns with list_tables first when unsure, find the row with search, then add/update, and say exactly what changed.",
  schema,
  inputSchema: {
    type: "object",
    properties: {
      action: { type: "string", enum: ["follow_ups", "list_tables", "recent", "search", "add", "update", "delete"] },
      query: { type: "string", description: "search: text to find." },
      values: { type: "object", description: "add/update: column → value (real column names)." },
      match: { type: "object", description: "update/delete: column → exact value, e.g. { id: '…' }." },
      confirmed: { type: "boolean", description: "delete: user confirmed." },
      table: { type: "string", description: "Override table (auto-detected if omitted)." },
      dateColumn: { type: "string", description: "Override follow-up date column." },
      scope: { type: "string", enum: ["today", "overdue", "upcoming", "week"] },
      limit: { type: "number", description: "Max rows (1-100)." },
    },
    required: ["action"],
  },
  requiresCapability: "compass",
  activityLabel: "Working in Infinity Compass",
  async execute(input, ctx) {
    const { url, key } = await connect();
    const schemaMap = await fetchSchema(url, key);
    const tables = Object.keys(schemaMap);

    if (input.action === "list_tables") {
      return {
        data: { tables: tables.map((t) => ({ name: t, columns: schemaMap[t] })) },
        summary: tables.length
          ? `Compass has ${tables.length} table${tables.length === 1 ? "" : "s"}: ${tables.slice(0, 12).join(", ")}${tables.length > 12 ? "…" : ""}.`
          : "No tables found in Compass.",
      };
    }

    // Resolve the target table.
    let table = input.table ? ident(input.table, "table") : "";
    if (!table) {
      const ranked = tables.map((t) => ({ t, s: scoreTable(t) })).sort((a, b) => b.s - a.s);
      if (!ranked.length || ranked[0].s === 0) {
        throw new ToolError(
          `Couldn't identify a follow-up table automatically. Available tables: ${tables.slice(0, 15).join(", ") || "(none)"}. ` +
            `Retry with an explicit "table".`,
        );
      }
      table = ranked[0].t;
    }
    const columns = schemaMap[table];
    if (!columns) throw new ToolError(`Table "${table}" doesn't exist in Compass. Available: ${tables.slice(0, 15).join(", ")}.`);

    if (input.action === "search" || input.action === "add" || input.action === "update" || input.action === "delete") {
      return writeOrSearch(url, key, table, columns, input, ctx.activity);
    }

    if (input.action === "recent") {
      const limit = input.limit ?? 20;
      const params = new URLSearchParams({ select: "*", limit: String(limit) });
      const dc = input.dateColumn ? ident(input.dateColumn, "column") : pickFollowUpColumn(columns);
      if (dc) params.set("order", `${dc}.desc`);
      ctx.activity(`Fetching latest ${table}…`);
      const rows = await getRows(url, key, table, params);
      return { data: { table, rows }, summary: `${table}: ${rows.length} recent row${rows.length === 1 ? "" : "s"}.` };
    }

    // follow_ups
    const dateColumn = input.dateColumn ? ident(input.dateColumn, "column") : pickFollowUpColumn(columns);
    if (!dateColumn) {
      throw new ToolError(
        `Couldn't find a follow-up date column in "${table}". Columns: ${columns.slice(0, 20).join(", ")}. ` +
          `Retry with an explicit "dateColumn".`,
      );
    }
    const { today, tomorrow, label } = dayBounds(ctx.timezone);
    const scope = input.scope ?? "today";
    const limit = input.limit ?? 50;

    const params = new URLSearchParams({ select: "*", limit: String(limit), order: `${dateColumn}.asc` });
    let scopeText = "";
    if (scope === "today") {
      params.set(dateColumn, `gte.${today}`);
      params.append(dateColumn, `lt.${tomorrow}`);
      scopeText = `due today (${label})`;
    } else if (scope === "overdue") {
      params.set(dateColumn, `lt.${today}`);
      scopeText = "overdue";
    } else if (scope === "upcoming") {
      params.set(dateColumn, `gte.${tomorrow}`);
      scopeText = "upcoming";
    } else {
      // week: today .. +7 days
      const weekEnd = new Intl.DateTimeFormat("en-CA", {
        timeZone: ctx.timezone, year: "numeric", month: "2-digit", day: "2-digit",
      }).format(new Date(Date.now() + 7 * 86_400_000));
      params.set(dateColumn, `gte.${today}`);
      params.append(dateColumn, `lt.${weekEnd}`);
      scopeText = "in the next 7 days";
    }

    ctx.activity(`Finding follow-ups ${scopeText}…`);
    const rows = await getRows(url, key, table, params);

    // Best-effort: drop rows whose status column reads completed/done.
    const statusCol = pickStatusColumn(columns);
    const active = statusCol
      ? rows.filter((r) => !/^(done|complete|completed|closed|resolved|true)$/i.test(String(r?.[statusCol] ?? "")))
      : rows;

    return {
      data: {
        table, dateColumn, scope, date: today, statusColumn: statusCol ?? null,
        count: active.length, followUps: active,
      },
      summary:
        active.length === 0
          ? `No follow-ups ${scopeText}.`
          : `${active.length} follow-up${active.length === 1 ? "" : "s"} ${scopeText}.`,
    };
  },
};

type Input = z.infer<typeof schema>;
const SEARCHABLE = /name|title|company|business|email|phone|mobile|contact|city|area|note|status|stage|description/i;

function checkCols(obj: Record<string, unknown>, columns: string[], what: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    ident(k, "column");
    if (!columns.includes(k)) throw new ToolError(`"${k}" isn't a column of this table (${what}). Columns: ${columns.slice(0, 30).join(", ")}.`);
    out[k] = v;
  }
  return out;
}

const eqParams = (match: Record<string, unknown>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(match)) p.append(k, v === null ? "is.null" : `eq.${String(v)}`);
  return p;
};

/** search / add / update / delete on one Compass table. Exported for tests. */
export async function writeOrSearch(url: string, key: string | Auth, table: string, columns: string[], input: Input, activity: (s: string) => void = () => {}) {
  const base = `${url}/rest/v1/${table}`;
  const json = { ...authHeaders(key), "Content-Type": "application/json", Prefer: "return=representation" };

  if (input.action === "search") {
    const q = String(input.query ?? "").replace(/[(),"*\\]/g, " ").trim();
    if (!q) throw new ToolError("What should I search for?");
    const cols = columns.filter((c) => SEARCHABLE.test(c));
    if (!cols.length) throw new ToolError(`No text columns to search in "${table}". Columns: ${columns.slice(0, 30).join(", ")}.`);
    const params = new URLSearchParams({ select: "*", limit: String(input.limit ?? 20), or: `(${cols.map((c) => `${c}.ilike."*${q}*"`).join(",")})` });
    activity(`Searching ${table} for "${q}"…`);
    const rows = await getRows(url, key, table, params);
    return { data: { table, query: q, rows }, summary: rows.length ? `Found ${rows.length} in ${table}.` : `Nothing in ${table} matches "${q}".` };
  }

  if (input.action === "add") {
    const values = checkCols(input.values ?? {}, columns, "add");
    if (!Object.keys(values).length) throw new ToolError("Nothing to add — give the values.");
    activity(`Adding to ${table}…`);
    const res = await fetch(base, { method: "POST", headers: json, body: JSON.stringify(values), signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new ToolError(`Compass didn't accept the new ${table} row: ${(await res.text()).slice(0, 300)}`);
    const rows = await res.json();
    return { data: { table, added: rows }, summary: `Added to ${table}.` };
  }

  // update / delete: pick rows by exact match, never the whole table
  const match = checkCols(input.match ?? {}, columns, "match");
  if (!Object.keys(match).length) throw new ToolError("Say which row — search first and use its id in `match`.");
  const max = input.action === "delete" ? 5 : 20;
  const hit = await getRows(url, key, table, (() => { const p = eqParams(match); p.set("select", "*"); p.set("limit", String(max + 1)); return p; })());
  if (!hit.length) throw new ToolError(`No ${table} row matches that.`);
  if (hit.length > max) throw new ToolError(`That matches more than ${max} rows in ${table} — narrow it down (use the row's id).`);

  if (input.action === "delete") {
    if (!input.confirmed) return { data: { table, wouldDelete: hit, needsConfirmation: true }, summary: `This would delete ${hit.length} row${hit.length === 1 ? "" : "s"} from ${table} — ask the user to confirm.` };
    activity(`Deleting from ${table}…`);
    const res = await fetch(`${base}?${eqParams(match)}`, { method: "DELETE", headers: json, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new ToolError(`Compass didn't delete it: ${(await res.text()).slice(0, 300)}`);
    return { data: { table, deleted: await res.json() }, summary: `Deleted ${hit.length} from ${table}.` };
  }

  const values = checkCols(input.values ?? {}, columns, "update");
  if (!Object.keys(values).length) throw new ToolError("What should change? Give the new values.");
  activity(`Updating ${table}…`);
  const res = await fetch(`${base}?${eqParams(match)}`, { method: "PATCH", headers: json, body: JSON.stringify(values), signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new ToolError(`Compass didn't accept the change: ${(await res.text()).slice(0, 300)}`);
  const rows = await res.json();
  return { data: { table, before: hit, after: rows }, summary: `Updated ${rows.length} in ${table}.` };
}
