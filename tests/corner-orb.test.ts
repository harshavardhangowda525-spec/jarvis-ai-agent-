import { describe, it, expect, vi } from "vitest";
import { CornerOrb, isOpenUp, command, subtitle, orbLink, isDoneForToday } from "../operator/src/desktop/orb.mjs";

function fakeHands() {
  const cmds: unknown[][] = [], cards: Record<string, unknown>[] = [];
  let listener: ((ev: string, a: string[]) => void) | null = null;
  return {
    cmds, cards,
    emit: (ev: string, ...a: string[]) => listener?.(ev, a),
    h: {
      on: (f: (ev: string, a: string[]) => void) => { listener = f; return () => {}; },
      cmd: (...p: unknown[]) => { cmds.push(p); },
      card: (c: Record<string, unknown>) => { cards.push(c); },
      play: vi.fn(async (_file: string | null, start?: () => void, _text?: string) => { start?.(); return true; }),
    },
  };
}
const link = () => ({ url: "https://jarvis.example", token: "jmf_x" });
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("corner orb: words", () => {
  it("knows 'open up' and strips the wake word", () => {
    for (const t of ["Jarvis open up", "open up", "open the dashboard", "show me the dashboard", "jarvis, open it up"]) expect(isOpenUp(t)).toBe(true);
    for (const t of ["open WhatsApp", "call mom", "open the quotation for Ravi"]) expect(isOpenUp(t)).toBe(false);
    expect(command("Hey Jarvis, call Mom and tell her I'll be late")).toBe("call Mom and tell her I'll be late");
    expect(command("jarvis")).toBe("");
    expect(subtitle("**Done** — " + "x".repeat(300), 40)).toHaveLength(40);
  });
});

describe("corner orb: \"Orb\"", () => {
  it("comes up, asks what you need out loud, then listens — and reuses the greeting", async () => {
    const f = fakeHands();
    let tts = 0;
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.endsWith("/api/voice/tts")) { tts++; return new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "audio/mpeg" } }); }
      return new Response("{}", { status: 404 });
    });
    const orb = new CornerOrb({ handsImpl: f.h as never, fetchImpl: fetchImpl as never, link, platform: "win32", env: {} as never });
    orb.start();
    f.emit("summon");
    for (let i = 0; i < 20 && !f.cmds.some((c) => c[0] === "listen"); i++) await tick();
    expect(f.cards.some((c) => c.mode === "speaking" && c.text === "Yes boss, what can I do for you?")).toBe(true);
    expect(f.h.play).toHaveBeenCalledTimes(1);
    const playAt = f.cmds.findIndex((c) => c[0] === "listen");
    expect(playAt).toBeGreaterThan(-1);
    f.emit("summon");
    for (let i = 0; i < 20 && f.h.play.mock.calls.length < 2; i++) await tick();
    expect(tts).toBe(1);
    expect(command("Orb, open Spotify")).toBe("open Spotify");
  });
});

