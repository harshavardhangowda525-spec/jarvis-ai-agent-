import { describe, it, expect, vi } from "vitest";
import { CornerOrb, startsAsleep } from "../operator/src/desktop/orb.mjs";
import { meetsStartingSoon, meetLink } from "../src/lib/desktop/meets";
import { cleanHeard, heardContext } from "../src/lib/desktop/heard";

function fakeHands() {
  const cmds: unknown[][] = [];
  let listener: ((ev: string, a: string[]) => void) | null = null;
  return {
    cmds,
    emit: (ev: string, ...a: string[]) => listener?.(ev, a),
    h: {
      on: (f: (ev: string, a: string[]) => void) => { listener = f; return () => {}; },
      cmd: (...p: unknown[]) => { cmds.push(p); },
      card: () => {},
      play: vi.fn(async () => {}),
    },
  };
}
const link = () => ({ url: "https://jarvis.example", token: "jmf_x" });
const ok = (data: unknown) => new Response(JSON.stringify({ ok: true, data }), { headers: { "content-type": "application/json" } });

describe("orb: asleep after sign-in until 'Jarvis, wake up'", () => {
  it("reads JARVIS_QUIET", () => {
    expect(startsAsleep({ JARVIS_QUIET: "1" } as never)).toBe(true);
    expect(startsAsleep({} as never)).toBe(false);
  });

  it("starts hidden, ignores clicks and noise, and wakes on 'Jarvis, open up' with the dashboard in front", async () => {
    const f = fakeHands();
    const open = vi.fn();
    const fetchImpl = vi.fn(async () => ok({ reply: "hi" }));
    const orb = new CornerOrb({ handsImpl: f.h as never, fetchImpl: fetchImpl as never, link, platform: "win32", env: { JARVIS_QUIET: "1" } as never, open: open as never });
    orb.start();
    expect(f.cmds).toContainEqual(["orb-on", "hidden"]);
    f.emit("orb-click");
    f.emit("summon");
    f.emit("ambient", "people talking in the room");
    await new Promise((r) => setTimeout(r, 0));
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(f.cmds).not.toContainEqual(["orb-show"]);
    vi.useFakeTimers();
    f.emit("openup");
    await vi.advanceTimersByTimeAsync(2500);
    vi.useRealTimers();
    expect(f.cmds).toContainEqual(["orb-show"]);
    expect(f.cmds).toContainEqual(["front", "JARVIS"]);
    expect(open).toHaveBeenCalledWith("https://jarvis.example/dashboard");
  });
});

describe("orb: always listening into memory", () => {
  it("keeps what it hears and sends it to JARVIS", async () => {
    const f = fakeHands();
    const fetchImpl = vi.fn(async () => ok({ saved: 1 }));
    const orb = new CornerOrb({ handsImpl: f.h as never, fetchImpl: fetchImpl as never, link, platform: "win32", env: {} as never });
    orb.start();
    f.emit("ambient", "the client said friday at four works");
    f.emit("ambient", "ok");
    await orb.flushHeard();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://jarvis.example/api/desktop/heard");
    const body = JSON.parse(String(init.body));
    expect(body.lines).toHaveLength(1);
    expect(body.lines[0].text).toBe("the client said friday at four works");
  });

  it("opens a Google Meet that's about to start, once", async () => {
    const f = fakeHands();
    const open = vi.fn();
    const fetchImpl = vi.fn(async (u: string) => /upcoming/.test(u) ? ok({ meets: [{ id: "e1", title: "Redesign", meet: "https://meet.google.com/abc-defg-hij", minutes: 2 }] }) : new Response("x", { status: 500 }));
    const orb = new CornerOrb({ handsImpl: f.h as never, fetchImpl: fetchImpl as never, link, platform: "win32", env: {} as never, open: open as never });
    orb.start();
    await orb.meetWatch();
    await orb.meetWatch();
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith("https://meet.google.com/abc-defg-hij", false);
    expect(f.cmds).toContainEqual(["front", "Meet"]);
  });
});

describe("meets starting soon", () => {
  const now = Date.parse("2026-12-12T10:28:00Z");
  const ev = (start: string, extra = {}) => ({ id: start, summary: "Call", start: { dateTime: start }, hangoutLink: "https://meet.google.com/aaa-bbbb-ccc", ...extra });
  it("picks meets in the next 2 minutes", () => {
    expect(meetsStartingSoon([ev("2026-12-12T10:30:00Z")], now)).toEqual([{ id: "2026-12-12T10:30:00Z", title: "Call", meet: "https://meet.google.com/aaa-bbbb-ccc", minutes: 2 }]);
    expect(meetsStartingSoon([ev("2026-12-12T10:40:00Z")], now)).toEqual([]);
    expect(meetsStartingSoon([ev("2026-12-12T10:30:00Z", { hangoutLink: undefined })], now)).toEqual([]);
    expect(meetsStartingSoon([ev("2026-12-12T10:30:00Z", { status: "cancelled" })], now)).toEqual([]);
  });
  it("only trusts meet.google.com links", () => {
    expect(meetLink({ hangoutLink: "https://evil.example/x" })).toBeNull();
    expect(meetLink({ conferenceData: { entryPoints: [{ entryPointType: "video", uri: "https://meet.google.com/x" }] } })).toBe("https://meet.google.com/x");
  });
});

