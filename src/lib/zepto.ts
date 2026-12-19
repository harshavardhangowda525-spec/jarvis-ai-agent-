import { harvestImages, zeptoReceipt } from "./zepto-bill";
import "server-only";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { env } from "./env";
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
const g = globalThis as typeof globalThis & { jarvisZepto?: { states: Map<string, Pending>; tools: Map<string, { fp: string; list: Promise<Tool[]>; session?: string; device?: string; deviceHeader?: string; useInstallation?: boolean; asked?: boolean }>; reviews: Map<string, Review> } };
const store = (g.jarvisZepto ??= { states: new Map(), tools: new Map(), reviews: new Map() });
const random = () => randomBytes(32).toString("base64url");

/** Zepto's only order tool JARVIS may use: cash on delivery (create_order). Wallet / UPI / online-payment ones never. */
export const COD_TOOL = "create_order";
/** Tools that spend money: never called from browsing, only via placeZepto after a yes. Pure (tested). */
export function spendsMoney(name: string): boolean {
  const n = name.toLowerCase();
  if (/^(get|list|search|view|show|lookup|fetch|track|find)_/.test(n) || /payment_?(methods|options)/.test(n)) return false;
  return /(order|place|confirm|submit|complete|pay|purchase|buy|checkout|wallet|reserve)/.test(n) && !/^(update_drop_zone|select_|add_saved|update_cart|update_user)/.test(n);
}
/** Browsing may ask Zepto for the cash-on-delivery PREVIEW (the bill): create_order with confirmOrder off, no Zepto Cash. Pure (tested). */
export function isPreview(name: string, args: Record<string, unknown>): boolean {
  return name === COD_TOOL && args.confirmOrder !== true && args.useZeptoCash !== true;
}
/** The arguments placed for real: cash on delivery, confirmOrder on, Zepto Cash off. Pure (tested). */
export function codArgs(args: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { confirmOrder: true, useZeptoCash: false };
  if (typeof args.userAddressId === "string") out.userAddressId = args.userAddressId;
  if (typeof args.riderTip === "number" && args.riderTip >= 0 && args.riderTip <= 100) out.riderTip = args.riderTip;
  return out;
}
/** Kept for the older (name + args) checks: cash on delivery only. Pure (tested). */
export function cashOnly(args: Record<string, unknown>): boolean {
  if (args.useZeptoCash === true) return false;
  const pay = Object.entries(args).filter(([k]) => /pay|method|mode|tender|instrument/i.test(k)).map(([, v]) => String(v).toLowerCase());
  if (pay.some((v) => /upi|card|wallet|zepto.?cash|reserve|online|net.?bank|razorpay|credit|debit/.test(v))) return false;
  return pay.some((v) => /\b(cod|cash|cash.?on.?delivery|pay.?on.?delivery)\b/.test(v));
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
  store.reviews.delete(uid);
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

const DEVICE_ERROR = "Zepto could not verify this device. Open Zepto on your phone, check the signed-in account, then reconnect it in JARVIS Settings → Integrations. Never share an OTP or device ID in chat.";

// A private, stable identifier for this JARVIS client installation and user.
// Only use it for client identifiers, never as a Zepto-issued verification token.
function clientDevice(uid: string) {
  if (!env.authSecret) return undefined;
  const bytes = createHmac("sha256", env.authSecret).update("jarvis/zepto/client/v1/" + uid).digest();
  bytes[6] = (bytes[6] & 15) | 0x80;
  bytes[8] = (bytes[8] & 63) | 0x80;
  const h = bytes.subarray(0, 16).toString("hex");
  return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join("-");
}
const deviceProblem = (value: unknown) => /device[_ -]?id|device identifier/i.test(JSON.stringify(value) ?? "");
// A successful answer that only *mentions* a device id is not a failure; only treat it as one when it reads like an error.
const deviceFailure = (value: unknown) => deviceProblem(value) && /invalid|missing|required|not (?:found|verified|recogni[sz]ed|registered)|unverified|unknown|mismatch|expired|verify/i.test(JSON.stringify(value) ?? "");
/** Pull a device id out of whatever get_device_id returned (bare string, "Device ID: x", or an object). */
function pickDevice(value: unknown): string | undefined {
  if (typeof value === "string") {
    const t = value.trim();
    return deviceValue(t) ?? deviceValue(t.match(/device[_ -]?id\W{0,4}\s*["'`]?([a-zA-Z0-9._:=-]{6,256})/i)?.[1]);
  }
  if (value && typeof value === "object") {
    const o = value as Record<string, unknown>;
    return responseDevice(o) ?? deviceValue(o.id) ?? pickDevice(o.text ?? o.message ?? o.content);
  }
}
function deviceValue(value: unknown) {
  return typeof value === "string" && /^[a-zA-Z0-9._:=-]{1,256}$/.test(value) ? value : undefined;
}

// Only accept IDs from Zepto's authenticated response envelope. Never copy
// arbitrary product descriptions, user-supplied IDs or a different user's ID.
function responseDevice(value: unknown): string | undefined {
  if (!value || typeof value !== "object") return;
  const o = value as Record<string, unknown>;
  return deviceValue(o.deviceId ?? o.device_id) ?? responseDevice(o.data) ?? responseDevice(o.result);
}

async function client(uid: string) {
  let token = await access(uid, "zepto");
  const fp = createHash("sha256").update(token).digest("hex");
  let entry = store.tools.get(uid);
  const version = "2025-06-18";
  const installation = clientDevice(uid);
  const rpc = async (method: string, params: object, retry = true): Promise<unknown> => {
    const id = method.startsWith("notifications/") ? undefined : random();
    const r = await fetch(ZEPTO_MCP, { method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(25_000),
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: `Bearer ${token}`,
        // Only send a device id Zepto itself gave us; a self-made one is what Zepto refuses to verify.
        ...(entry?.device ? { [entry.deviceHeader ?? "X-Device-Id"]: entry.device } : entry?.useInstallation && installation ? { "X-Device-Id": installation } : {}),
        ...(method === "initialize" ? {} : { "MCP-Protocol-Version": version }), ...(entry?.session ? { "Mcp-Session-Id": entry.session } : {}) },
      body: JSON.stringify({ jsonrpc: "2.0", ...(id ? { id } : {}), method, params }) });
    if (entry && r.ok) {
      for (const h of ["x-device-id", "device-id", "deviceid"]) {
        const value = deviceValue(r.headers.get(h));
        if (value) { entry.device = value; entry.deviceHeader = h; break; }
      }
    }
    const session = r.headers.get("mcp-session-id");
    if (session && entry) entry.session = session;
    if (r.status === 401 && deviceProblem(await r.clone().text())) throw new Error(DEVICE_ERROR);
    if (r.status === 401) {
      if (store.tools.get(uid) === entry) store.tools.delete(uid);
      if (!retry) throw new Error("Reconnect Zepto");
      token = await access(uid, "zepto", token);
      // A cart write or checkout must never be automatically replayed.
      if (method === "tools/call") throw new Error("Zepto sign-in refreshed. Check the cart and order history before trying again.");
      return rpc(method, params, false);
    }
    if (r.status === 404 && entry?.session) {
      store.tools.delete(uid);
      throw new Error("Zepto session expired. Open the cart and review it again.");
    }
    if (!r.ok && [400, 403, 422].includes(r.status) && deviceProblem(await r.text())) throw new Error(DEVICE_ERROR);
    if (!r.ok && r.status !== 202) throw new Error(`Zepto HTTP ${r.status}`);
    if (!id) return null;
    const j = readRpc(await r.text(), r.headers.get("content-type"));
    if (j?.error && deviceProblem(j.error)) throw new Error(DEVICE_ERROR);
    if (!j || j.error || !j.result) throw new Error("Zepto protocol error");
    return j.result;
  };
  if (!entry || entry.fp !== fp) {
    entry = { fp, list: Promise.resolve([]) };
    store.tools.set(uid, entry);
    entry.list = (async () => {
      const init = await rpc("initialize", { protocolVersion: version, capabilities: {}, clientInfo: { name: "jarvis", version: "1.0" } });
      entry!.device ??= responseDevice(init);
      await rpc("notifications/initialized", {});
      const list: Tool[] = [];
      let cursor: string | undefined;
      do {
        const page = (await rpc("tools/list", cursor ? { cursor } : {})) as { tools: Tool[]; nextCursor?: string };
        list.push(...page.tools); cursor = page.nextCursor;
      } while (cursor && list.length < 200);
      return list;
    })().catch((e) => { if (store.tools.get(uid) === entry) store.tools.delete(uid); throw e; });
  }
  const tools: Promise<Tool[]> = entry.list;
  const invoke = async (name: string, args: object) => {
    const res = (await rpc("tools/call", { name, arguments: args })) as { isError?: boolean; structuredContent?: Record<string, unknown>; content?: { text?: string }[] };
    const text = (res.content ?? []).map((c) => c.text ?? "").join("\n");
    if (res.isError) throw new Error(name !== "get_device_id" && deviceProblem(res) ? DEVICE_ERROR : text.slice(0, 300) || "Zepto tool failed");
    let result: unknown = res.structuredContent;
    if (!res.structuredContent || !Object.keys(res.structuredContent).length) {
      try { result = JSON.parse(text); } catch { result = text; }
    }
    if (name === "get_device_id") {
      const found = pickDevice(result) ?? pickDevice(text);
      if (found) entry!.device = found;
      return { available: !!found };
    }
    if (typeof result === "string" && deviceFailure(result)) throw new Error(DEVICE_ERROR);
    if (result && typeof result === "object") {
      const obj = result as Record<string, unknown>;
      if (obj.error ? deviceProblem(obj.error) : deviceFailure(obj.message)) throw new Error(DEVICE_ERROR);
      entry!.device = responseDevice(obj) ?? entry!.device;
      // Keep the device identifier out of tool history, model prompts and review summaries.
      return JSON.parse(JSON.stringify(obj, (key, v) => /^device_?id$/i.test(key) ? undefined : v));
    }
    return result;
  };
  // Ask Zepto (once per session) for the device id tied to this account.
  const learnDevice = async (list: Tool[]) => {
    if (entry!.device || entry!.asked) return;
    entry!.asked = true;
    const lookup = list.find(t => t.name === "get_device_id");
    const spec = lookup?.inputSchema as { required?: string[] } | undefined;
    if (lookup && !spec?.required?.length) await invoke(lookup.name, {}).catch(() => undefined);
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const call = async (name: string, args: object): Promise<any> => {
    const list = await tools;
    const tool = list.find((t: Tool) => t.name === name);
    if (!tool) throw new Error(`Zepto has no tool called ${name}`);
    const schema = tool.inputSchema as { properties?: Record<string, unknown>; required?: string[] } | undefined;
    const field = Object.keys(schema?.properties ?? {}).find(k => /^device_?id$/i.test(k));
    // A field Zepto says must be its own verified/issued id is never filled with a self-made one.
    const verifiedOnly = !!field && /verified|registered|issued|attest|physical|hardware|from zepto/i.test((schema?.properties?.[field] as { description?: string } | undefined)?.description ?? "");
    const build = () => {
      const safe: Record<string, unknown> = Object.fromEntries(Object.entries(args).filter(([k]) => !/^device_?id$/i.test(k)));
      if (field) {
        const specField = schema?.properties?.[field] as { description?: string; format?: string } | undefined;
        const description = specField?.description ?? "";
        const clientId = !/verified|registered|issued|attest|physical|hardware|from zepto/i.test(description) &&
          (specField?.format === "uuid" || /client.generated|installation|generate.*uuid/i.test(description)) ? installation : undefined;
        const value = entry!.device ?? clientId ?? (entry!.useInstallation ? installation : undefined);
        if (value) safe[field] = value;
        else if (schema?.required?.includes(field)) throw new Error(DEVICE_ERROR);
      }
      return safe;
    };
    if (field) await learnDevice(list);
    try {
      return await invoke(name, build());
    } catch (e) {
      if ((e as Error).message !== DEVICE_ERROR || name === "get_device_id") throw e;
      // Zepto refused the device: fetch its own id, then (last resort) the stable install id, and retry.
      // Safe to retry: a device rejection means Zepto did nothing with the first request.
      const before = entry!.device;
      if (!entry!.asked) await learnDevice(list);
      if (entry!.device && entry!.device !== before) return invoke(name, build());
      if (!verifiedOnly && !entry!.useInstallation && installation) { entry!.useInstallation = true; return invoke(name, build()); }
      throw e;
    }
  };
  return { tools, call };
}

/** Browse / cart / history. No name → the list of what Zepto can do (with each tool's inputs). */
export async function runZepto(uid: string, name?: string, args: Record<string, unknown> = {}) {
  const c = await client(uid);
  if (!name) return (await c.tools).map((t: Tool) => ({ name: t.name, description: (t.description ?? "").slice(0, 300), inputSchema: t.inputSchema, spendsMoney: spendsMoney(t.name) }));
  // the cash-on-delivery preview (the bill, nothing placed) is fine; anything that places or pays is not
  if (spendsMoney(name) && !isPreview(name, args)) throw new Error("ORDER_STEP");
  const result = await c.call(name, name === COD_TOOL ? { ...codArgs(args), confirmOrder: false } : args);
  try { harvestImages(result, imagesOf(uid)); } catch { /* photos are a nice-to-have */ }
  return result;
}

const imageStore = ((globalThis as typeof globalThis & { jarvisZeptoImages?: Map<string, Map<string, string>> }).jarvisZeptoImages ??= new Map());
function imagesOf(uid: string) {
  let m = imageStore.get(uid);
  if (!m) { m = new Map(); imageStore.set(uid, m); }
  return m;
}
/** The bill as a receipt for the pop-up (items with Zepto's photos, fees, total). */
export function receiptFor(uid: string, bill: unknown) {
  try { return zeptoReceipt(bill, imagesOf(uid)); } catch { return null; }
}

/** Step 1 of an order: remember exactly what would be placed (cash on delivery), for your yes. */
export function prepareZeptoOrder(uid: string, name: string, args: Record<string, unknown>, bill: unknown) {
  if (name !== COD_TOOL) throw new Error(spendsMoney(name) ? "CASH_ONLY" : "Not an order tool");
  if (args.useZeptoCash === true) throw new Error("CASH_ONLY");
  args = codArgs(args);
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
  if (r.name !== COD_TOOL || r.args.useZeptoCash !== false || r.args.confirmOrder !== true) throw new Error("CASH_ONLY");
  const placed = await (await client(uid)).call(r.name, r.args);
  if (!orderIdOf(placed) || placed?.error || placed?.success === false)
    throw new Error("Zepto did not return a confirmed order. Check your order history before trying again.");
  return placed;
}

/* ── "Your Zepto order is 2 minutes away" — JARVIS phones you ───────────────────────────────────────────── */

type Watch = { id: string; at: string; called?: boolean; done?: boolean };
/** Zepto's order id from its create_order answer, whatever the shape. Pure (tested). */
export function orderIdOf(v: unknown): string | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  for (const k of ["orderId", "order_id", "orderCode", "id"]) if (typeof o[k] === "string" || typeof o[k] === "number") return String(o[k]);
  for (const k of ["order", "data", "result"]) { const x = orderIdOf(o[k]); if (x) return x; }
  return null;
}
/**
 * How far the order is from Zepto's order details: "arriving" (≤ 2 minutes or the rider is at / near you),
 * "over" (delivered / cancelled) or null (still on its way). Pure (tested).
 */
export function arrival(detail: unknown): "arriving" | "over" | null {
  const text = JSON.stringify(detail ?? "").toLowerCase();
  if (/"(status|orderstatus|state)"\s*:\s*"[^"]*(delivered|cancel|failed|refund)/.test(text)) return "over";
  if (/arriv(ing|ed)|reached|nearby|at (your )?(door|location|gate)|almost there|2 min/.test(text)) return "arriving";
  const mins = [...text.matchAll(/"(eta|etainmins|eta_minutes|etaminutes|minutesleft|minutes_left|timeleft|time_left|remainingtime|deliveryeta)[a-z_]*"\s*:\s*"?(\d+(?:\.\d+)?)/g)].map((m) => Number(m[2]));
  return mins.some((m) => m <= 2) ? "arriving" : null;
}

async function watches(uid: string): Promise<Watch[]> {
  const { getDb } = await import("@/lib/db");
  const row = await getDb().integration.findUnique({ where: { userId_provider: { userId: uid, provider: "zepto_watch" } }, select: { metadata: true } });
  return ((row?.metadata as { orders?: Watch[] } | null)?.orders ?? []).filter((w) => Date.now() - Date.parse(w.at) < 3 * 3600_000);
}
async function saveWatches(uid: string, orders: Watch[]) {
  const { getDb } = await import("@/lib/db");
  const metadata = { orders: orders.slice(-10) } as never;
  await getDb().integration.upsert({ where: { userId_provider: { userId: uid, provider: "zepto_watch" } }, create: { userId: uid, provider: "zepto_watch", status: "connected", metadata }, update: { metadata } });
}
/** After an order is placed: start watching it. */
export async function watchZeptoOrder(uid: string, placed: unknown) {
  const id = orderIdOf(placed);
  if (!id) return;
  await saveWatches(uid, [...(await watches(uid)).filter((w) => w.id !== id), { id, at: new Date().toISOString() }]);
}
/** Checked about once a minute while an order is on its way (the orb asks every few seconds; this throttles itself). */
export async function zeptoArrivalTick(uid: string) {
  const g = globalThis as unknown as { __zeptoTick?: number };
  if (Date.now() - (g.__zeptoTick ?? 0) < 55_000) return;
  g.__zeptoTick = Date.now();
  const list = await watches(uid);
  const live = list.filter((w) => !w.called && !w.done);
  if (!live.length) return;
  const c = await client(uid);
  let changed = false;
  for (const w of live) {
    const d = await c.call("get_order_detail", { orderId: w.id }).catch(() => null);
    const a = arrival(d);
    if (a === "over") { w.done = true; changed = true; continue; }
    if (a !== "arriving") continue;
    w.called = true; changed = true;
    const { placeCall, ownerPhone, ownerFirstName } = await import("@/lib/calls/sarvam-agent");
    const to = ownerPhone();
    if (to) await placeCall(uid, { kind: "alert", to, purpose: "your Zepto order is about 2 minutes away — please be ready to collect it and keep the cash ready (cash on delivery)", ownerName: await ownerFirstName(uid) })
      .catch((e) => console.warn("[zepto] arrival call:", (e as Error).message));
  }
  if (changed) await saveWatches(uid, list);
}
