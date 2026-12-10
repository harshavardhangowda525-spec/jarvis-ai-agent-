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
