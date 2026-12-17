import { describe, it, expect, vi, beforeEach } from "vitest";
vi.mock("server-only", () => ({}));

// ---- an in-memory stand-in for the two tables the tick touches --------------------------------------
type Row = Record<string, any>;
const posts: Row[] = [];
const integ = new Map<string, Row>();
const match = (r: Row, w: Row = {}): boolean => Object.entries(w).every(([k, v]) => {
  if (k === "OR") return (v as Row[]).some((x) => match(r, x));
  if (k === "AND") return (v as Row[]).every((x) => match(r, x));
  if (v && typeof v === "object" && !(v instanceof Date)) {
    if ("in" in v) return (v.in as unknown[]).includes(r[k]);
    if ("notIn" in v) return !(v.notIn as unknown[]).includes(r[k]);
    if ("lte" in v) return r[k] != null && r[k] <= v.lte;
    if ("lt" in v) return r[k] != null && r[k] < v.lt;
    if ("not" in v) return r[k] !== v.not;
    return true;
  }
  return r[k] === v;
});
const fakeDb = {
  igPost: {
    findFirst: async ({ where }: Row) => posts.find((p) => match(p, where)) ?? null,
    findUnique: async () => null,
    findMany: async ({ where }: Row) => posts.filter((p) => match(p, where)),
    create: async () => ({}),
    count: async ({ where }: Row) => posts.filter((p) => match(p, where)).length,
    updateMany: async ({ where, data }: Row) => { const hit = posts.filter((p) => match(p, where)); hit.forEach((p) => Object.assign(p, data, { updatedAt: new Date(Date.now() + Math.random()) })); return { count: hit.length }; },
    update: async ({ where, data }: Row) => { const p = posts.find((x) => x.id === where.id)!; Object.assign(p, data, { updatedAt: new Date(Date.now() + Math.random()) }); return p; },
  },
  igSnapshot: { findMany: async () => [] },
  integration: {
    findUnique: async ({ where }: Row) => integ.get(where.userId_provider.provider) ?? null,
    upsert: async ({ where, create, update }: Row) => { const k = where.userId_provider.provider; integ.set(k, { ...(integ.get(k) ?? create), ...update }); return integ.get(k); },
    update: async () => ({}),
  },
};
vi.mock("@/lib/db", () => ({ getDb: () => fakeDb }));
vi.mock("@/lib/activity/record", () => ({ recordActivity: async () => null }));
vi.mock("@/lib/ev/instagram", () => ({ resolveIgCreds: async () => null }));
vi.mock("@/lib/ai/brain", () => ({ getLiveBrain: async () => null }));
vi.mock("@/lib/ai/agent", () => ({ agentConfigs: () => ({ configs: [] }) }));

// ---- a fake Instagram ----------------------------------------------------------------------------
function fakeIg(o: { container?: string; failCreate?: number; publishedBefore?: boolean; limit?: [number, number] } = {}) {
  const calls: string[] = [];
  let state = o.container ?? "IN_PROGRESS";
  let creates = 0;
  const f = vi.fn(async (url: string, init?: RequestInit) => {
    const u = new URL(url); const p = u.pathname; const m = init?.method ?? "GET";
    const ok = (j: unknown) => new Response(JSON.stringify(j), { status: 200 });
    if (p.endsWith("/content_publishing_limit")) return ok({ data: [{ quota_usage: o.limit?.[0] ?? 1, config: { quota_total: o.limit?.[1] ?? 50, quota_duration: 86400 } }] });
    if (p.endsWith("/media") && m === "POST") { calls.push("create"); if (creates++ < (o.failCreate ?? 0)) return new Response(JSON.stringify({ error: { message: "temporarily unavailable", code: 2, is_transient: true } }), { status: 500 }); return ok({ id: "cont1" }); }
    if (u.host === "rupload.facebook.com") { calls.push("upload"); expect((init!.headers as Record<string, string>).Authorization).toBe("OAuth TOKEN"); state = "FINISHED"; return ok({ success: true }); }
    if (p.endsWith("/cont1") && m === "GET") { calls.push(`status:${o.publishedBefore ? "PUBLISHED" : state}`); return ok({ status_code: o.publishedBefore ? "PUBLISHED" : state }); }
    if (p.endsWith("/media_publish")) { calls.push("publish"); state = "PUBLISHED"; return ok({ id: "media9" }); }
    if (p.endsWith("/media9")) return ok({ permalink: "https://www.instagram.com/reel/abc/" });
    if (p.endsWith("/media") && m === "GET") return ok({ data: [{ id: "media9", caption: "Your Instagram page is not a website", timestamp: new Date().toISOString(), permalink: "https://www.instagram.com/reel/abc/" }] });
    throw new Error(`unexpected ${m} ${url}`);
  });
  return { f: f as unknown as typeof fetch, calls };
}
const creds = { accessToken: "TOKEN", businessId: "17841" };
const readFile = async () => new Uint8Array([1, 2, 3]);
const now = new Date("2026-12-17T13:10:00Z");
const seed = (x: Row = {}) => { posts.length = 0; posts.push({ id: "p1", userId: "u", fileName: "cafe.mp4", localPath: "/x/cafe.mp4", caption: "Your Instagram page is not a website\n\nDM WEBSITE", status: "scheduled", scheduledFor: new Date(now.getTime() - 60_000), attempts: 0, nextAttemptAt: null, leaseUntil: null, containerId: null, mediaId: null, dryRun: false, coverOffsetMs: 0, altText: null, createdAt: now, updatedAt: now, ...x }); };

