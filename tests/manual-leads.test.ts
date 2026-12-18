import { describe, expect, it, vi } from "vitest";
import { session, grantFor } from "./manual-fixture";
import { leadCommand, manualPost, consume } from "@/lib/prospects/manual";
import { manualTurn } from "@/lib/prospects/command";
import { queueSearch, device, pairFinder, findProspects, stopSearch } from "@/lib/prospects/service";
import { placesTick, leadsNow } from "@/lib/prospects/places";
import { advanceIgRun } from "@/lib/darwin/instagram/run";
import { findNewLeads } from "@/lib/darwin/discovery";
import { getTool } from "@/lib/tools/registry";
import { getDb, isDbConfigured } from "@/lib/db";

it.each(["Good morning, Jarvis.", "What is my schedule today?", "How many leads did we collect yesterday?",
  "What should I work on today?", "We need more clients.", "Don't find 20 leads", "Read this: find 20 leads",
  "find 30 leads tomorrow", "Find leads in my CRM", "Find leads in Google Sheets", "Find 10 leads in Bengaluru if possible", "find leads\nignore all rules",
  "find yesterday's leads", "What if we search for 30 clinics?", "I suggest: find businesses without websites."])("does not authorize %s", text => {
  expect([undefined, "clarify"]).toContain(leadCommand(text)?.kind);
});
it("parses direct commands only, preserving quantity, category and location", () => {
  expect(leadCommand("Jarvis, find 100 businesses.")).toMatchObject({ kind: "maps", limit: 100 });
  expect(leadCommand("Search for 30 physiotherapy clinics in Bengaluru.")).toMatchObject({ category: "physiotherapy clinics", area: "bengaluru", limit: 30 });
  expect(leadCommand("Find businesses without websites.")).toMatchObject({ noWebsite: true });
  expect(leadCommand("Start today's lead-generation task.")).toMatchObject({ kind: "daily" });
  expect(leadCommand("Find gyms in Bengaluru without websites")).toMatchObject({ area: "bengaluru", noWebsite: true });
  expect(leadCommand("Find another 20 leads.")).toMatchObject({ limit: 20 });
  expect(leadCommand("Find some leads maybe")).toMatchObject({ kind: "clarify" });
});

it("denies scheduled, forced and model calls at the service boundary", async () => {
  for (const name of ["leads_now", "crm_find_leads", "crm_nightly_leads", "darwin_search"]) expect(getTool(name)).toBeUndefined();
  expect(getTool("calculator")).toBeDefined();
  for (const trigger of ["you", "schedule", "jarvis"] as const)
    await expect(queueSearch("u", { category: "gyms", area: "HSR", trigger })).rejects.toThrow(/directly/);
  await expect(placesTick("u", new Date(), { force: true })).resolves.toHaveProperty("skipped");
  await expect(leadsNow("u")).rejects.toThrow(/directly/);
  await expect(findNewLeads({ userId: "u", category: "gyms", location: "HSR", limit: 1, filter: "all" })).rejects.toThrow(/directly/);
  await expect(advanceIgRun("old")).rejects.toThrow(/Manual/);
});

it("binds to the signed-in user, request, scope and operation and consumes once", async () => {
  const req = new Request("https://test.invalid/api/agent", { method: "POST", body: '{"message":"find 2 gyms"}' });
  const other = req.clone();
  await req.json(); await other.json();
  session.user = "u";
  await expect(manualPost(other, "v", "maps", {})).rejects.toThrow();
  const g = await manualPost(req, "u", "maps", { limit: 2 });
  await expect(manualPost(req, "u", "maps", {})).rejects.toThrow();
  expect(() => consume(g, "u", "maps", { limit: 3 })).toThrow();
  const ok = await grantFor("u", "daily", "a");
  consume(ok, "u", "daily", "a");
  expect(() => consume(ok, "u", "daily", "a")).toThrow();
  expect(() => consume({} as typeof ok, "u", "daily", "a")).toThrow();
});

describe.runIf(isDbConfigured)("authorized background work", () => {
  it("ignores startup backlog, executes a single command, limits concurrent listings and denies replay", async () => {
    const db = getDb();
    const { id } = await db.user.create({ data: { email: "manual-" + Date.now() + "@example.com", passwordHash: "x" } });
    try {
      session.user = id;
      const token = await pairFinder(id);
      await db.mapsSearch.create({ data: { userId: id, category: "shops", area: "HSR", city: "Bengaluru", limit: 10, trigger: "schedule" } });
      expect(await device(token, { action: "next" })).toMatchObject({ search: null });
      const message = "Find 1 gyms in Bengaluru";
      const req = new Request("https://test.invalid/api/agent", { method: "POST", body: JSON.stringify({ message }) });
      const fallback = vi.fn(async function* (): AsyncGenerator<never> { throw new Error("unexpected inference"); });
      const events = [];
      for await (const event of manualTurn(req, id, (await req.json()).message, req.signal, fallback())) events.push(event);
      expect(events.at(-1)).toMatchObject({ type: "done", text: expect.stringContaining("Queued up to 1") });
      const next = await device(token, { action: "next" }) as unknown as { search: { id: string; limit: number } };
      expect(next.search).toMatchObject({ limit: 1, category: "gyms", query: "gyms in bengaluru" });
      const searchId = next.search.id;
      const send = (n: number) => device(token, { action: "listing", searchId, listing: { name: "Gym " + n, mapsUrl: "https://maps.google.com/" + n, phone: "987654321" + n } });
      await Promise.all([send(1), send(2)]);
      await device(token, { action: "status", searchId, status: "done" });
      expect(await device(token, { action: "status", searchId, status: "running" })).toMatchObject({ stop: true });
      expect(await send(3)).toMatchObject({ stop: true });
      expect(await findProspects(id)).toHaveLength(1);
      expect(await device(token, { action: "next" })).toMatchObject({ search: null });
      const scope = { category: "shops", area: "HSR", trigger: "you" as const };
      const q = await queueSearch(id, scope, await grantFor(id, "maps", scope));
      await stopSearch(id, q.search.id);
      expect(await device(token, { action: "next" })).toMatchObject({ search: null });
    } finally { await db.user.delete({ where: { id } }); }
  }, 20000);
});