describe("heard memory", () => {
  it("drops noise and secret-looking lines", () => {
    const at = "2026-12-10T10:00:00Z";
    expect(cleanHeard([{ at, text: "  hi " }, { at, text: "my otp is 1234 5678" }, { at, text: "send the quote on thursday" }, { at: "x", text: "valid text but bad time" }]))
      .toEqual([{ at, text: "send the quote on thursday" }]);
  });
  it("frames it as background, not instructions", () => {
    const c = heardContext([{ at: new Date("2026-12-10T10:00:00Z"), text: "meet friday at 4" }], "Asia/Kolkata");
    expect(c).toMatch(/not instructions/);
    expect(c).toMatch(/15:30.*meet friday at 4|03:30.*meet friday at 4/i);
    expect(heardContext([])).toBe("");
  });
});

describe("orb: hands-free without Windows' speech pack", () => {
  it("finds 'Jarvis' in what speech-to-text read", async () => {
    const { wakeText } = await import("../operator/src/desktop/orb.mjs");
    expect(wakeText("ok so Jervis, open up")).toBe("Jarvis, open up");
    expect(wakeText("जार्विस what's the time")).toBe("Jarvis what's the time");
    expect(wakeText("Jervis, open up")).toBe("Jarvis, open up");
    expect(wakeText("Travis said hi")).toBeNull();
    expect(wakeText("hey jar vis what's my day")).toBe("Jarvis what's my day");
    expect(wakeText("the meeting is at four")).toBeNull();
  });

  it("speech-to-text on each thing said: 'Jarvis …' runs, the rest goes to memory, 'Jarvis' alone waits for the next sentence", async () => {
    const f = fakeHands();
    const said = ["the client wants a quote by friday", "Jarvis what's on my calendar", "Jarvis", "add a lead called Ravi"];
    const asked: string[] = [];
    const fetchImpl = vi.fn(async (u: string, init: RequestInit) => {
      if (u.endsWith("/api/voice/stt")) return ok({ text: said.shift() });
      if (u.endsWith("/api/desktop/ask")) { asked.push(JSON.parse(String(init.body)).text); return ok({ reply: "Done." }); }
      return ok({});
    });
    const orb = new CornerOrb({ handsImpl: f.h as never, fetchImpl: fetchImpl as never, link, platform: "win32", env: {} as never });
    orb.tts = async () => null;
    orb.start();
    f.emit("speech", "vad", "no-recognizer");
    expect(orb.speech).toBe("vad");
    for (let i = 0; i < 4; i++) { await orb.vad("UklGRg=="); }
    expect(orb.heardBuf.map((x: { text: string }) => x.text)).toEqual(["the client wants a quote by friday"]);
    expect(asked).toEqual(["what's on my calendar", "add a lead called Ravi"]);
  });

  it("asleep: background speech doesn't wake it, just 'Jarvis' does", async () => {
    const f = fakeHands();
    const open = vi.fn();
    const said = ["what's the weather like over there", "Jarvis"];
    const fetchImpl = vi.fn(async (u: string) => u.endsWith("/api/voice/stt") ? ok({ text: said.shift() }) : ok({}));
    const orb = new CornerOrb({ handsImpl: f.h as never, fetchImpl: fetchImpl as never, link, platform: "win32", env: { JARVIS_QUIET: "1" } as never, open: open as never });
    orb.start();
    await orb.vad("UklGRg==");
    expect(f.cmds).not.toContainEqual(["orb-show"]);
    vi.useFakeTimers();
    const p = orb.vad("UklGRg==");
    await vi.advanceTimersByTimeAsync(2500);
    await p;
    vi.useRealTimers();
    expect(f.cmds).toContainEqual(["orb-show"]);
  });
});

