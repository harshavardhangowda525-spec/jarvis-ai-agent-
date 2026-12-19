import { describe, it, expect } from "vitest";
import { withClaude, withGoogle } from "@/lib/ai/agent";

describe("Google on the PC (Antigravity plan) as the backup brain", () => {
  it("comes right after Claude, before the free brains", () => {
    expect(withGoogle(withClaude(["groq", "gemini"], { all: true, fallback: true }), true)).toEqual(["claude", "antigravity", "groq", "gemini"]);
    expect(withGoogle(withClaude(["groq", "gemini"], { all: false, fallback: true }), true)).toEqual(["groq", "claude", "antigravity", "gemini"]);
    expect(withGoogle(["groq", "gemini"], true)).toEqual(["groq", "antigravity", "gemini"]);
    expect(withGoogle(["claude", "groq"], false)).toEqual(["claude", "groq"]);
  });

  it("reads Gemini CLI's answers, tool requests and plan limits", async () => {
    const { geminiArgs, parseGemini, jsonInstructions } = await import("../edith/google-bridge.mjs");
    expect(geminiArgs("")).not.toContain("-m");
    expect(geminiArgs("gemini-2.5-pro")).toEqual(expect.arrayContaining(["-m", "gemini-2.5-pro", "--output-format", "json"]));
    expect(geminiArgs("bad; rm -rf")).not.toContain("-m");
    expect(jsonInstructions(["get_time"])).toMatch(/tool_calls/);
    expect(parseGemini(JSON.stringify({ response: "Hello boss" }), "", [])).toEqual({ text: "Hello boss", toolCalls: [] });
    const r = parseGemini(JSON.stringify({ response: '```json\n{"reply":"","tool_calls":[{"name":"get_time","arguments":{}},{"name":"rm","arguments":{}}]}\n```' }), "", ["get_time"]);
    expect(r.toolCalls.map((c: { name: string }) => c.name)).toEqual(["get_time"]);
    expect(() => parseGemini(JSON.stringify({ error: { message: "Quota exceeded for quota metric" } }), "", [])).toThrow(/Google/);
    try { parseGemini("", "RESOURCE_EXHAUSTED: 429", []); } catch (e) { expect((e as { status: number }).status).toBe(429); }
  });
});

describe("Claude comes back first once its limit resets", () => {
  it("a Claude plan limit skips Claude for 10 minutes, then it's tried first again", async () => {
    const { parkFor } = await import("@/lib/ai/agent");
    expect(parkFor({ status: 429 }, "claude")).toBe(600_000);
    expect(parkFor({ status: 429 }, "groq")).toBe(20_000);
  });
});

describe("Codex on the PC (ChatGPT plan) after Google", () => {
  it("order: Claude → Google → Codex → the rest", async () => {
    const { withCodex } = await import("@/lib/ai/agent");
    expect(withCodex(withGoogle(withClaude(["groq", "gemini"], { all: true, fallback: true }), true), true)).toEqual(["claude", "antigravity", "codex", "groq", "gemini"]);
    expect(withCodex(withClaude(["groq", "gemini"], { all: true, fallback: true }), true)).toEqual(["claude", "codex", "groq", "gemini"]);
    expect(withCodex(["groq"], false)).toEqual(["groq"]);
  });
  it("reads Codex's answers and its usage limit", async () => {
    const { codexArgs, parseCodex } = await import("../edith/codex-bridge.mjs");
    expect(codexArgs("/tmp/a.txt")).toEqual(expect.arrayContaining(["exec", "-s", "read-only", "--output-last-message", "/tmp/a.txt", "-"]));
    expect(parseCodex("hi boss", "", [])).toEqual({ text: "hi boss", toolCalls: [] });
    expect(parseCodex('{"reply":"","tool_calls":[{"name":"get_time","arguments":{}}]}', "", ["get_time"]).toolCalls[0].name).toBe("get_time");
    try { parseCodex("", "ERROR: You've hit your usage limit.", []); throw new Error("no"); } catch (e) { expect((e as { status: number }).status).toBe(429); }
  });
});

