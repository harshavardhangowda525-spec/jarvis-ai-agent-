import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import http from "node:http";
import { EventEmitter } from "node:events";
import os from "node:os";
import path from "node:path";
import { newKey, open, seal } from "../operator/src/second/link.mjs";
import { mentionsSecondPc, secondPcCommand } from "../operator/src/second/words.mjs";
import { SecondPc, openUrl } from "../operator/src/second/pc.mjs";
import { FILES, addresses } from "../scripts/second-pc.mjs";
import { buildHands } from "../operator/src/desktop/worker.mjs";
import { CornerOrb } from "../operator/src/desktop/orb.mjs";
import { placeFor, resetHub, sayToSecondPc, secondPcRequest } from "@/lib/second-pc/hub";

describe("what counts as an order for the second PC", () => {
  const names = (t: string) => { const c = secondPcCommand(t); return c?.kind === "open" ? c.names : c; };
  it("opens things, however it's said", () => {
    expect(names("Jarvis, just go ahead and open up a trading view or zero the account on my secondary laptop")).toEqual(["trading view", "zero the"]);
    expect(names("open TradingView and Zerodha on my another PC")).toEqual(["TradingView", "Zerodha"]);
    expect(names("on my second laptop, open YouTube please")).toEqual(["YouTube"]);
    expect(names("open on my other pc Excel")).toEqual(["Excel"]);
    expect(names("can you launch notepad on laptop two")).toEqual(["notepad"]);
    expect(secondPcCommand("open Chrome and search for shoes on my second laptop")).toEqual({ kind: "job", goal: "open Chrome and search for shoes" });
    expect(placeFor("zero the").label).toBe("Zerodha");
    expect(placeFor("trading view").url).toMatch(/^https:\/\/www\.tradingview\.com/);
    expect(placeFor("YouTube").url).toMatch(/youtube/);
    expect(placeFor("Excel")).toEqual({ app: "Excel", label: "Excel" });
  });
  it("never money or power, and leaves everything else alone", () => {
    expect(secondPcCommand("buy 10 Reliance on my second laptop")).toEqual({ kind: "refuse", why: "money" });
    expect(secondPcCommand("shut down my second laptop")).toEqual({ kind: "refuse", why: "power" });
    expect(secondPcCommand("is my second laptop on?")).toEqual({ kind: "status" });
    expect(secondPcCommand("stop on my second PC")).toEqual({ kind: "stop" });
    expect(secondPcCommand("open TradingView on my second laptop and play music here")).toBeNull();
    for (const t of ["open TradingView", "shut down my laptop", "should I buy a second laptop?", "the second call was good", "open my second email"]) { expect(mentionsSecondPc(t), t).toBe(false); expect(secondPcCommand(t), t).toBeNull(); }
  });
});