describe("corner orb: talking to JARVIS", () => {
  it("hears, asks JARVIS (laptop key), shows the subtitle and speaks the answer", async () => {
    const f = fakeHands();
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchImpl = vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (url.endsWith("/api/voice/stt")) return new Response(JSON.stringify({ ok: true, data: { text: "Jarvis, call Mom and tell her I'll be late" } }));
      if (url.endsWith("/api/desktop/ask")) return new Response(JSON.stringify({ ok: true, data: { reply: "Calling Mom now.", did: ["Calling Mom"] } }));
      if (url.endsWith("/api/voice/tts")) return new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "audio/mpeg" } });
      return new Response("{}", { status: 404 });
    });
    const orb = new CornerOrb({ handsImpl: f.h as never, fetchImpl: fetchImpl as never, link, platform: "win32", env: {} as never });
    expect(orb.start()).toBe(true);
    expect(f.cmds[0]).toEqual(["orb-on"]);
    f.emit("heard", "jarvis call mom", "UklGRg==");
    for (let i = 0; i < 20 && !f.h.play.mock.calls.length; i++) await tick();
    const ask = calls.find((c) => c.url.endsWith("/api/desktop/ask"))!;
    expect(JSON.parse(String(ask.init.body))).toEqual({ text: "call Mom and tell her I'll be late" });
    expect((ask.init.headers as Record<string, string>).Authorization).toBe("Bearer jmf_x");
    expect(f.cards.some((c) => c.mode === "speaking" && c.text === "Calling Mom now.")).toBe(true);
    expect(String(f.h.play.mock.calls[0][0])).toMatch(/jarvis-orb-.*\.mp3$/);
    expect(f.cmds).toContainEqual(["orb", "speaking"]);
  });

  it("'Jarvis, open up' opens the dashboard instead of asking JARVIS", async () => {
    const f = fakeHands();
    const open = vi.fn();
    const fetchImpl = vi.fn(async () => new Response("{}"));
    const orb = new CornerOrb({ handsImpl: f.h as never, fetchImpl: fetchImpl as never, link, platform: "win32", env: {} as never, open: open as never });
    orb.start();
    vi.useFakeTimers();
    f.emit("openup");
    await vi.advanceTimersByTimeAsync(2500);
    vi.useRealTimers();
    expect(open).toHaveBeenCalledWith("https://jarvis.example/dashboard");
    expect(f.cmds).toContainEqual(["orb", "openup"]);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("stays off outside Windows or when turned off", () => {
    expect(new CornerOrb({ handsImpl: fakeHands().h as never, platform: "linux" }).start()).toBe(false);
    expect(new CornerOrb({ handsImpl: fakeHands().h as never, platform: "win32", env: { OPERATOR_ORB: "off" } as never }).start()).toBe(false);
  });
});

describe("corner orb: laptop jobs and approvals", () => {
  it("lists the steps, waits for your yes / no, and Stop stops the job", async () => {
    const f = fakeHands();
    const orb = new CornerOrb({ handsImpl: f.h as never, fetchImpl: vi.fn() as never, link: () => null, platform: "win32", env: {} as never });
    orb.start();
    const stop = vi.fn(); orb.onStop = stop;
    orb.working("Find bakeries in Indiranagar");
    orb.step("Opening Chrome"); orb.step("Searching");
    const last = f.cards.at(-1) as { mode: string; steps: { t: string; s: string }[] };
    expect(last.mode).toBe("working");
    expect(last.steps).toEqual([{ t: "Opening Chrome", s: "done" }, { t: "Searching", s: "now" }]);
    expect(f.cmds).toContainEqual(["frame", "1"]);
    const yes = orb.approve("Send this WhatsApp to Ravi?", "Hi Ravi, here's the quotation.");
    expect((f.cards.at(-1) as { mode: string }).mode).toBe("approve");
    f.emit("orb-btn", "yes");
    expect(await yes).toBe(true);
    const no = orb.approve("Delete the file?");
    f.emit("orb-btn", "no");
    expect(await no).toBe(false);
    f.emit("orb-btn", "stop");
    expect(stop).toHaveBeenCalled();
  });
});