describe("Instagram Manager publishing: once, and only once", () => {
  beforeEach(() => { integ.clear(); });

  it("create → upload → (next tick) publish → posted with link", async () => {
    const { tick } = await import("@/lib/instagram/service");
    seed(); const ig = fakeIg();
    await tick("u", now, { fetchImpl: ig.f, readFile, creds });
    expect(posts[0]).toMatchObject({ status: "publishing", containerId: "cont1" });
    const say = await tick("u", new Date(now.getTime() + 60_000), { fetchImpl: ig.f, readFile, creds });
    expect(ig.calls).toEqual(["create", "upload", "status:FINISHED", "publish"]);
    expect(posts[0]).toMatchObject({ status: "posted", mediaId: "media9", permalink: "https://www.instagram.com/reel/abc/" });
    expect(say[0].text).toMatch(/live/);
  });

  it("after a crash between publish and saving the id, it records the live post and NEVER publishes again", async () => {
    const { tick } = await import("@/lib/instagram/service");
    seed({ status: "publishing", containerId: "cont1" }); const ig = fakeIg({ publishedBefore: true });
    await tick("u", now, { fetchImpl: ig.f, readFile, creds });
    expect(ig.calls).not.toContain("publish");
    expect(posts[0]).toMatchObject({ status: "posted", mediaId: "media9" });
  });

  it("a temporary Instagram error retries with backoff, then succeeds", async () => {
    const { tick } = await import("@/lib/instagram/service");
    seed(); const ig = fakeIg({ failCreate: 1 });
    await tick("u", now, { fetchImpl: ig.f, readFile, creds });
    expect(posts[0]).toMatchObject({ status: "scheduled", attempts: 1 });
    expect(posts[0].nextAttemptAt.getTime() - now.getTime()).toBe(60_000);
    await tick("u", new Date(now.getTime() + 30_000), { fetchImpl: ig.f, readFile, creds }); // too early: nothing
    expect(ig.calls).toEqual(["create"]);
    await tick("u", new Date(now.getTime() + 61_000), { fetchImpl: ig.f, readFile, creds });
    expect(posts[0].containerId).toBe("cont1");
  });

  it("a post missed while the laptop was off is rescheduled, not dumped", async () => {
    const { tick } = await import("@/lib/instagram/service");
    seed({ scheduledFor: new Date(now.getTime() - 3 * 3600_000) }); const ig = fakeIg();
    const say = await tick("u", now, { fetchImpl: ig.f, readFile, creds });
    expect(ig.calls).toEqual([]);
    expect(posts[0].scheduledFor.getTime()).toBeGreaterThan(now.getTime());
    expect(say[0].text).toMatch(/laptop was off/);
  });

  it("the kill switch stops everything; a used-up publishing limit waits an hour", async () => {
    const { tick, saveSettings } = await import("@/lib/instagram/service");
    seed(); let ig = fakeIg();
    await saveSettings("u", { stopped: true });
    await tick("u", now, { fetchImpl: ig.f, readFile, creds });
    expect(ig.calls).toEqual([]);
    await saveSettings("u", { stopped: false });
    ig = fakeIg({ limit: [50, 50] });
    const say = await tick("u", now, { fetchImpl: ig.f, readFile, creds });
    expect(ig.calls).toEqual([]);
    expect(say[0].text).toMatch(/limit/);
  });

  it("dry run does everything except publish", async () => {
    const { tick, saveSettings } = await import("@/lib/instagram/service");
    seed(); const ig = fakeIg();
    await saveSettings("u", { dryRun: true });
    await tick("u", now, { fetchImpl: ig.f, readFile, creds });
    expect(ig.calls).toEqual([]);
    expect(posts[0].status).toBe("posted");
    expect(posts[0].mediaId).toMatch(/^dry-run/);
  });

  it("token refresh: Instagram Login tokens refresh, others warn 7 days ahead", async () => {
    const { refreshIfNeeded } = await import("@/lib/instagram/graph");
    const f = vi.fn(async () => new Response(JSON.stringify({ access_token: "IGnew", expires_in: 5184000 }))) as unknown as typeof fetch;
    const r = await refreshIfNeeded("IGold", new Date(now.getTime() + 5 * 86_400_000), now, f);
    expect(r.token).toBe("IGnew");
    expect((await refreshIfNeeded("EAAold", new Date(now.getTime() + 5 * 86_400_000), now, f)).warn).toMatch(/expires in 5 days/);
    expect(await refreshIfNeeded("EAAold", new Date(now.getTime() + 30 * 86_400_000), now, f)).toEqual({});
  });
});
