import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { access, exchange, saveGrant } from "./integrations/grants";

/**
 * Zepto's official MCP server (mcp.zepto.co.in): search, cart, order history and orders — you sign in once with your
 * phone number + OTP on Zepto's own page (OAuth 2.1 + PKCE), no API key. Same shape as Swiggy:
 *  - browsing and cart changes go through `runZepto`;
 *  - anything that spends money (placing an order, paying) is blocked there and only happens through
 *    `placeZepto`, after your yes, and only with CASH ON DELIVERY (never UPI, cards, wallet or Zepto Cash).
 */
export const ZEPTO_MCP = "https://mcp.zepto.co.in/mcp";
const AUTH = "https://auth.zepto.co.in";
const RESOURCE = "https://mcp.zepto.co.in";
export const zeptoCallback = "http://localhost:3000/api/zepto";
const SCOPES = ["tools:read", "tools:write", "dev.ucp.shopping.cart:manage", "dev.ucp.shopping.catalog.search:read", "dev.ucp.shopping.catalog.lookup:read",
  "dev.ucp.common.location.search:read", "dev.ucp.common.location.lookup:read", "dev.ucp.shopping.order:manage", "dev.ucp.shopping.checkout:manage"].join(" ");

type Tool = { name: string; description?: string; inputSchema?: unknown };
type Pending = { verifier: string; client: string; uid: string; expires: number };
type Review = { name: string; args: Record<string, unknown>; summary: string; nonce: string; expires: number };
const g = globalThis as typeof globalThis & { jarvisZepto?: { states: Map<string, Pending>; tools: Map<string, { fp: string; list: Promise<Tool[]>; session?: string }>; reviews: Map<string, Review> } };
const store = (g.jarvisZepto ??= { states: new Map(), tools: new Map(), reviews: new Map() });
const random = () => randomBytes(32).toString("base64url");

/** Tools that spend money: never called from browsing, only via placeZepto after a yes. Pure (tested). */
export function spendsMoney(name: string): boolean {
  const n = name.toLowerCase();
  if (/^(get|list|search|view|show|lookup|fetch|track|find)_/.test(n) || /(payment_?(methods|options)|preview|summary|estimate|quote)/.test(n)) return false;
  return /(place|confirm|submit|complete|pay|purchase|buy|create_?order|checkout)/.test(n);
}

/**
 * The arguments must pick cash on delivery and nothing else (no UPI, card, wallet, Zepto Cash, reserve pay).
 * Pure (tested).
 */
export function cashOnly(args: Record<string, unknown>): boolean {
  const words: string[] = [];
  const walk = (v: unknown, k = "") => {
    if (typeof v === "string") words.push(`${k}=${v}`.toLowerCase());
    else if (Array.isArray(v)) v.forEach((x) => walk(x, k));
    else if (v && typeof v === "object") for (const [kk, x] of Object.entries(v)) walk(x, kk);
  };
  walk(args);
  const pay = words.filter((w) => /pay|method|mode|tender|instrument/.test(w.split("=")[0]));
  if (!pay.length) return false;
  if (pay.some((w) => /upi|card|wallet|zepto.?cash|reserve|online|net.?bank|razorpay|credit|debit/.test(w.split("=")[1]))) return false;
  return pay.some((w) => /\b(cod|cash|cash.?on.?delivery|pay.?on.?delivery)\b/.test(w.split("=")[1]));
}