describe("a stuck PC bridge doesn't leave JARVIS on 'processing'", () => {
  it("waits 40 s for the first word by default (CLAUDE_FIRST_WORD_MS changes it)", async () => {
    const { bridgeFirstWordMs } = await import("@/lib/ai/agent");
    expect(bridgeFirstWordMs({} as never)).toBe(40_000);
    expect(bridgeFirstWordMs({ CLAUDE_FIRST_WORD_MS: "45000" } as never)).toBe(45_000);
    expect(bridgeFirstWordMs({ CLAUDE_FIRST_WORD_MS: "100" } as never)).toBe(40_000);
  });
  it("skips Claude for 1 minute after it timed out (not 5, which blacked out every reply after)", async () => {
    const { parkFor } = await import("@/lib/ai/agent");
    const t = Object.assign(new Error("timed out"), { name: "FirstTokenTimeout" });
    expect(parkFor(t, "claude")).toBe(60_000);
    expect(parkFor(t, "groq")).toBe(0);
  });
});

describe("brain order: Claude first, then Groq, then Codex — never Gemini", () => {
  it("is the default for every agent", async () => {
    const { brainOrder } = await import("@/lib/ai/agent");
    expect(brainOrder({} as never)).toEqual(["claude", "claude2", "codex"]);
    expect(brainOrder({ BRAIN_ORDER: "claude,groq,gemini,codex" } as never)).toEqual(["claude", "codex"]);
    expect(brainOrder({ BRAIN_ORDER: "claude, codex, groq" } as never)).toEqual(["claude", "codex"]);
    expect(brainOrder({ BRAIN_ORDER: "off" } as never)).toBeNull();
  });
});

describe("ASTON builds websites with Claude first, Codex as backup", () => {
  it("claude, then codex — not groq (keeps Groq's free limit for your chat), never gemini", async () => {
    const { astonOrder } = await import("@/lib/ai/agent");
    expect(astonOrder({} as never)).toEqual(["claude", "claude2", "codex"]);
    expect(astonOrder({ ASTON_BRAIN_ORDER: "codex,gemini,groq" } as never)).toEqual(["codex"]);
    expect(astonOrder({ ASTON_BRAIN_ORDER: "off" } as never)).toBeNull();
  });
});

describe("Codex bridge: model and reasoning", () => {
  it("passes the model and Medium reasoning to codex", async () => {
    const { codexArgs } = await import("../edith/codex-bridge.mjs");
    const a = codexArgs("out.txt", "gpt-6.3-astra", "medium");
    expect(a.slice(0, 5)).toEqual(["exec", "-m", "gpt-6.3-astra", "-c", "model_reasoning_effort=medium"]);
    expect(codexArgs("out.txt", "", "")).not.toContain("-c");
  });
});

describe("a website build never blocks your chat", () => {
  it("builds use all but one bridge slot", async () => {
    const { laneCanRun } = await import("../edith/claude-lanes.mjs");
    expect(laneCanRun(0, 2, true)).toBe(true);
    expect(laneCanRun(1, 2, true)).toBe(false); // the last slot is kept for chat
    expect(laneCanRun(1, 2, false)).toBe(true);
    expect(laneCanRun(0, 1, true)).toBe(true);  // a one-slot bridge still works
  });
});

describe("cloud backup brain (phone app with the laptop away)", () => {
  it("is off unless CLOUD_BRAIN_FALLBACK is set, and takes only cloud brains", async () => {
    const { cloudFallback } = await import("@/lib/ai/agent");
    expect(cloudFallback({} as never)).toEqual([]);
    expect(cloudFallback({ CLOUD_BRAIN_FALLBACK: "off" } as never)).toEqual([]);
    expect(cloudFallback({ CLOUD_BRAIN_FALLBACK: "Groq, gemini, claude" } as never)).toEqual(["groq", "gemini"]);
  });
});
