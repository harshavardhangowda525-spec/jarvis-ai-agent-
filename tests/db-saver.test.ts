import { describe, it, expect, vi, beforeEach } from "vitest";

type Row = { id?: string; metadata?: unknown; updatedAt: Date; [k: string]: unknown };
const h = vi.hoisted(() => ({ rows: new Map<string, Row>(), jobs: [] as Row[], big: 0, bigJobs: 0 }));
vi.mock("@/lib/db", () => ({ getDb: () => ({
  integration: {
    findUnique: async ({ where, select }: { where: { userId_provider: { userId: string; provider: string } }; select: { metadata?: boolean } }) => {
      const r = h.rows.get(where.userId_provider.provider);
      if (!r) return null;
      if (select.metadata) { h.big++; return structuredClone(r); }
      return { updatedAt: r.updatedAt };
    },
    upsert: async ({ where, update }: { where: { userId_provider: { provider: string } }; update: { metadata: unknown } }) => {
      const r = { metadata: update.metadata, updatedAt: new Date() }; h.rows.set(where.userId_provider.provider, r); return { updatedAt: r.updatedAt };
    },
  },
  agentJob: { findMany: async ({ where, select }: { where: { id?: { in: string[] } }; select?: unknown }) => {
    if (select) return h.jobs.map((j) => ({ id: j.id, updatedAt: j.updatedAt }));
    const r = h.jobs.filter((j) => where.id!.in.includes(j.id!)); h.bigJobs += r.length; return structuredClone(r);
  } },
}) }));
import { readMeta, writeMeta, jobRows, quietCheck, wake, QUIET_MS } from "@/lib/db-saver";

const old = (n = 60_000) => new Date(Date.now() - n);
beforeEach(() => { h.rows.clear(); h.jobs = []; h.big = 0; h.bigJobs = 0; vi.useRealTimers(); });

describe("saved state is downloaded only when it changed", () => {
  it("unchanged → once; changed by another server → again; the caller's edits never leak back", async () => {
    h.rows.set("a", { metadata: { n: 1 }, updatedAt: old() });
    const first = await readMeta("u", "a") as { n: number }; first.n = 99;
    expect(await readMeta("u", "a")).toEqual({ n: 1 });
    expect(h.big).toBe(1);
    h.rows.set("a", { metadata: { n: 2 }, updatedAt: old(30_000) }); // e.g. from the phone
    expect(await readMeta("u", "a")).toEqual({ n: 2 });
    expect(h.big).toBe(2);
  });
  it("a row that changed just now is always read again; a deleted one is gone", async () => {
    await writeMeta("u", "b", { n: 1 });
    h.rows.get("b")!.metadata = { n: 2 }; // another write in the same millisecond
    expect(await readMeta("u", "b")).toEqual({ n: 2 });
    h.rows.delete("b");
    expect(await readMeta("u", "b")).toBeNull();
  });
  it("tasks: only changed rows, in the asked order", async () => {
    h.jobs = [{ id: "x", updatedAt: old(), title: "1" }, { id: "y", updatedAt: old(), title: "2" }];
    const q = { where: {}, orderBy: { createdAt: "desc" as const }, take: 10 };
    await jobRows(q); await jobRows(q);
    expect(h.bigJobs).toBe(2);
    h.jobs[0] = { id: "x", updatedAt: old(10_000), title: "1b" };
    expect((await jobRows(q)).map((j) => j.title)).toEqual(["1b", "2"]);
    expect(h.bigJobs).toBe(3);
  });
});

describe("quiet check-ins", () => {
  const run = (key: string, check: () => Promise<number>, o: { state?: string; busy?: boolean } = {}) => quietCheck(key, { state: o.state, busy: !!o.busy, idle: () => 0 }, check);
  it("skips the database until something is new, or the time is up", async () => {
    vi.useFakeTimers();
    const check = vi.fn(async () => 1);
    expect([await run("k1", check), await run("k1", check)]).toEqual([1, 0]);
    await run("k1", check, { busy: true });          // it has news
    await run("k1", check, { state: "logged out" }); // its state changed
    expect(check).toHaveBeenCalledTimes(3);
    wake("k1"); await run("k1", check, { state: "logged out" }); // queued here
    vi.advanceTimersByTime(QUIET_MS); await run("k1", check, { state: "logged out" });
    expect(check).toHaveBeenCalledTimes(5);
  });
  it("something queued while a check runs isn't missed, and a failed check is tried again", async () => {
    const check = vi.fn(async () => 1);
    await run("k2", async () => { wake("k2"); return 1; });
    await run("k2", check);
    expect(check).toHaveBeenCalledTimes(1);
    await expect(run("k3", async () => { throw new Error("down"); })).rejects.toThrow("down");
    await run("k3", check);
    expect(check).toHaveBeenCalledTimes(2);
  });
});