export async function connectZepto(uid: string, code: string | null, state: string | null): Promise<string | null> {
  for (const [k, v] of store.states) if (v.expires < Date.now()) store.states.delete(k);
  if (!code && !state) {
    const r = await fetch(`${AUTH}/register`, { method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ client_name: "Jarvis Local", redirect_uris: [zeptoCallback], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" }) });
    const reg = await r.json().catch(() => null);
    if (!r.ok || !reg?.client_id) throw new Error("Zepto registration failed");
    const verifier = random(), key = random();
    store.states.set(key, { verifier, client: reg.client_id, uid, expires: Date.now() + 600_000 });
    return `${AUTH}/authorize?` + new URLSearchParams({ response_type: "code", client_id: reg.client_id, redirect_uri: zeptoCallback, scope: SCOPES, state: key,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", resource: RESOURCE });
  }
  const p = state ? store.states.get(state) : undefined;
  if (!state || !p || p.uid !== uid || !code) throw new Error("Invalid OAuth state");
  store.states.delete(state);
  const grant = await exchange("zepto", { grant_type: "authorization_code", client_id: p.client, code, code_verifier: p.verifier, redirect_uri: zeptoCallback, resource: RESOURCE });
  await saveGrant(uid, "zepto", grant, p.client);
  store.tools.delete(uid);
  return null;
}

/** One JSON-RPC answer from a JSON or event-stream reply. */
export function readRpc(body: string, contentType: string | null): { id?: unknown; result?: unknown; error?: unknown } | null {
  if (/event-stream/.test(contentType ?? "")) {
    const data = body.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).filter(Boolean);
    for (const d of data.reverse()) { try { const j = JSON.parse(d); if (j && (j.result || j.error)) return j; } catch { /* next */ } }
    return null;
  }
  try { return JSON.parse(body); } catch { return null; }
}

async function client(uid: string) {
  let token = await access(uid, "zepto");
  const fp = createHash("sha256").update(token).digest("hex");
  let entry = store.tools.get(uid);
  const version = "2025-06-18";
  const rpc = async (method: string, params: object, retry = true): Promise<unknown> => {
    const id = method.startsWith("notifications/") ? undefined : random();
    const r = await fetch(ZEPTO_MCP, { method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(25_000),
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: `Bearer ${token}`,
        ...(method === "initialize" ? {} : { "MCP-Protocol-Version": version }), ...(entry?.session ? { "Mcp-Session-Id": entry.session } : {}) },
      body: JSON.stringify({ jsonrpc: "2.0", ...(id ? { id } : {}), method, params }) });
    const session = r.headers.get("mcp-session-id");
    if (session && entry) entry.session = session;
    if (r.status === 401 && retry && method !== "tools/call") { token = await access(uid, "zepto", token); return rpc(method, params, false); }
    if (r.status === 401) throw new Error("Reconnect Zepto");
    if (r.status === 404 && entry?.session && method !== "tools/call") { entry.session = undefined; return rpc(method, params, false); }
    if (!r.ok && r.status !== 202) throw new Error(`Zepto HTTP ${r.status}`);
    if (!id) return null;
    const j = readRpc(await r.text(), r.headers.get("content-type"));
    if (!j || j.error || !j.result) throw new Error("Zepto protocol error");
    return j.result;
  };
  if (!entry || entry.fp !== fp) {
    entry = { fp, list: Promise.resolve([]) };
    store.tools.set(uid, entry);
    entry.list = (async () => {
      await rpc("initialize", { protocolVersion: version, capabilities: {}, clientInfo: { name: "jarvis", version: "1.0" } });
      await rpc("notifications/initialized", {});
      const list: Tool[] = [];
      let cursor: string | undefined;
      do {
        const page = (await rpc("tools/list", cursor ? { cursor } : {})) as { tools: Tool[]; nextCursor?: string };
        list.push(...page.tools); cursor = page.nextCursor;
      } while (cursor && list.length < 200);
      return list;
    })().catch((e) => { store.tools.delete(uid); throw e; });
  }
  const tools = entry.list;
  const call = async (name: string, args: object) => {
    if (!(await tools).some((t: Tool) => t.name === name)) throw new Error(`Zepto has no tool called ${name}`);
    const res = (await rpc("tools/call", { name, arguments: args })) as { isError?: boolean; structuredContent?: Record<string, unknown>; content?: { text?: string }[] };
    const text = (res.content ?? []).map((c) => c.text ?? "").join("\n");
    if (res.isError) throw new Error(text.slice(0, 300) || "Zepto tool failed");
    if (res.structuredContent && Object.keys(res.structuredContent).length) return res.structuredContent;
    try { return JSON.parse(text); } catch { return text; }
  };
  return { tools, call };
}

/** Browse / cart / history. No name → the list of what Zepto can do (with each tool's inputs). */
export async function runZepto(uid: string, name?: string, args: Record<string, unknown> = {}) {
  const c = await client(uid);
  if (!name) return (await c.tools).map((t: Tool) => ({ name: t.name, description: (t.description ?? "").slice(0, 300), inputSchema: t.inputSchema, spendsMoney: spendsMoney(t.name) }));
  if (spendsMoney(name)) throw new Error("ORDER_STEP");
  return c.call(name, args);
}

/** Step 1 of an order: remember exactly what would be placed (cash on delivery), for your yes. */
export function prepareZeptoOrder(uid: string, name: string, args: Record<string, unknown>, bill: unknown) {
  if (!spendsMoney(name)) throw new Error("Not an order tool");
  if (!cashOnly(args)) throw new Error("CASH_ONLY");
  const nonce = random();
  const summary = JSON.stringify({ tool: name, args, bill }, null, 2);
  store.reviews.set(uid, { name, args, summary, nonce, expires: Date.now() + 300_000 });
  return { nonce, summary };
}

/** Step 2: place it — only the exact order you said yes to, once, within 5 minutes. */
export async function placeZepto(uid: string, nonce: string) {
  const r = store.reviews.get(uid);
  if (!r || r.nonce !== nonce || r.expires < Date.now()) throw new Error("Review expired");
  store.reviews.delete(uid);
  if (!cashOnly(r.args)) throw new Error("CASH_ONLY");
  return (await client(uid)).call(r.name, r.args);
}
