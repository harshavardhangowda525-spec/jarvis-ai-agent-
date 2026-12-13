import "server-only";
import { access, exchange, saveGrant } from "./integrations/grants";
import { createHash, randomBytes } from "node:crypto";

export const domains = ["food","im","dineout","scenes"] as const;
export type Domain = typeof domains[number];
const allowed: Record<Domain,string[]> = {
  food: "get_addresses search_restaurants search_menu get_restaurant_menu get_food_cart update_food_cart get_food_delivery_status get_food_orders get_food_order_details track_food_order get_payment_options".split(" "),
  im: "get_addresses search_products get_cart update_cart get_orders get_delivery_status track_order get_payment_options".split(" "),
  dineout: "search_restaurants_dineout get_restaurant_details get_available_slots get_booking_status".split(" "),
  scenes: "discover_events get_event_details get_event_venue_info get_events_collection get_saved_locations search_events list_event_shows get_event_booking_status".split(" "),
};
type Tool = { name:string; inputSchema:unknown };
type Session = { fingerprint:string; expires:number; lists:Map<Domain,Promise<Tool[]>> };
type State = { uid:string; verifier:string; client:string; expires:number };
type Delivery = {domain:"food"|"im";addressId:string};
type Table = {restaurantId:string;date:string;latitude:number;longitude:number;guestCount:number;slotId:number;itemId:string;reservationTime:number};
type Review = (Delivery | {domain:"dineout";table:Table}) & {summary:string;nonce:string;expires:number};
const globalStore = globalThis as typeof globalThis & { jarvisSwiggy?: {
  sessions: Map<string,Session>; states: Map<string,State>; reviews:Map<string,Review>; busy:Set<string> } };
