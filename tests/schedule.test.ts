import { describe, it, expect, vi } from "vitest";
import { dueNow, istParts } from "@/lib/schedule/plan";

const ist = (d: string, hm: string) => new Date(`${d}T${hm}:00+05:30`);
describe("daily schedule reminders (IST)", () => {
  it("weekday block comes 3 minutes early", () => {
    const due = dueNow(ist("2026-12-14", "09:12")); // Monday
    expect(due.map((d) => d.title)).toContain("Deep development work");
    expect(due.find((d) => d.title === "Deep development work")!.text).toMatch(/starts in 3 minutes, till 11:15\. Let's grind\./);
  });
  it("weekend uses the weekend schedule", () => {
    expect(dueNow(ist("2026-12-19", "10:12")).map((d) => d.title)).toContain("Develop Kairo"); // Saturday
    expect(dueNow(ist("2026-12-19", "06:12")).map((d) => d.title)).not.toContain("NIOS study session");
  });
  it("recurring reminders and the journal questions", () => {
    expect(dueNow(ist("2026-12-14", "05:58")).map((d) => d.title)).toContain("Manifestation");
    expect(dueNow(ist("2026-12-13", "07:00")).map((d) => d.title)).toContain("Weekly body measurement"); // Sunday
    expect(dueNow(ist("2026-12-14", "20:27")).find((d) => d.title === "Daily journaling")!.text).toMatch(/biggest win/);
  });
  it("keys are per day so each reminder comes once", () => {
    expect(istParts(ist("2026-12-14", "23:59")).date).toBe("2026-12-14");
    const a = dueNow(ist("2026-12-14", "09:12")), b = dueNow(ist("2026-12-14", "09:14"));
    expect(a[0].key).toBe(b[0].key);
  });
});

describe("every-3-days reminders from 12 Dec", () => {
  it("towel at 07:30 and pillow cover at 20:45 on the 12th, 15th, 18th…", () => {
    expect(dueNow(new Date("2026-12-12T07:30:00+05:30")).map((d) => d.title)).toContain("Replace your towel");
    expect(dueNow(new Date("2026-12-15T20:45:00+05:30")).map((d) => d.title)).toContain("Replace your pillow cover");
    expect(dueNow(new Date("2026-12-13T07:30:00+05:30")).map((d) => d.title)).not.toContain("Replace your towel");
  });
});

describe("toothbrush every 6 months from 12 Dec 2026", () => {
  it("comes on 12 Jun 2027 at 05:05, not before", () => {
    expect(dueNow(new Date("2027-06-12T05:05:00+05:30")).map((d) => d.title)).toContain("Replace your toothbrush");
    expect(dueNow(new Date("2027-03-12T05:05:00+05:30")).map((d) => d.title)).not.toContain("Replace your toothbrush");
    expect(dueNow(new Date("2027-12-12T05:05:00+05:30")).map((d) => d.title)).toContain("Replace your toothbrush");
  });
});

describe("answering a task reminder through the orb", () => {
  it("understands done / snooze / skip", async () => {
    const { taskReply } = await import("../operator/src/desktop/orb.mjs");
    expect(taskReply("yeah it's done")).toEqual({ action: "done" });
    expect(taskReply("snooze 20 minutes")).toEqual({ action: "snooze", minutes: 20 });
    expect(taskReply("remind me later")).toEqual({ action: "snooze", minutes: 10 });
    expect(taskReply("remind me in 2 hours")).toEqual({ action: "snooze", minutes: 120 });
    expect(taskReply("skip it")).toEqual({ action: "skip" });
    expect(taskReply("what's the weather")).toBeNull();
  });
});

describe("away from the laptop → JARVIS calls instead (only with ORB_AWAY_CALLS=on)", () => {
  const due = { due: [{ key: "k", title: "Deep development work", text: "Hey buddy…", at: "09:15" }] };
  const mk = async (idle: number, call: unknown, env: Record<string, string> = { ORB_AWAY_CALLS: "on" }) => {
    const { CornerOrb } = await import("../operator/src/desktop/orb.mjs");
    const hits: string[] = [];
    const fetchImpl = async (u: string) => { hits.push(u.replace("https://j.example", "")); return new Response(JSON.stringify(u.endsWith("/tick") ? { ok: true, data: due } : call)); };
    const orb = new CornerOrb({ handsImpl: { on() {}, cmd() {}, card() {} } as never, link: () => ({ url: "https://j.example", token: "t" }), fetchImpl: fetchImpl as never, platform: "win32", env: env as never });
    const said: string[] = []; orb.say = (async (t: string) => { said.push(t); }) as never; (orb as unknown as { idleImpl: () => Promise<number> }).idleImpl = async () => idle;
    await orb.scheduleTick();
    return { hits, said };
  };
  it("away 10 min → phones you, says nothing on the laptop", async () => {
    const r = await mk(600, { ok: true, data: { called: true } });
    expect(r.hits).toContain("/api/schedule/call");
    expect(r.said).toEqual([]);
  });
  it("at the laptop → says it, no call", async () => {
    const r = await mk(20, {});
    expect(r.hits).not.toContain("/api/schedule/call");
    expect(r.said).toEqual(["Hey buddy…"]);
  });
  it("off by default: away → no reminder call", async () => {
    const r = await mk(600, { ok: true, data: { called: true } }, {});
    expect(r.hits).not.toContain("/api/schedule/call");
  });
  it("away but no call possible (quiet hours) → says it on the laptop", async () => {
    const r = await mk(600, { ok: true, data: { called: false, why: "quiet hours" } });
    expect(r.said).toEqual(["Hey buddy…"]);
  });
});

describe("orb opens the page JARVIS chose (calendar, map, studio)", () => {
  it("'pull up the calendar' through the orb opens the calendar window", async () => {
    const { CornerOrb } = await import("../operator/src/desktop/orb.mjs");
    const open = vi.fn();
    const fetchImpl = async () => new Response(JSON.stringify({ ok: true, data: { reply: "Here's your week, sir.", did: [], navigate: "/dashboard/calendar" } }));
    const orb = new CornerOrb({ handsImpl: { on() {}, cmd() {}, card() {} } as never, link: () => ({ url: "http://localhost:3000", token: "t" }), fetchImpl: fetchImpl as never, platform: "win32", env: {} as never, open: open as never });
    orb.say = (async () => {}) as never;
    await orb.heard("jarvis pull up the calendar", "");
    expect(open).toHaveBeenCalledWith("http://localhost:3000/dashboard/calendar");
  });
});
