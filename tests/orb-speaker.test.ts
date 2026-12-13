import { describe, it, expect } from "vitest";
import { OrbSpeaker as OS } from "../operator/src/spotify/speaker.mjs";
const OrbSpeaker = OS as unknown as new (o: Record<string, unknown>) => { ensure(): Promise<void>; start(): boolean };

describe("the orb's Spotify speaker", () => {
  it("opens the speaker page with the laptop key in the hash, and reopens it when it's not ready", async () => {
    const visited: string[] = []; let reloads = 0; let title = "JARVIS speaker · ready";
    const page = { isClosed: () => false, goto: async (u: string) => { visited.push(u); }, title: async () => title, reload: async () => { reloads++; } };
    const ctx = { pages: () => [page], newPage: async () => page, on: () => {}, newCDPSession: async () => { throw new Error("no cdp"); }, close: async () => {} };
    const s = new OrbSpeaker({ link: () => ({ url: "https://j.example", token: "jmf_abc" }), launch: async () => ctx as never, env: {} });
    await s.ensure();
    expect(visited).toEqual(["https://j.example/speaker#k=jmf_abc"]);
    await s.ensure(); expect(reloads).toBe(0);
    title = "JARVIS speaker · account_error"; await s.ensure(); expect(reloads).toBe(1);
  });
  it("does nothing when turned off or not linked", async () => {
    expect(new OrbSpeaker({ env: { OPERATOR_SPEAKER: "off" } }).start()).toBe(false);
    await new OrbSpeaker({ link: () => null, launch: async () => { throw new Error("should not launch"); }, env: {} }).ensure();
  });
});