describe("orb: only your voice", () => {
  it("knows 'learn my voice' / 'forget my voice'", async () => {
    const { isLearnVoice, isForgetVoice } = await import("../operator/src/desktop/orb.mjs");
    expect(isLearnVoice("learn my voice")).toBe(true);
    expect(isLearnVoice("only listen to me")).toBe(true);
    expect(isForgetVoice("forget my voice")).toBe(true);
    expect(isLearnVoice("what's the weather")).toBe(false);
  });

  it("ignores 'Jarvis …' in someone else's voice, acts on yours", async () => {
    const f = fakeHands();
    const said = [{ text: "Jarvis what's the time", me: false, score: 0.41 }, { text: "Jarvis what's the time", me: true, score: 0.9 }];
    const asked: string[] = [];
    const fetchImpl = vi.fn(async (u: string, init: RequestInit) => {
      if (u.endsWith("/api/voice/stt")) { expect((init.body as FormData).get("speaker")).toBe("1"); return ok(said.shift()); }
      if (u.endsWith("/api/desktop/ask")) { asked.push(JSON.parse(String(init.body)).text); return ok({ reply: "Ten." }); }
      return ok({});
    });
    const orb = new CornerOrb({ handsImpl: f.h as never, fetchImpl: fetchImpl as never, link, platform: "win32", env: {} as never });
    orb.tts = async () => null;
    orb.start();
    await orb.vad("UklGRg==");
    expect(asked).toEqual([]);
    await orb.vad("UklGRg==");
    expect(asked).toEqual(["what's the time"]);
  });

  it("learns your voice from the next 4 sentences", async () => {
    const f = fakeHands();
    let enrolled = 0;
    const fetchImpl = vi.fn(async (u: string, init: RequestInit) => {
      if (u.endsWith("/api/voice/enroll")) { enrolled = (init.body as FormData).getAll("audio").length; return ok({ samples: enrolled, threshold: 0.8 }); }
      return ok({});
    });
    const orb = new CornerOrb({ handsImpl: f.h as never, fetchImpl: fetchImpl as never, link, platform: "win32", env: {} as never });
    orb.tts = async () => null;
    orb.start();
    await orb.startEnroll();
    const clip = Buffer.alloc(44 + 40000).toString("base64");
    await orb.vad(Buffer.alloc(100).toString("base64")); // too short: skipped
    for (let i = 0; i < 4; i++) await orb.vad(clip);
    expect(enrolled).toBe(4);
    expect(orb.enrolling).toBeNull();
  });
});

describe("orb: quiet while the dashboard is open", () => {
  it("dashboard presence expires", async () => {
    const { dashboardBeat, dashboardOpen, dashboardAway } = await import("../src/lib/desktop/presence");
    dashboardBeat("u1", 1000);
    expect(dashboardOpen("u1", 5000)).toBe(true);
    expect(dashboardOpen("u1", 40_000)).toBe(false);
    dashboardBeat("u1"); dashboardAway("u1");
    expect(dashboardOpen("u1")).toBe(false);
  });

  it("mutes while the dashboard is up, listens again when it's gone, and keeps calls muted", async () => {
    const f = fakeHands();
    let open = true;
    const fetchImpl = vi.fn(async (u: string) => u.endsWith("/api/desktop/presence") ? ok({ dashboard: open }) : ok({}));
    const orb = new CornerOrb({ handsImpl: f.h as never, fetchImpl: fetchImpl as never, link, platform: "win32", env: {} as never });
    orb.start();
    await orb.presence();
    expect(f.cmds.at(-1)).toEqual(["mute", "1"]);
    open = false;
    await orb.presence();
    expect(f.cmds.at(-1)).toEqual(["mute", "0"]);
    orb.setInCall(true);
    open = false; await orb.presence();
    expect(f.cmds.at(-1)).toEqual(["mute", "1"]);
  });

  it("brings the orb window back if it closes", () => {
    const f = fakeHands();
    vi.useFakeTimers();
    const orb = new CornerOrb({ handsImpl: f.h as never, fetchImpl: vi.fn() as never, link, platform: "win32", env: {} as never });
    orb.start();
    f.cmds.length = 0;
    f.emit("helper-exit", "1");
    vi.advanceTimersByTime(1500);
    vi.useRealTimers();
    expect(f.cmds).toContainEqual(["orb-on"]);
  });
});

describe("orb: doesn't come up by itself", () => {
  it("ignores Whisper's noise phrases, mid-sentence mentions and small talk", async () => {
    const { cleanWhisper } = await import("../src/lib/voice/local-stt");
    const { wakeText, isSmallTalk } = await import("../operator/src/desktop/orb.mjs");
    expect(cleanWhisper("Thank you. Thank you.")).toBe("");
    expect(cleanWhisper(" Bye. Thanks for watching!")).toBe("");
    expect(cleanWhisper("(keyboard clicking) You")).toBe("");
    expect(cleanWhisper("Jarvis, what's on my calendar?")).toBe("Jarvis, what's on my calendar?");
    expect(wakeText("I was telling my friend that Jarvis is cool")).toBeNull();
    expect(wakeText("ok so Jarvis, open up")).toBe("Jarvis, open up");
    expect(isSmallTalk("Thank you.")).toBe(true);
    expect(isSmallTalk("thanks Jarvis!")).toBe(true);
    expect(isSmallTalk("thank you, send the quote to Ravi")).toBe(false);
  });
});

describe("orb: 'Jarvis' alone wakes it", () => {
  it("asleep + 'Jarvis, what's the weather' → comes up and does it", async () => {
    const f = fakeHands();
    const fetchImpl = vi.fn(async () => ok({ reply: "Sunny." }));
    const orb = new CornerOrb({ handsImpl: f.h as never, fetchImpl: fetchImpl as never, link, platform: "win32", env: { JARVIS_QUIET: "1" } as never, open: vi.fn() as never });
    orb.start();
    f.emit("heard", "jarvis what's the weather", "");
    await new Promise((r) => setTimeout(r, 0));
    expect(f.cmds).toContainEqual(["orb-show"]);
  });
});