describe("corner orb: which JARVIS it talks to", () => {
  it("the one on this laptop when npm run local runs, the online one otherwise", () => {
    const read = () => ({ url: "https://jarvis.example", token: "jmf_x" });
    expect(orbLink(read, { JARVIS_LOCAL_URL: "http://localhost:3000/" } as never)).toEqual({ url: "http://localhost:3000", token: "jmf_x", cloud: "https://jarvis.example" });
    expect(orbLink(read, {} as never)).toEqual({ url: "https://jarvis.example", token: "jmf_x" });
    expect(orbLink(() => null, { JARVIS_LOCAL_URL: "http://localhost:3000" } as never)).toBeNull();
  });
  it("falls back to the online JARVIS when this laptop's isn't answering, and never stays silent", async () => {
    const f = fakeHands();
    const urls: string[] = [];
    const fetchImpl = vi.fn(async (url: string) => {
      urls.push(url);
      if (url.startsWith("http://localhost")) throw new TypeError("fetch failed");
      if (url.endsWith("/api/desktop/ask")) return new Response(JSON.stringify({ ok: true, data: { reply: "It's 28 degrees and sunny.", did: [] } }));
      if (url.endsWith("/api/voice/tts")) return new Response(JSON.stringify({ ok: false, error: "no voice" }), { status: 503 });
      return new Response("{}", { status: 404 });
    });
    const orb = new CornerOrb({ handsImpl: f.h as never, fetchImpl: fetchImpl as never, link, platform: "win32", env: { JARVIS_LOCAL_URL: "http://localhost:3000" } as never });
    orb.start();
    f.emit("heard", "jarvis what's the weather", "");
    for (let i = 0; i < 30 && !f.h.play.mock.calls.length; i++) await tick();
    expect(urls).toContain("https://jarvis.example/api/desktop/ask");
    expect(f.h.play.mock.calls[0]).toEqual([null, expect.any(Function), "It's 28 degrees and sunny."]);
  });
});

describe("corner orb: wake up / done for today", () => {
  it("'Jarvis, wake up' opens the dashboard; only as the whole command", () => {
    for (const t of ["Jarvis wake up", "wake up", "hey jarvis, wake up", "Jarvis, wake up — daddy's home"]) expect(isOpenUp(t), t).toBe(true);
    expect(isOpenUp("remind me to wake up at 7")).toBe(false);
  });
  it("knows when you're done for the day, not other things", () => {
    for (const t of ["that's it for today", "Jarvis, that's it for today. Turn off yourself", "turn yourself off", "shut down my laptop", "I'm done for the day"]) expect(isDoneForToday(t), t).toBe(true);
    for (const t of ["turn off the lights", "shut down EV", "that's it"]) expect(isDoneForToday(t), t).toBe(false);
  });
  it("asks first, shuts down only on yes, and 'cancel shutdown' undoes it", async () => {
    const f = fakeHands();
    const power: string[] = [];
    const fetchImpl = vi.fn(async (url: string) => url.endsWith("/api/voice/tts") ? new Response(new Uint8Array([1]), { headers: { "content-type": "audio/mpeg" } }) : new Response("{}", { status: 404 }));
    const orb = new CornerOrb({ handsImpl: f.h as never, fetchImpl: fetchImpl as never, link, platform: "win32", env: {} as never, power: ((a: string) => { power.push(a); }) as never });
    orb.start();
    const hear = async (t: string) => { f.emit("heard", t, ""); for (let i = 0; i < 30 && orb.busy; i++) await tick(); await tick(); };
    await hear("jarvis that's it for today");
    expect(power).toEqual([]);
    expect(f.cmds).toContainEqual(["listen"]);
    await hear("no");
    expect(power).toEqual([]);
    await hear("jarvis turn yourself off");
    await hear("yes");
    expect(power).toEqual(["shutdown"]);
    await hear("jarvis cancel shutdown");
    expect(power).toEqual(["shutdown", "cancel"]);
  });
});

