import { describe, it, expect, vi } from "vitest";
import { waNumber, dailyCap, mergeInbox, readState, deviceOnline } from "@/lib/whatsapp/rules";
import { parseRow, gapMs, yoursNow, sameStart, WhatsAppWeb as WA } from "../operator/src/whatsapp/web.mjs";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const WhatsAppWeb = WA as any;

describe("whatsapp rules", () => {
  it("normalises numbers", () => {
    expect(waNumber("98450 12345")).toBe("919845012345");
    expect(waNumber("+91 98450-12345")).toBe("919845012345");
    expect(waNumber("09845012345")).toBe("919845012345");
    expect(waNumber("+1 415 555 0100")).toBe("14155550100");
    expect(waNumber("12345")).toBeNull();
    expect(waNumber("call me")).toBeNull();
  });
  it("caps per day", () => {
    expect(dailyCap({})).toBe(Infinity);
    expect(dailyCap({ WHATSAPP_DAILY_CAP: "10" })).toBe(10);
    expect(dailyCap({ WHATSAPP_DAILY_CAP: "9999" })).toBe(9999);
    expect(dailyCap({ WHATSAPP_DAILY_CAP: "x" })).toBe(Infinity);
  });
  it("merges inbox: the same message twice is one, the same text later is a new message", () => {
    const a = mergeInbox([], [{ chat: "Ravi", text: "ok", at: "2026-12-13T10:00:00Z" }, { chat: "Ravi", text: "ok", at: "2026-12-13T10:00:30Z" }, { chat: "", text: "x", at: "2026-12-13T10:00:00Z" }]);
    expect(a).toHaveLength(1);
    expect(mergeInbox(a, [{ chat: "Ravi", text: "ok", at: "2026-12-13T10:01:00Z" }])).toHaveLength(1);
    expect(mergeInbox(a, [{ chat: "Ravi", text: "ok", at: "2026-12-14T09:00:00Z" }])).toHaveLength(2); // "ok" again next day
  });
  it("reads state and online", () => {
    const s = readState(null);
    expect(s.queue).toEqual([]);
    expect(deviceOnline(s)).toBe(false);
    s.device.seen = new Date().toISOString();
    expect(deviceOnline(s)).toBe(true);
  });
});

describe("whatsapp web device", () => {
  it("parses chat rows", () => {
    expect(parseRow("Ravi Client\n10:42 am\nSure, 4 pm works\n2")).toEqual({ chat: "Ravi Client", text: "Sure, 4 pm works" });
    expect(parseRow("Café\nYesterday\nPayment QR\n1")).toEqual({ chat: "Café", text: "Payment QR" });
    expect(parseRow("only")).toBeNull();
  });
  it("spaces sends 3-6 s", () => {
    expect(gapMs(() => 0)).toBe(3000);
    expect(gapMs(() => 0.999)).toBeLessThan(6000);
  });
  it("checks in, opens for QR when asked, and reports", async () => {
    const page = { $: vi.fn(async () => null), goto: vi.fn(async () => {}), bringToFront: vi.fn(async () => {}) };
    const ctx = { on: vi.fn(), pages: () => [page], newPage: async () => page, newCDPSession: async () => { throw new Error("no"); }, close: async () => {} };
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ data: { jobs: [], open: true } })));
    const w = new WhatsAppWeb({ fetchImpl, link: () => ({ url: "http://x", token: "jmf_t" }), launch: async () => ctx, env: {}, linkedFile: "/nonexistent/.linked" });
    await w.tick();
    expect(fetchImpl).toHaveBeenCalledOnce();
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://x/api/whatsapp/device");
    expect(JSON.parse(String(init.body))).toMatchObject({ loggedIn: false, needsQr: false });
    expect(page.goto).toHaveBeenCalledWith("https://web.whatsapp.com/", expect.anything());
  });
  it("keeps reports when JARVIS is unreachable", async () => {
    const w = new WhatsAppWeb({ fetchImpl: async () => { throw new Error("down"); }, link: () => ({ url: "http://x", token: "t" }), env: {}, linkedFile: "/nonexistent/.linked" });
    w.sent.push({ id: "1", ok: true });
    await expect(w.tick()).rejects.toThrow("down");
    expect(w.sent).toHaveLength(1);
  });
});

