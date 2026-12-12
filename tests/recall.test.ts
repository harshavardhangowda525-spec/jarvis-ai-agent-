import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { bucket, recallLine } from "@/lib/recall";
import { isRecall } from "@/lib/recall-intent";
import { CornerOrb, isRecall as orbIsRecall, isWakeUp, isOpenUp, wakeGreeting } from "../operator/src/desktop/orb.mjs";

describe("recall: 'pull up what we did yesterday'", () => {
  it("understands the ways you'd ask (dashboard and orb agree)", () => {
    for (const t of ["pull up what we did yesterday", "what went on yesterday?", "Jarvis, what did we do yesterday", "show me yesterday's recap", "catch me up on yesterday"]) {
      expect(isRecall(t), t).toBe(true); expect(orbIsRecall(t), t).toBe(true);
    }
    for (const t of ["call mom", "what's on today", "remind me tomorrow", "open the dashboard"]) expect(isRecall(t), t).toBe(false);
  });
  it("buckets a day's payments into 3-hour bars and says the day in one line", () => {
    expect(bucket([{ hour: 0, amount: 10 }, { hour: 10, amount: 5 }, { hour: 11, amount: 5 }, { hour: 23, amount: 1 }])).toEqual([10, 0, 0, 10, 0, 0, 0, 1]);
    expect(recallLine({ payments: { received: 18400, count: 4, pending: 1, byHour: [], rows: [], vsPrev: null }, crm: { newLeads: 23, called: 9, interested: 3, won: 1, reachedPct: 39, rows: [] }, timeline: [{ at: "09:00", text: "x" }] }))
      .toBe("Here's yesterday, sir — ₹18,400 came in, 23 new leads, 9 called, 1 thing we worked on.");
    expect(recallLine({ payments: null, crm: null, timeline: [] })).toMatch(/quiet/);
  });
});

describe("orb: wake up greets, open up opens", () => {
  function fakeHands() {
    const cmds: unknown[][] = [];
    return { cmds, h: { on: () => () => {}, cmd: (...p: unknown[]) => { cmds.push(p); }, card: () => {}, play: vi.fn(async () => true) } };
  }
  it("knows the phrases", () => {
    expect(isWakeUp("Jarvis, wake up")).toBe(true);
    expect(isWakeUp("Jarvis open up")).toBe(false);
    expect(isOpenUp("Jarvis open up")).toBe(true);
    expect(wakeGreeting({} as never)).toBe("At your service, sir. May I know what we're working on today?");
  });
  it("'wake up' speaks the greeting and listens — no dashboard; 'open up' opens it", async () => {
    const f = fakeHands(); const open = vi.fn();
    const orb = new CornerOrb({ handsImpl: f.h as never, link: () => ({ url: "https://j.example", token: "jmf_x" }), fetchImpl: (async () => new Response("{}", { status: 500 })) as never, platform: "win32", env: {} as never, open: open as never });
    const said: string[] = []; orb.say = (async (t: string) => { said.push(t); }) as never;
    await orb.openUp("jarvis wake up");
    expect(said[0]).toBe("At your service, sir. May I know what we're working on today?");
    expect(f.cmds).toContainEqual(["listen"]);
    expect(open).not.toHaveBeenCalled();
    vi.useFakeTimers(); const p = orb.openUp("jarvis open up"); await vi.advanceTimersByTimeAsync(2500); await p; vi.useRealTimers();
    expect(open).toHaveBeenCalledWith("https://j.example/dashboard");
  });
  it("'pull up what we did yesterday' opens the recall screen and says the day", async () => {
    const f = fakeHands(); const open = vi.fn();
    const fetchImpl = vi.fn(async (u: string) => new Response(JSON.stringify(u.endsWith("/api/recall/ticket") ? { ok: true, data: { ticket: "abc.def" } } : { ok: true, data: { line: "Here's yesterday, sir — 2 new leads." } })));
    const orb = new CornerOrb({ handsImpl: f.h as never, link: () => ({ url: "https://j.example", token: "jmf_x" }), fetchImpl: fetchImpl as never, platform: "win32", env: {} as never, open: open as never });
    const said: string[] = []; orb.say = (async (t: string) => { said.push(t); }) as never;
    await orb.recall();
    // opened with a one-time pass, so a locked / signed-out window still shows the day
    expect(open).toHaveBeenCalledWith("https://j.example/recall?t=abc.def");
    expect(said).toEqual(["Here's yesterday, sir — 2 new leads."]);
  });
});

describe("recall one-time pass", () => {
  const secret = "s".repeat(32);
  it("works once, for that user, within 2 minutes", async () => {
    const { makeTicket, redeemTicket, TICKET_MS } = await import("@/lib/recall-ticket");
    const t = makeTicket("user1", secret, 1000);
    expect(redeemTicket(t, secret, 2000)).toBe("user1");
    expect(redeemTicket(t, secret, 2000)).toBeNull(); // used
    expect(redeemTicket(makeTicket("u", secret, 1000), secret, 1000 + TICKET_MS + 1)).toBeNull(); // expired
    expect(redeemTicket(makeTicket("u", secret, 1000), "x".repeat(32), 2000)).toBeNull(); // wrong secret
    const [body] = makeTicket("u", secret, 1000).split(".");
    expect(redeemTicket(`${body}.forged`, secret, 2000)).toBeNull();
  });
});
