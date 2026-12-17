import "server-only";
import { env } from "@/lib/env";
import type { ContainerState } from "./core";

/**
 * Instagram Platform calls for the Instagram Manager — official API only, version from config
 * (INSTAGRAM_GRAPH_VERSION). Local video files go up with Meta's resumable upload:
 *   1. POST /{ig-user-id}/media  media_type=REELS, upload_type=resumable  → container id (+ upload uri)
 *   2. POST https://rupload.facebook.com/ig-api-upload/{version}/{container-id}
 *        headers  Authorization: OAuth {token}, offset: 0, file_size: {bytes}   body = the file
 *   3. GET  /{container-id}?fields=status_code,status   until FINISHED
 *   4. POST /{ig-user-id}/media_publish  creation_id={container-id}  → media id
 * Meta's docs say resumable upload is for apps using Facebook Login for Business (graph.facebook.com).
 * `fetchImpl` is injectable so every step is tested without the network.
 */
export interface Creds { accessToken: string; businessId: string }
type F = typeof fetch;

export class GraphError extends Error {
  constructor(message: string, public status?: number, public code?: number, public subcode?: number, public transient = false) { super(message); this.name = "GraphError"; }
}

const isIgLogin = (t: string) => t.startsWith("IG");
export const graphBase = (token: string, version = env.instagramGraphVersion) =>
  `https://${isIgLogin(token) ? "graph.instagram.com" : "graph.facebook.com"}/${version}`;

async function call(f: F, url: string, init: RequestInit = {}): Promise<Record<string, unknown>> {
  let res: Response;
  try { res = await f(url, { ...init, signal: AbortSignal.timeout(init.method === "POST" && init.body instanceof Uint8Array ? 15 * 60_000 : 30_000) }); }
  catch (e) { throw new GraphError(`Instagram unreachable: ${(e as Error).message}`, 0, undefined, undefined, true); }
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || json.error) {
    const e = (json.error ?? {}) as { message?: string; error_user_msg?: string; code?: number; error_subcode?: number; is_transient?: boolean };
    // 5xx, rate limits (4, 17, 32, 613) and Meta's "transient" flag are worth a retry; the rest isn't
    const transient = res.status >= 500 || !!e.is_transient || [1, 2, 4, 17, 32, 613].includes(Number(e.code));
    throw new GraphError(e.error_user_msg || e.message || `Instagram API error (HTTP ${res.status})`, res.status, e.code, e.error_subcode, transient);
  }
  return json;
}
const form = (p: Record<string, string | undefined>) => new URLSearchParams(Object.entries(p).filter(([, v]) => v !== undefined && v !== "") as [string, string][]);

/** Step 1: an empty Reels container that will receive the file. */
export async function createResumableReel(c: Creds, o: { caption: string; coverOffsetMs?: number | null; altText?: string | null }, f: F = fetch) {
  const j = await call(f, `${graphBase(c.accessToken)}/${c.businessId}/media`, {
    method: "POST",
    body: form({ media_type: "REELS", upload_type: "resumable", caption: o.caption, share_to_feed: "true", thumb_offset: o.coverOffsetMs != null ? String(o.coverOffsetMs) : undefined, alt_text: o.altText ?? undefined, access_token: c.accessToken }),
  });
  if (!j.id) throw new GraphError("Instagram didn't return a container id.");
  return { id: String(j.id), uri: typeof j.uri === "string" ? j.uri : null };
}

/** Step 2: the file's bytes to Meta's upload host. */
export async function uploadReel(c: Creds, containerId: string, bytes: Uint8Array, uri?: string | null, f: F = fetch) {
  const url = uri || `https://rupload.facebook.com/ig-api-upload/${env.instagramGraphVersion}/${containerId}`;
  const j = await call(f, url, { method: "POST", headers: { Authorization: `OAuth ${c.accessToken}`, offset: "0", file_size: String(bytes.byteLength) }, body: bytes as unknown as BodyInit });
  if (j.success === false) throw new GraphError(String(j.message ?? "Upload refused"), 400, undefined, undefined, true);
}

/** Step 3: where the container is. Unknown errors read as "unknown" (try again later), never as "none". */
export async function containerState(c: Creds, containerId: string, f: F = fetch): Promise<{ state: ContainerState; detail: string }> {
  try {
    const j = await call(f, `${graphBase(c.accessToken)}/${containerId}?${form({ fields: "status_code,status", access_token: c.accessToken })}`);
    const code = String(j.status_code ?? "").toUpperCase();
    const known: ContainerState[] = ["IN_PROGRESS", "FINISHED", "PUBLISHED", "ERROR", "EXPIRED"];
    return { state: (known.includes(code as ContainerState) ? code : "unknown") as ContainerState, detail: String(j.status ?? code) };
  } catch (e) {
    if (e instanceof GraphError && (e.status === 400 || e.status === 404) && !e.transient) return { state: "EXPIRED", detail: e.message };
    return { state: "unknown", detail: (e as Error).message };
  }
}

