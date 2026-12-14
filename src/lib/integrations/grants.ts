import "server-only";
import { createCipheriv, createDecipheriv, randomBytes, hkdfSync } from "node:crypto";
import { getDb } from "@/lib/db";
import { env } from "@/lib/env";
import { ToolError } from "@/lib/tools/types";

export type Service = "spotify" | "swiggy" | "zepto";
type Fields = Record<string,string>;
type Grant = {access_token:string; refresh_token?:string; expires_in:number; scope?:string};
const refreshes = new Map<string,Promise<string>>();
const reconnect = (provider:Service) => new ToolError("Reconnect "+provider+" in Settings → Integrations.");

function key(context:string) {
  if (env.authSecret.length < 16) throw new Error("AUTH_SECRET unavailable");
  return Buffer.from(hkdfSync("sha256",env.authSecret,"jarvis/oauth/v1",context,32));
}
function seal(value:string, context:string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm",key(context),iv);
  return Buffer.concat([iv,cipher.update(value,"utf8"),cipher.final(),cipher.getAuthTag()]).toString("base64url");
}
function open(value:string, context:string) {
  const bytes = Buffer.from(value,"base64url");
  const cipher = createDecipheriv("aes-256-gcm",key(context),bytes.subarray(0,12));
  cipher.setAuthTag(bytes.subarray(-16));
  return Buffer.concat([cipher.update(bytes.subarray(12,-16)),cipher.final()]).toString("utf8");
}
export async function exchange(provider:Service, fields:Fields):Promise<Grant> {
  const spotify = provider==="spotify", zepto = provider==="zepto";
  const headers:Fields = {"Content-Type":zepto?"application/x-www-form-urlencoded":"application/json"};
  if (spotify) {
    const id = process.env.SPOTIFY_CLIENT_ID, secret = process.env.SPOTIFY_CLIENT_SECRET;
    if (!id || !secret) throw reconnect(provider);
    headers.Authorization = "Basic "+Buffer.from(id+":"+secret).toString("base64");
    headers["Content-Type"]="application/x-www-form-urlencoded";
  }
  const r = await fetch(spotify?"https://accounts.spotify.com/api/token":zepto?"https://auth.zepto.co.in/token":"https://mcp.swiggy.com/auth/token",{
    method:"POST", headers, signal:AbortSignal.timeout(12000),redirect:"error",cache:"no-store",
    body:spotify||zepto?new URLSearchParams(fields):JSON.stringify(fields),
  });
  if (r.status===429) throw new ToolError("Authorization rate limited. Retry in "+(Number(r.headers.get("retry-after"))||60)+" seconds.");
  if (!r.ok) throw reconnect(provider);
  const data = await r.json();
  if (typeof data?.access_token!=="string" || !data.access_token || !Number.isFinite(data.expires_in) || data.expires_in<=0) throw reconnect(provider);
  return data;
}
function encrypted(userId:string,provider:Service,g:Grant,client:string) {
  const context = provider+":"+userId;
  return {status:"connected",accessToken:seal(g.access_token,context+":access"),
    ...(g.refresh_token ? {refreshToken:seal(JSON.stringify({client,refresh:g.refresh_token}),context+":refresh")} : {}),
    expiresAt:new Date(Date.now()+g.expires_in*1000),scope:g.scope};
}
export async function saveGrant(userId:string,provider:Service,g:Grant,client:string) {
  if (!g.refresh_token) throw reconnect(provider);
  const data = encrypted(userId,provider,g,client);
  await getDb().integration.upsert({where:{userId_provider:{userId,provider}},create:{userId,provider,...data},update:data});
}
/** Concurrent 401s share one refresh. A disconnected account cannot be revived by a late response. */
export async function access(userId:string,provider:Service,rejected?:string):Promise<string> {
  const db = getDb().integration;
  const row = await db.findUnique({where:{userId_provider:{userId,provider}}});
  if (!row?.accessToken || row.status!=="connected") throw reconnect(provider);
  const context = provider+":"+userId;
  const token = open(row.accessToken,context+":access");
  if (token!==rejected && row.expiresAt && row.expiresAt.getTime()>Date.now()+60000) return token;
  const id = context+":"+row.updatedAt.getTime();
  const existing = refreshes.get(id);
  if (existing) return existing;
  const update = async () => {
    if (!row.refreshToken) throw reconnect(provider);
    const {refresh,client} = JSON.parse(open(row.refreshToken,context+":refresh"));
    const grant = await exchange(provider,{grant_type:"refresh_token",refresh_token:refresh,
      ...(provider==="swiggy"||provider==="zepto"?{client_id:client}:{})});
    const saved = await db.updateMany({where:{id:row.id,status:"connected",accessToken:row.accessToken},
      data:encrypted(userId,provider,grant,client)});
    if (!saved.count) throw reconnect(provider);
    return grant.access_token;
  };
  const promise = update().finally(()=>refreshes.delete(id));
  refreshes.set(id,promise);
  return promise;
}

/** Encrypt / decrypt a single secret (e.g. Zerodha's daily access token) with the same at-rest key. */
export const sealSecret = (value: string, context: string) => seal(value, context);
export const openSecret = (value: string, context: string) => open(value, context);