const store: NonNullable<typeof globalStore.jarvisSwiggy> = globalStore.jarvisSwiggy ??= { sessions:new Map<string,Session>(), states:new Map<string,State>(), reviews:new Map<string,Review>(), busy:new Set<string>() };
const random = () => randomBytes(32).toString("base64url");
const root = "https://mcp.swiggy.com/";
export const callback = "http://localhost:3000/api/swiggy";
class Unauthorized extends Error {}
async function post(path:string, data:unknown, headers:Record<string,string> = {}) {
  const response = await fetch(root + path, { method:"POST", redirect:"error", cache:"no-store",
    headers:{"Content-Type":"application/json", ...headers}, body:JSON.stringify(data), signal:AbortSignal.timeout(15000) });
  if (response.status===401) throw new Unauthorized();
  if (!response.ok) throw new Error("Swiggy HTTP " + response.status);
  return response.status === 202 || response.status === 204 ? null : response.json();
}
function prune() {
  for (const map of [store.states,store.sessions,store.reviews])
    for (const [key,value] of map) if (value.expires <= Date.now()) map.delete(key);
}
export async function connect(uid:string, code:string|null, state:string|null) {
  prune();
  if (!code && !state) {
    const registration = await post("auth/register",{client_name:"Jarvis Local",redirect_uris:[callback],
      grant_types:["authorization_code"],response_types:["code"],token_endpoint_auth_method:"none"});
    if (!registration?.client_id) throw new Error("Registration failed");
    const verifier = random(), key = random();
    store.states.set(key,{uid,verifier,client:registration.client_id,expires:Date.now()+600000});
    return root + "auth/authorize?" + new URLSearchParams({client_id:registration.client_id,
      response_type:"code", redirect_uri:callback, scope:"mcp:tools",state:key,
      code_challenge_method:"S256",code_challenge:createHash("sha256").update(verifier).digest("base64url")});
  }
  const pending = state && store.states.get(state);
  if (!state || !pending || pending.uid !== uid || !code) throw new Error("Invalid OAuth state");
  store.states.delete(state);
  const result = await exchange("swiggy",{grant_type:"authorization_code",client_id:pending.client,code,
    code_verifier:pending.verifier,redirect_uri:callback});
  if (!result?.access_token || !(Number(result.expires_in)>0)) throw new Error("Authorization failed");
  if (store.busy.has(uid)) throw new Error("Checkout in progress");
  store.reviews.delete(uid);
  await saveGrant(uid,"swiggy",result,pending.client);
  store.sessions.delete(uid);
  await Promise.allSettled(domains.map(async domain => (await client(uid,domain)).tools));
  return null;
}
async function client(uid:string, domain:Domain) {
  prune();
  if (!domains.includes(domain)) throw new Error("Invalid domain");
  let token = await access(uid,"swiggy");
  const fingerprint = createHash("sha256").update(token).digest("hex");
  const cached = store.sessions.get(uid);
  const session:Session = cached?.fingerprint === fingerprint ? cached :
    {fingerprint,expires:Date.now()+300000,lists:new Map()};
  store.sessions.set(uid,session);
  const version = "2025-06-18";
  async function rpc(method:string,params:object) {
    const id = method === "notifications/initialized" ? undefined : random();
    const send = () => post(domain,{jsonrpc:"2.0",id,method,params},{
      Authorization:"Bearer " + token,Accept:"application/json, text/event-stream",
      ...(method==="initialize" ? {} : {"MCP-Protocol-Version":version})});
    const reply = await send().catch(async e => {
      if (!(e instanceof Unauthorized)) throw e;
      token = await access(uid,"swiggy",token);
      // Never replay a submitted purchase, booking, or cart mutation.
      if (method==="tools/call") throw e;
      return send();
    });
    if (!id) return;
    if (reply?.id !== id || reply?.error || !reply?.result) throw new Error("Swiggy protocol error");
    return reply.result;
  }
  async function discover() {
    const hello = await rpc("initialize",{protocolVersion:version,capabilities:{},clientInfo:{name:"jarvis",version:"1.0"}});
    if (hello.protocolVersion !== version) throw new Error("Unsupported protocol");
    await rpc("notifications/initialized",{});
    const list:Tool[] = [];
    let cursor:string|undefined;
    do {
      const page = await rpc("tools/list",cursor ? {cursor} : {});
      list.push(...page.tools);
      cursor = page.nextCursor;
      if (list.length > 256 || (cursor && !page.tools.length)) throw new Error("Invalid catalogue");
    } while (cursor);
    return list;
  }
  const tools = session.lists.get(domain) ?? discover().catch(e => { session.lists.delete(domain); throw e; });
  session.lists.set(domain,tools);
  async function call(name:string,args:object) {
    if (!(await tools).some(t=>t.name===name)) throw new Error("Tool unavailable");
    const result = await rpc("tools/call",{name,arguments:args});
    if (result.isError || result.structuredContent?.success === false) throw new Error("Tool failed");
    if (result.structuredContent && Object.keys(result.structuredContent).length) return result.structuredContent;
    const raw = result.content?.[0]?.text;
    if (!raw) throw new Error("Empty result");
    const json = JSON.parse(raw);
    if (json.success === false) throw new Error("Tool failed");
    return json;
  }
  /** Like call, but a plain-text answer comes back as text instead of failing. */
  async function raw(name:string,args:object):Promise<unknown> {
    if (!(await tools).some(t=>t.name===name)) throw new Error("Tool unavailable");
    const result = await rpc("tools/call",{name,arguments:args});
    if (result.isError) throw new Error(String(result.content?.[0]?.text ?? "Tool failed").slice(0,120));
    if (result.structuredContent && Object.keys(result.structuredContent).length) return result.structuredContent;
    const text = (result.content ?? []).map((x:{text?:string})=>x.text ?? "").join("\n");
    try { return JSON.parse(text); } catch { return text; }
  }
  return {tools,call,raw};
}
export async function runSwiggy(uid:string,domain:Domain,name?:string,args:Record<string,unknown>={}) {
  const c = await client(uid,domain);
  if (!name) return (await c.tools).filter(t=>allowed[domain].includes(t.name)).map(({name,inputSchema})=>({name,inputSchema}));
  if (!allowed[domain].includes(name)) throw new Error("Use the separate review flow");
  if (name === "update_cart" || name === "update_food_cart") {
    if (store.busy.has(uid)) throw new Error("Checkout in progress");
    store.reviews.delete(uid);
    store.busy.add(uid);
    try { return await c.call(name,args); } finally { store.busy.delete(uid); }
  }
  return c.call(name,args);
}