/** Step 4: make it live. */
export async function publishContainer(c: Creds, containerId: string, f: F = fetch) {
  const j = await call(f, `${graphBase(c.accessToken)}/${c.businessId}/media_publish`, { method: "POST", body: form({ creation_id: containerId, access_token: c.accessToken }) });
  if (!j.id) throw new GraphError("Instagram didn't return the post id.", 0, undefined, undefined, true);
  return String(j.id);
}

export async function permalinkOf(c: Creds, mediaId: string, f: F = fetch): Promise<string | null> {
  try { const j = await call(f, `${graphBase(c.accessToken)}/${mediaId}?${form({ fields: "permalink", access_token: c.accessToken })}`); return typeof j.permalink === "string" ? j.permalink : null; }
  catch { return null; }
}

/** Recent posts (for recovering a post that went live before its id was saved). */
export async function recentMedia(c: Creds, f: F = fetch): Promise<{ id: string; caption?: string; timestamp?: string; permalink?: string }[]> {
  const j = await call(f, `${graphBase(c.accessToken)}/${c.businessId}/media?${form({ fields: "id,caption,timestamp,permalink", limit: "10", access_token: c.accessToken })}`);
  return Array.isArray(j.data) ? (j.data as { id: string }[]) : [];
}

/** The live publishing limit — read before every post, never hard-coded. */
export async function publishingLimit(c: Creds, f: F = fetch): Promise<{ used: number; total: number | null; windowSec: number | null }> {
  const j = await call(f, `${graphBase(c.accessToken)}/${c.businessId}/content_publishing_limit?${form({ fields: "quota_usage,config", access_token: c.accessToken })}`);
  const d = (Array.isArray(j.data) ? j.data[0] : j) as { quota_usage?: number; config?: { quota_total?: number; quota_duration?: number } } | undefined;
  return { used: Number(d?.quota_usage ?? 0), total: d?.config?.quota_total ?? null, windowSec: d?.config?.quota_duration ?? null };
}

/**
 * Keep the token alive. Instagram Login tokens (IG…) refresh themselves here (valid 60 days, refreshable
 * once at least a day old). Facebook Login tokens can't be refreshed by an app alone → a warning 7 days
 * ahead tells you what to do. Returns what happened; never logs the token.
 */
export async function refreshIfNeeded(token: string, expiresAt: Date | null, now = new Date(), f: F = fetch): Promise<{ token?: string; expiresAt?: Date; warn?: string }> {
  const left = expiresAt ? expiresAt.getTime() - now.getTime() : null;
  if (left !== null && left > 10 * 86_400_000) return {};
  if (isIgLogin(token)) {
    try {
      const j = await call(f, `https://graph.instagram.com/refresh_access_token?${form({ grant_type: "ig_refresh_token", access_token: token })}`);
      if (typeof j.access_token === "string") return { token: j.access_token, expiresAt: new Date(now.getTime() + Number(j.expires_in ?? 5_184_000) * 1000) };
    } catch (e) { return { warn: `Instagram couldn't refresh its access token (${(e as Error).message}). Reconnect Instagram in Settings before it expires.` }; }
  }
  if (left !== null && left <= 7 * 86_400_000) {
    const days = Math.max(0, Math.floor(left / 86_400_000));
    return { warn: `Your Instagram access token expires in ${days} day${days === 1 ? "" : "s"}. Reconnect Instagram (Settings → Integrations) so posting doesn't stop.` };
  }
  return {};
}