describe("chat rows with avatar initials and unread labels", () => {
  it("reads the real name, not the initials or the label", () => {
    expect(parseRow("CM\nClient Man 56758\n7:21 pm\nHi Harshavardhan, thank you\n1", "Client Man 56758")).toEqual({ chat: "Client Man 56758", text: "Hi Harshavardhan, thank you" });
    expect(parseRow("1 unread message\nHome Minister\n10:28 pm\nHey i want a website for my cafe\n1", "Home Minister")).toEqual({ chat: "Home Minister", text: "Hey i want a website for my cafe" });
    expect(parseRow("CM\nClient Man 56758\n7:21 pm\nHi there\n1")).toEqual({ chat: "Client Man 56758", text: "Hi there" });
    expect(parseRow("2 unread messages\nA\nAkshay Anna\n4:44 pm\nUser in limit\n2")).toEqual({ chat: "Akshay Anna", text: "User in limit" });
  });
});

describe("states aren't messages", () => {
  it("ignores typing / recording", () => {
    expect(parseRow("Home Minister\n10:29 pm\ntyping…\n1", "Home Minister")).toBeNull();
    expect(parseRow("Home Minister\n10:29 pm\nrecording audio...\n1", "Home Minister")).toBeNull();
  });
});

import { pickNew } from "../operator/src/whatsapp/web.mjs";
describe("new messages even when already read", () => {
  const row = (title: string, msg: string, o: { unread?: boolean; mine?: boolean; group?: boolean } = {}) => ({ raw: `${title}\n10:30 am\n${msg}`, title, unread: !!o.unread, mine: !!o.mine, group: !!o.group });
  it("only chats with an unread badge count — a changed preview without one may be YOUR reply", () => {
    const last = new Map<string, string>();
    expect(pickNew([row("Mom", "old msg"), row("Ravi", "hi", { unread: true })], last, true).map((p: any) => p.chat)).toEqual(["Ravi"]);
    // a changed latest message with no unread badge (could be your own reply with the tick icon missed) → never answered
    expect(pickNew([row("Mom", "hello"), row("Ravi", "hi", { unread: true })], last)).toEqual([]);
    // a new unread message → answered
    expect(pickNew([row("Mom", "are you coming?", { unread: true }), row("Ravi", "hi", { unread: true })], last).map((p: any) => p.text)).toEqual(["are you coming?"]);
    // nothing changed → nothing new
    expect(pickNew([row("Mom", "hello"), row("Ravi", "hi", { unread: true })], last)).toEqual([]);
  });
  it("our own messages and groups are ignored", () => {
    const last = new Map<string, string>([["Mom", "hello"], ["Family", "x"]]);
    expect(pickNew([row("Mom", "Hey! What's up?", { mine: true }), row("Family", "Dinner?", { group: true, unread: true })], last)).toEqual([]);
  });
});

describe("only real incoming messages", () => {
  it("skips your own chat, drafts, and spots a chat you answered yourself", () => {
    expect(parseRow("+91 63604 71652\n(You)\n11:42 am\nhttps://instagram.com/p/x", "+91 63604 71652")).toBeNull();
    expect(parseRow("Mom\n11:52 am\nDraft: Hi there", "Mom")).toBeNull();
    const last = new Map<string, string>();
    expect(yoursNow([{ raw: "Mom\n10:00\nok", title: "Mom", mine: true }], last)).toEqual([]);
    expect(yoursNow([{ raw: "Mom\n10:05\ncoming home", title: "Mom", mine: true }], last)).toEqual([{ chat: "Mom", text: "coming home" }]);
    expect(sameStart("Hi! Harshavardhan Gowda is a bit busy right now", "hi! harshavardhan gowda is a bit busy right now — he'll")).toBe(true);
    const seen = new Map<string, string>();
    pickNew([{ raw: "Mom\n10:00\nHello", title: "Mom" }], seen, true);
    // your own reply on the phone (no unread badge, ticks not recognised) is never treated as new from them
    expect(pickNew([{ raw: "Mom\n10:01\nOn my way", title: "Mom" }], seen)).toEqual([]);
    expect(pickNew([{ raw: "Mom\n10:02\nHello again", title: "Mom", unread: true }], seen)).toEqual([{ chat: "Mom", text: "Hello again" }]);
  });
});