/** Swiggy's address list adds a "__suffix" to ids the cart reports bare; compare the base. */
export const sameAddress = (a:unknown,b:unknown) => typeof a==="string" && typeof b==="string" && a.split("__")[0]===b.split("__")[0];
/** Every method name found in a payment list, whatever its shape (strings, or objects with a name/id/type). */
const NAME_KEYS = ["paymentMethod","method","mode","code","type","value","id","name","displayName","label","title"];
const OFF = (o:Record<string,unknown>) => o.enabled===false || o.isEnabled===false || o.available===false || o.isAvailable===false ||
  o.disabled===true || o.isDisabled===true || o.active===false;
/** Every payment method name in Swiggy's answer, whatever its shape; options marked unavailable are left out. */
export function methodNames(v:unknown, out:string[] = [], depth = 0):string[] {
  if (depth>6) return out;
  if (typeof v==="string") { if (v.length<=60) out.push(v); }
  else if (Array.isArray(v)) v.forEach(x=>methodNames(x,out,depth+1));
  else if (v && typeof v==="object") {
    const o = v as Record<string,unknown>;
    if (OFF(o)) return out;
    for (const k of NAME_KEYS) if (typeof o[k]==="string" && (o[k] as string).length<=60) out.push(o[k] as string);
    for (const [k,x] of Object.entries(o)) if (x && typeof x==="object" && !/image|icon|logo|offer|description/i.test(k)) methodNames(x,out,depth+1);
  }
  return out;
}
/** The cash-on-delivery choice only: exact "Cash"/"COD" first, then a name that clearly means cash. */
export const pickCash = (names:string[]) =>
  names.find(m=>/^(cash|cod)$/i.test(m)) ?? names.find(m=>/^(cash|cod|cash.?on.?delivery|pay.?on.?delivery)(\b|_)/i.test(m) && !/not|unavailable/i.test(m));
