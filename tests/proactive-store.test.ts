import { describe, it, expect, vi, beforeEach } from "vitest";
vi.mock("server-only", () => ({}));
type Row = Record<string, any>;
const notices: Row[] = []; const integ = new Map<string, Row>(); let n = 0;
const fake = {
  notice: {
    findUnique: async ({ where }: Row) => notices.find((x) => x.userId === where.userId_key.userId && x.key === where.userId_key.key) ?? null,
    findMany: async ({ where }: Row) => notices.filter((x) => x.userId === where.userId && x.status === where.status).sort((a, b) => b.priority - a.priority),
    create: async ({ data }: Row) => { if (notices.some((x) => x.key === data.key)) throw new Error("unique"); const r = { id: `n${++n}`, status: "pending", createdAt: new Date(), updatedAt: new Date(), ...data }; notices.push(r); return r; },
    update: async ({ where, data }: Row) => Object.assign(notices.find((x) => x.id === where.id)!, data),
    updateMany: async ({ where, data }: Row) => { const hit = notices.filter((x) => x.id === where.id && (!where.status || x.status === where.status)); hit.forEach((x) => Object.assign(x, data)); return { count: hit.length }; },
  },
  integration: {
    findUnique: async ({ where }: Row) => integ.get(where.userId_provider.provider) ?? null,
    upsert: async ({ where, create, update }: Row) => { const k = where.userId_provider.provider; integ.set(k, { ...(integ.get(k) ?? create), ...update }); return integ.get(k); },
  },
};
vi.mock("@/lib/db", () => ({ getDb: () => fake }));
vi.mock("@/lib/activity/record", () => ({ recordActivity: async () => null }));
vi.mock("@/lib/ai/complete", () => ({ completeDetailed: async () => ({ text: "", provider: "x", model: "x", inTok: 0, outTok: 0 }) }));

const tz = "Asia/Kolkata";
const ist = (h: number) => new Date(Date.UTC(2026, 11, 17, h - 5, -30));
describe("Proactive notices", () => {
  beforeEach(() => { notices.length = 0; integ.clear(); });
  it("duplicate notification: the same thing is raised once and never spoken twice", async () => {
    const { raise, nextToSpeak } = await import("@/lib/proactive/store");
    await raise("u", { key: "crm:day1", kind: "crm", priority: 4, title: "12 follow-ups", body: "a" });
    await raise("u", { key: "crm:day1", kind: "crm", priority: 4, title: "12 follow-ups", body: "a" });
    expect(notices).toHaveLength(1);
    const first = await nextToSpeak("u", { now: ist(11), tz });
    expect(first?.title).toBe("12 follow-ups");
    expect(await nextToSpeak("u", { now: ist(11), tz })).toBeNull(); // a second laptop / poll gets nothing
    await raise("u", { key: "crm:day1", kind: "crm", priority: 4, title: "12 follow-ups (updated)", body: "b" });
    expect(notices[0].title).toBe("12 follow-ups"); // already delivered: not reopened
  });
  it("network interruption / restart: a pending notice is still there and is spoken exactly once later", async () => {
    const { raise, nextToSpeak } = await import("@/lib/proactive/store");
    await raise("u", { key: "meet:1", kind: "meeting", priority: 4, title: "Demo at 11", body: "brief" });
    expect(await nextToSpeak("u", { now: ist(10), tz, inCall: true })).toBeNull(); // busy → waits
    expect(notices[0].status).toBe("pending");
    expect((await nextToSpeak("u", { now: ist(10), tz }))?.title).toBe("Demo at 11");
  });
  it("minor things go to the screen silently; the emergency stop silences everything", async () => {
    const { raise, nextToSpeak, setProactive } = await import("@/lib/proactive/store");
    await raise("u", { key: "fyi", kind: "crm", priority: 2, title: "fyi", body: "" });
    expect(await nextToSpeak("u", { now: ist(11), tz })).toBeNull();
    expect(notices[0].status).toBe("silent");
    await setProactive("u", { paused: true }, "jarvis");
    await raise("u", { key: "big", kind: "infra", priority: 5, title: "big", body: "" });
    expect(await nextToSpeak("u", { now: ist(11), tz })).toBeNull();
  });
  it("unauthorised escalation: JARVIS can't raise its own level, the user can", async () => {
    const { setProactive, getProactive } = await import("@/lib/proactive/store");
    await expect(setProactive("u", { levels: { comms: 4 } }, "jarvis")).rejects.toThrow(/has to be done by you/);
    expect((await getProactive("u")).levels.comms).toBe(2);
    await setProactive("u", { levels: { comms: 3 } }, "user");
    expect((await getProactive("u")).levels.comms).toBe(3);
  });
});