describe("corner orb: click-to-talk without Windows speech recognition", () => {
  it("click starts recording, click again stops; JARVIS's speech-to-text reads it and JARVIS answers", async () => {
    const f = fakeHands();
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.endsWith("/api/voice/stt")) return new Response(JSON.stringify({ ok: true, data: { text: "what's on my calendar today" } }));
      if (url.endsWith("/api/desktop/ask")) return new Response(JSON.stringify({ ok: true, data: { reply: "Two meetings, boss.", did: [] } }));
      if (url.endsWith("/api/voice/tts")) return new Response(new Uint8Array([1]), { headers: { "content-type": "audio/mpeg" } });
      return new Response("{}", { status: 404 });
    });
    const orb = new CornerOrb({ handsImpl: f.h as never, fetchImpl: fetchImpl as never, link, platform: "win32", env: {} as never });
    orb.start();
    f.emit("speech", "off", "no-recognizer");
    expect(f.cards.at(-1)?.text).toMatch(/fix-voice\.cmd.*click me and talk/);
    f.emit("orb-click");
    expect(f.cmds).toContainEqual(["rec", "start"]);
    f.emit("orb-click");
    expect(f.cmds).toContainEqual(["rec", "stop"]);
    f.emit("rec-done");
    f.emit("heard", "", "UklGRg==");
    for (let i = 0; i < 30 && !f.h.play.mock.calls.length; i++) await tick();
    expect(f.cards.some((c) => c.text === "Two meetings, boss.")).toBe(true);
  });
});

describe("corner orb: listening with Windows speech recognition on", () => {
  it("'Jarvis' → listening; a click while listening sends what was said; empty speech-to-text says so", async () => {
    const f = fakeHands();
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.endsWith("/api/voice/stt")) return new Response(JSON.stringify({ ok: true, data: { text: "" } }));
      if (url.endsWith("/api/voice/tts")) return new Response(new Uint8Array([1]), { headers: { "content-type": "audio/mpeg" } });
      return new Response("{}", { status: 404 });
    });
    const orb = new CornerOrb({ handsImpl: f.h as never, fetchImpl: fetchImpl as never, link, platform: "win32", env: {} as never });
    orb.start();
    f.emit("speech", "on", "en-US");
    f.emit("wake");
    expect(f.cards.at(-1)?.mode).toBe("listening");
    f.emit("orb-click");
    expect(f.cmds).toContainEqual(["rec", "stop"]);
    f.emit("heard", "", "UklGRg==");
    for (let i = 0; i < 30 && !f.h.play.mock.calls.length; i++) await tick();
    expect(f.cards.some((c) => /didn't catch that/.test(String(c.text)))).toBe(true);
  });
});

describe("desktop speech lifecycle", () => {
  it("awaits the native fallback before listening when no server is linked", async () => {
    const f = fakeHands();
    const orb = new CornerOrb({ handsImpl:f.h as never, link:()=>null, env:{} as never });
    let finish!: (ok:boolean)=>void;
    f.h.play.mockImplementationOnce(async (_,start) => { start?.(); return new Promise<boolean>(resolve=>{finish=resolve;}); });
    const task = orb.summon();
    await tick();
    expect(orb.state).toBe("speaking");
    expect(f.cmds).not.toContainEqual(["listen"]);
    finish(true);
    await task;
    expect(f.cmds).toContainEqual(["listen"]);
    expect(orb.state).toBe("idle");
  });
  it("falls back once on decoder failure and returns to idle", async () => {
    const f = fakeHands();
    const orb = new CornerOrb({ handsImpl:f.h as never, link, fetchImpl:async()=>new Response(new Uint8Array([1]),{headers:{"content-type":"audio/wav"}}) });
    f.h.play.mockResolvedValueOnce(false);
    await orb.say("Testing");
    expect(f.h.play.mock.calls[0][0]).toMatch(/\.wav$/);
    expect(f.h.play.mock.calls[1][2]).toBe("Testing");
    expect(orb.state).toBe("idle");
  });
  it("does not replay an interrupted greeting or resume its microphone", async () => {
    const f = fakeHands();
    const orb = new CornerOrb({ handsImpl:f.h as never, link:()=>null, env:{} as never });
    let finish!: (ok:boolean)=>void;
    f.h.play.mockImplementationOnce(async () => new Promise<boolean>(r=>{finish=r;}));
    const old=orb.summon();
    await tick();
    await orb.say("New reply");
    finish(false);
    await old;
    expect(f.h.play).toHaveBeenCalledTimes(2);
    expect(f.cmds).not.toContainEqual(["listen"]);
    expect(orb.state).toBe("idle");
  });
});