// ---- reading (insights, research) ----------------------------------------------------------------------
/** Current Reels metric names (Graph API v22+). One unsupported name would fail the whole request, so a failure falls back to one-by-one. */
export const REEL_METRICS = ["views", "reach", "likes", "comments", "shares", "saved", "total_interactions", "ig_reels_avg_watch_time", "ig_reels_video_view_total_time", "profile_visits", "follows"] as const;
export type Metrics = Record<string, number | null>;
const valueOf = (m: { values?: { value?: unknown }[]; total_value?: { value?: unknown } }) => {
  const v = m.total_value?.value ?? m.values?.[0]?.value;
  return typeof v === "number" ? v : null;
};
async function insightsOf(f: F, base: string, token: string, metrics: readonly string[], extra: Record<string, string> = {}): Promise<Metrics> {
  const out: Metrics = Object.fromEntries(metrics.map((m) => [m, null]));
  const read = async (ms: readonly string[]) => {
    const j = await call(f, `${base}/insights?${form({ metric: ms.join(","), access_token: token, ...extra })}`);
    for (const m of (Array.isArray(j.data) ? j.data : []) as { name: string }[]) out[m.name] = valueOf(m as never);
  };
  try { await read(metrics); }
  catch (e) {
    if (e instanceof GraphError && e.transient) throw e;
    for (const m of metrics) await read([m]).catch(() => { /* not available for this media / account — stays null, never 0 */ });
  }
  return out;
}
export const mediaInsights = (c: Creds, mediaId: string, f: F = fetch) => insightsOf(f, `${graphBase(c.accessToken)}/${mediaId}`, c.accessToken, REEL_METRICS);
/** Account numbers for the last day: reach, profile views, link taps (website clicks). */
export async function accountInsights(c: Creds, f: F = fetch): Promise<Metrics & { followers: number | null; mediaCount: number | null }> {
  const base = `${graphBase(c.accessToken)}/${c.businessId}`;
  const info = await call(f, `${base}?${form({ fields: "followers_count,media_count", access_token: c.accessToken })}`).catch(() => ({} as Record<string, unknown>));
  const m = await insightsOf(f, base, c.accessToken, ["reach", "profile_views", "website_clicks", "profile_links_taps", "accounts_engaged"], { period: "day", metric_type: "total_value" });
  return { ...m, followers: typeof info.followers_count === "number" ? info.followers_count : null, mediaCount: typeof info.media_count === "number" ? info.media_count : null };
}

export interface PublicPost { id: string; caption: string; likes: number | null; comments: number | null; views: number | null; timestamp: string; permalink: string; type: string }
/** Business Discovery: another professional account's public posts (official API; no scraping). */
export async function discoverAccount(c: Creds, username: string, f: F = fetch): Promise<{ username: string; followers: number | null; posts: PublicPost[] }> {
  const u = username.replace(/^@/, "").trim();
  if (!/^[\w.]{1,30}$/.test(u)) throw new GraphError(`"${username}" isn't an Instagram username`, 400);
  const fields = `business_discovery.username(${u}){username,followers_count,media.limit(30){id,caption,like_count,comments_count,view_count,timestamp,permalink,media_product_type,media_type}}`;
  const j = await call(f, `${graphBase(c.accessToken)}/${c.businessId}?${form({ fields, access_token: c.accessToken })}`);
  const bd = (j.business_discovery ?? {}) as { username?: string; followers_count?: number; media?: { data?: Record<string, unknown>[] } };
  const num = (v: unknown) => (typeof v === "number" ? v : null);
  return {
    username: bd.username ?? u, followers: num(bd.followers_count),
    posts: (bd.media?.data ?? []).map((p) => ({ id: String(p.id), caption: String(p.caption ?? ""), likes: num(p.like_count), comments: num(p.comments_count), views: num(p.view_count), timestamp: String(p.timestamp ?? ""), permalink: String(p.permalink ?? ""), type: String(p.media_product_type ?? p.media_type ?? "") })),
  };
}
/** Hashtag Search (needs Meta App Review; 30 unique hashtags per rolling 7 days — the caller keeps the budget). */
export async function hashtagTop(c: Creds, tag: string, f: F = fetch): Promise<PublicPost[]> {
  const q = tag.replace(/^#/, "").trim().toLowerCase();
  const s = await call(f, `${graphBase(c.accessToken)}/ig_hashtag_search?${form({ user_id: c.businessId, q, access_token: c.accessToken })}`);
  const id = (Array.isArray(s.data) ? (s.data[0] as { id?: string }) : undefined)?.id;
  if (!id) return [];
  const j = await call(f, `${graphBase(c.accessToken)}/${id}/top_media?${form({ user_id: c.businessId, fields: "id,caption,like_count,comments_count,timestamp,permalink,media_type", limit: "25", access_token: c.accessToken })}`);
  const num = (v: unknown) => (typeof v === "number" ? v : null);
  return ((Array.isArray(j.data) ? j.data : []) as Record<string, unknown>[]).map((p) => ({ id: String(p.id), caption: String(p.caption ?? ""), likes: num(p.like_count), comments: num(p.comments_count), views: null, timestamp: String(p.timestamp ?? ""), permalink: String(p.permalink ?? ""), type: String(p.media_type ?? "") }));
}