type Caller = {call:(n:string,a:object)=>Promise<any>;raw:(n:string,a:object)=>Promise<unknown>;tools:Promise<Tool[]>};
/** What Swiggy offered last time, kept for the error message so a refusal is never a guess. */
let offered = "";
export async function cashMethod(c:Caller,domain:"food"|"im",outer:any,addressId:string) {
  const schema = (await c.tools.catch(()=>[] as Tool[])).find(t=>t.name===(domain==="food"?"place_food_order":"checkout"))?.inputSchema as
    {properties?:Record<string,{enum?:unknown[]}>} | undefined;
  const allowedEnum = methodNames(schema?.properties?.paymentMethod?.enum ?? schema?.properties?.payment_method?.enum ?? []);
  let names = methodNames(outer?.availablePaymentMethods ?? []);
  let text = "";
  if (!names.length) {
    const got = await c.raw("get_payment_options",domain==="food"?{addressId}:{}).catch((e:Error)=>"(call failed: "+e.message+")");
    if (typeof got==="string") text = got; else names = methodNames(got);
  }
  offered = [...new Set(names)].slice(0,8).join(", ") || text.replace(/\s+/g," ").slice(0,160) || "nothing";
  // Cash only: when the order tool lists its choices, the pick must be one of them.
  const cash = pickCash(names);
  if (cash && (!allowedEnum.length || allowedEnum.includes(cash))) return cash;
  const fromEnum = pickCash(allowedEnum);
  // The enum alone isn't proof cash is on for this cart: it also has to appear in what Swiggy offered.
  return fromEnum && (names.some(n=>/cash|cod/i.test(n)) || /cash|\bcod\b/i.test(text)) && !/cash[^.]{0,30}(not|unavailable)/i.test(text) ? fromEnum : undefined;
}
async function snapshot(uid:string,domain:Delivery["domain"],addressId:string) {
  const c = await client(uid,domain);
  const food = domain==="food";
  const [response,addresses] = await Promise.all([
    c.call(food?"get_food_cart":"get_cart",food?{addressId}:{}),
    food ? c.call("get_addresses",{}) : null,
  ]);
  const outer = response.addressId || response.cartTotalAmount ? response : response.data;
  const cart = food ? outer.data : outer;
  const address = food ? (addresses.addresses ?? addresses.data?.addresses)?.find((a:{id:string})=>a.id===addressId)?.addressLine :
    [cart.selectedAddressDetails?.flatNo, cart.selectedAddressDetails?.address, cart.selectedAddressDetails?.area, cart.selectedAddressDetails?.city].filter(Boolean).join(", ");
  const total = food ? cart.pricing?.to_pay : cart.cartTotalAmount;
  const paymentMethod = await cashMethod(c,domain,outer,addressId);
  if (!paymentMethod) throw new Error("No cash option. Swiggy offered: "+offered);
  if (!address || !addressId || !sameAddress(food ? outer.addressId : cart.selectedAddressDetails?.id,addressId) ||
      !Array.isArray(cart.items) || !cart.items.length || cart.addressWarning || cart.cartWarning || cart.unserviceableItems?.length ||
      !cart.items.every((item:{name?:string;itemName?:string;quantity:number;isInStockAndAvailable?:boolean}) =>
        (food ? item.name : item.itemName) && item.quantity>0 && item.isInStockAndAvailable!==false) ||
      !/^(₹|INR)?\s*\d+(\.\d{1,2})?$/.test(String(total)) || !/[1-9]/.test(String(total)))
    throw new Error("No complete cash quote");
  return {domain,addressId,address,items:cart.items,restaurant:cart.restaurant,cartId:cart.cart_id ?? cart.cartId,
    bill:cart.pricing ?? cart.billBreakdown, totalINR:total,paymentMethod};
}
export async function review(uid:string,domain:Delivery["domain"],addressId:string) {
  if (store.busy.has(uid)) throw new Error("Busy");
  const summary = JSON.stringify(await snapshot(uid,domain,addressId),null,2);
  const nonce = random();
  // 5 minutes: long enough to read the bill out loud and hear your yes
  store.reviews.set(uid,{summary,nonce,domain,addressId,expires:Date.now()+300000});
  return {summary,nonce};
}
async function checkTable(uid:string,table:Table) {
  const {restaurantId,date,latitude,longitude,guestCount,slotId,itemId,reservationTime} = table;
  const result = await (await client(uid,"dineout")).call("get_available_slots",{restaurantId,date,latitude,longitude});
  const data = result.slots ? result : result.data;
  const slot = data?.slots?.find((s:{dateStr:string;reservationTime:number})=>s.dateStr===date && s.reservationTime===reservationTime);
  const deal = slot?.deals?.find((d:{slotId:number;itemId:string})=>d.slotId===slotId && d.itemId===itemId);
  if (data?.restaurantId!==restaurantId || !data.restaurantName || !slot?.displayTime || !(slot.availableInventory>0) ||
      deal?.isFree!==true || deal.soldOut || (deal.bookingPrice ?? 0)!==0 || deal.availableInventory===0)
    throw new Error("No matching free table");
  return JSON.stringify({restaurant:data.restaurantName,restaurantId,date,time:slot.displayTime,guestCount,deal:deal.title,bookingFeeINR:0},null,2);
}
export async function prepareTable(uid:string,table:Table) {
  const summary = await checkTable(uid,table);
  store.reviews.set(uid,{domain:"dineout",table,summary,nonce:random(),expires:Date.now()+120000});
  return {summary,reviewLink:callback+"?review=dineout"};
}
export function tableReview(uid:string) {
  const entry = store.reviews.get(uid);
  if (!entry || entry.domain!=="dineout" || entry.expires<=Date.now()) throw new Error("Review expired");
  return {summary:entry.summary,nonce:entry.nonce};
}
export async function confirm(uid:string,nonce:string) {
  const pending = store.reviews.get(uid);
  if (!pending || pending.nonce!==nonce || pending.expires<=Date.now() || store.busy.has(uid)) throw new Error("Review expired");
  store.reviews.delete(uid);
  store.busy.add(uid);
  try {
    if (pending.domain==="dineout") {
      if (await checkTable(uid,pending.table)!==pending.summary || pending.expires<=Date.now()) throw new Error("Slot changed");
      const {restaurantId,latitude,longitude,guestCount,slotId,itemId,reservationTime} = pending.table;
      return await (await client(uid,"dineout")).call("book_table",{restaurantId,latitude,longitude,guestCount,slotId,itemId,reservationTime});
    }
    const {domain,addressId} = pending;
    const current = await snapshot(uid,domain,addressId);
    if (JSON.stringify(current,null,2)!==pending.summary || pending.expires<=Date.now()) throw new Error("Cart changed");
    return await (await client(uid,domain)).call(domain==="food"?"place_food_order":"checkout",{addressId,paymentMethod:current.paymentMethod});
  } finally { store.busy.delete(uid); }
}