describe("the sealed line", () => {
  it("only opens with the same key and direction", () => {
    const k = newKey(), s = seal(k, "up", { a: 1 });
    expect(open(k, "up", s)).toEqual({ a: 1 });
    expect(open(newKey(), "up", s)).toBeNull();
    expect(open(k, "down", s)).toBeNull();
    expect(open(k, "up", s.slice(0, -4) + "AAAA")).toBeNull();
    expect(open(k, "up", "x")).toBeNull();
  });
  it("opens only web pages, never a command, and says when Windows won't", async () => {
    const child = (ev: string) => () => { const p = Object.assign(new EventEmitter(), { unref() {} }); setTimeout(() => p.emit(ev, new Error("x")), 0); return p; };
    const run = vi.fn(child("spawn"));
    for (const u of ["file:///C:/x.exe", "javascript:alert(1)", "calc.exe"]) await expect(openUrl(u, run as never)).rejects.toThrow();
    await openUrl("https://kite.zerodha.com/", run as never);
    expect(run).toHaveBeenCalledTimes(1);
    await expect(openUrl("https://a.com/", child("error") as never)).rejects.toThrow(/didn't start the browser/);
  });
});

describe("main PC → second PC, over a real connection", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "second-")), key = newKey(), file = path.join(dir, "k.json");
  let server: http.Server, url = ""; const pcs: SecondPc[] = []; const real = global.fetch;
  const ask = vi.fn(async () => '{"action":"done","summary":"Searched for shoes."}');
  beforeAll(async () => {
    process.env.SECOND_PC_FILE = file; fs.writeFileSync(file, JSON.stringify({ key }));
    server = http.createServer(async (q, s) => {
      const chunks: Buffer[] = []; for await (const c of q) chunks.push(c as Buffer);
      const ac = new AbortController(); s.on("close", () => { if (!s.writableEnded) ac.abort(); });
      const out = await secondPcRequest(Buffer.concat(chunks).toString(), ac.signal, ask, 400);
      s.statusCode = out ? 200 : 404; s.end(out ?? "");
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });
  afterEach(() => { for (const p of pcs.splice(0)) p.stop(); resetHub(); ask.mockClear(); });
  afterAll(() => { delete process.env.SECOND_PC_FILE; server.closeAllConnections(); server.close(); });
  const start = async (over: object = {}) => {
    const opened: string[] = [], ops: Record<string, unknown>[] = [];
    const hands = { op: async (a: Record<string, unknown>) => { ops.push(a); return a.op === "uia" ? [] : a.op === "screenshot" ? { ok: true, data: "AAAA", w: 100, h: 100 } : a.app === "Nope" ? { ok: false, error: "I couldn't find an app called 'Nope' in the Start menu." } : { ok: true }; } };
    const pc = new SecondPc({ config: { key, urls: ["http://127.0.0.1:9", url] }, fetchImpl: real, hands, openPage: (u: string) => { opened.push(u); }, backoffMs: 20, ...over } as never);
    pcs.push(pc); void pc.run();
    await vi.waitFor(async () => { if (!/is on and connected/.test((await sayToSecondPc("is my second pc on")) ?? "")) throw new Error("not yet"); }, 5000);
    return { opened, ops };
  };

  it("opens both there in well under a tenth of a second, again and again", async () => {
    const { opened } = await start();
    const times: number[] = [];
    for (let i = 0; i < 20; i++) { const t = performance.now(); expect(await sayToSecondPc("open TradingView and Zerodha on my second laptop")).toBe("TradingView and Zerodha are open on your second PC, boss."); times.push(performance.now() - t); }
    expect(opened).toHaveLength(40);
    times.sort((a, b) => a - b); console.log(`order → done: median ${times[10].toFixed(1)} ms, slowest ${times[19].toFixed(1)} ms`);
    expect(times[10]).toBeLessThan(100);
  });
  it("says so when it's off, and doesn't do it later", async () => {
    expect(await sayToSecondPc("open Zerodha on my second laptop")).toMatch(/isn't answering.*nothing was done/);
    const { opened } = await start();
    await new Promise((r) => setTimeout(r, 100));
    expect(opened).toEqual([]);
  });
  it("tells you when an app isn't there", async () => {
    await start();
    expect(await sayToSecondPc("open Nope on my second laptop")).toMatch(/didn't fully work.*Nope/);
  });
  it("works on its screen, stops before anything risky, and reports back", async () => {
    await start();
    expect(await sayToSecondPc("in Chrome search for shoes on my second laptop")).toBeNull(); // the brain rephrases it
    expect(await sayToSecondPc("search for shoes on my second laptop")).toMatch(/^On it/);
    await vi.waitFor(async () => expect(await sayToSecondPc("how's my second laptop doing")).toMatch(/Last job: done\. Searched for shoes/));
    ask.mockResolvedValueOnce('{"action":"click","x":5,"y":5,"target":"Send","say":"Send the message"}');
    expect(await sayToSecondPc("write hi to Ravi on my second laptop")).toMatch(/^On it/);
    await vi.waitFor(async () => expect(await sayToSecondPc("is my second pc on")).toMatch(/not finished\. I stopped before the last part/));
  });
  it("ignores strangers, copies and old messages", async () => {
    const sig = new AbortController().signal, msg = (at = Date.now()) => ({ kind: "hello", rid: `r${at}`, at });
    expect(await secondPcRequest(seal(newKey(), "up", msg()), sig)).toBeNull();
    const m = seal(key, "up", msg());
    expect(await secondPcRequest(m, sig)).toBeTruthy();
    expect(await secondPcRequest(m, sig)).toBeNull();
    expect(open(key, "down", (await secondPcRequest(seal(key, "up", msg(Date.now() - 6e5)), sig))!).error).toMatch(/clocks/);
  });
});

it("the second PC's hands are built without the orb", () => {
  const win = fs.mkdtempSync(path.join(os.tmpdir(), "win-")), fw = path.join(win, "Microsoft.NET/Framework64/v4.0.30319");
  fs.mkdirSync(fw, { recursive: true }); fs.writeFileSync(path.join(fw, "csc.exe"), "");
  const calls: string[][] = [];
  buildHands({ platform: "win32", env: { WINDIR: win } as never, orb: false, exec: ((_: string, a: string[]) => { calls.push(a); }) as never });
  expect(calls[0].join(" ")).toContain("NOORB"); expect(calls[0].join(" ")).not.toContain("orb.cs");
});

it("the folder holds every file the second PC loads", () => {
  for (const f of FILES.filter((x) => x.endsWith(".mjs"))) for (const m of fs.readFileSync(f, "utf8").matchAll(/from "(\.[^"]+)"/g)) expect(FILES).toContain(path.posix.join(path.posix.dirname(f), m[1]));
  expect(addresses({ "Wi-Fi": [{ family: "IPv4", internal: false, address: "192.168.1.5" }], "vEthernet (WSL)": [{ family: "IPv4", internal: false, address: "172.20.0.1" }] } as never, "HOME-PC", 3000)).toEqual(["http://192.168.1.5:3000", "http://home-pc:3000", "http://home-pc.local:3000"]);
});

it("the corner orb doesn't open the dashboard here for 'open up … on my second laptop'", async () => {
  const api = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true, data: { reply: "ok" } }), headers: new Headers() }));
  const opened = vi.fn();
  const orb = new CornerOrb({ handsImpl: { on: () => () => {}, cmd: () => {}, card: () => {}, play: async () => true }, fetchImpl: api, link: () => ({ url: "http://x", token: "jmf_x" }), open: opened, platform: "win32" } as never);
  await orb.heard("Jarvis open up Zerodha on my second laptop", "");
  expect(opened).not.toHaveBeenCalled();
  expect(api.mock.calls.some((c) => String((c as unknown[])[0]).includes("/api/desktop/ask"))).toBe(true);
});
