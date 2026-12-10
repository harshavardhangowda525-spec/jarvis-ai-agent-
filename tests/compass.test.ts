import { describe, it, expect } from "vitest";
import { vi } from "vitest"; vi.mock("server-only", () => ({}));
import { compassConfig } from "@/lib/tools/compass-summary";

describe("infinity compass config", () => {
  it("needs a token, defaults the URL", () => {
    expect(compassConfig({})).toBeNull();
    expect(compassConfig({ INFINITY_COMPASS_TOKEN: " t " })).toEqual({ url: "https://infinity-compass.lovable.app", token: "t" });
    expect(compassConfig({ INFINITY_COMPASS_TOKEN: "t", INFINITY_COMPASS_URL: "https://x.app/" })?.url).toBe("https://x.app");
  });
});

describe("compass writes", () => {
  it("adds, updates by match, refuses unknown columns and unconfirmed deletes", async () => {
    vi.stubEnv("COMPASS_SUPABASE_URL", "https://x.supabase.co");
    const { writeOrSearch } = await import("@/lib/tools/compass");
    const calls: [string, RequestInit][] = [];
    vi.stubGlobal("fetch", async (u: string, i: RequestInit) => { calls.push([u, i]); return new Response(JSON.stringify([{ id: "1", name: "Ravi", stage: "new" }])); });
    const cols = ["id", "name", "stage"];
    await writeOrSearch("https://x", "k", "leads", cols, { action: "add", values: { name: "Ravi" } });
    expect(calls[0][1].method).toBe("POST");
    await expect(writeOrSearch("https://x", "k", "leads", cols, { action: "add", values: { nope: 1 } })).rejects.toThrow(/isn't a column/);
    calls.length = 0;
    const r = await writeOrSearch("https://x", "k", "leads", cols, { action: "update", match: { id: "1" }, values: { stage: "proposal" } });
    expect(calls[1][0]).toBe("https://x/rest/v1/leads?id=eq.1");
    expect(calls[1][1].method).toBe("PATCH");
    expect(r.summary).toMatch(/Updated/);
    await expect(writeOrSearch("https://x", "k", "leads", cols, { action: "update", values: { stage: "x" } })).rejects.toThrow(/which row/);
    calls.length = 0;
    const d = await writeOrSearch("https://x", "k", "leads", cols, { action: "delete", match: { id: "1" } });
    expect(d.summary).toMatch(/confirm/);
    expect(calls.every(([, i]) => (i?.method ?? "GET") === "GET")).toBe(true);
    vi.unstubAllGlobals();
  });
});

describe("compass crm api", () => {
  it("builds the requests", async () => {
    const { compassRequest } = await import("@/lib/tools/compass-summary");
    const c = { url: "https://c.app", token: "t" };
    expect(compassRequest(c, { action: "search", table: "leads", query: "Ravi" }).url).toBe("https://c.app/api/jarvis/search?table=leads&q=Ravi");
    const u = compassRequest(c, { action: "update", table: "leads", id: "7", values: { stage: "proposal" } });
    expect(u.url).toBe("https://c.app/api/jarvis/rows?table=leads&id=7");
    expect(u.init.method).toBe("PATCH");
    expect(compassRequest(c, { action: "followups" }).url).toBe("https://c.app/api/jarvis/followups?scope=today");
    expect(() => compassRequest(c, { action: "update", table: "leads" })).toThrow(/Which row/);
  });
});

describe("compass sign-in mode", () => {
  it("finds the database address and public key in Compass's page code", async () => {
    const { findSupabaseInBundle } = await import("@/lib/tools/compass");
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const anon = `eyJhbGciOiJIUzI1NiJ9.${b64({ iss: "supabase", ref: "abcdefghijklmnopqrst", role: "anon", exp: 9999999999 })}.abcdefghijklmnopqrstuvwxyz012345`;
    const svc = `eyJhbGciOiJIUzI1NiJ9.${b64({ role: "service_role", exp: 9999999999 })}.abcdefghijklmnopqrstuvwxyz012345`;
    const js = `const a="${svc}";createClient("https://abcdefghijklmnopqrst.supabase.co","${anon}")`;
    expect(findSupabaseInBundle(js)).toEqual({ url: "https://abcdefghijklmnopqrst.supabase.co", anon });
    expect(findSupabaseInBundle(`x("https://abcdefghijklmnopqrst.supabase.co","sb_publishable_AbCdEfGhIjKlMnOpQrStUv12")`)?.anon).toBe("sb_publishable_AbCdEfGhIjKlMnOpQrStUv12");
    expect(findSupabaseInBundle("nothing here")).toBeNull();
  });
});
