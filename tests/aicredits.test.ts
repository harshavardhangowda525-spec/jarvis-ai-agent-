import { afterEach, expect, it, vi } from "vitest";
vi.hoisted(() => {
  process.env.AI_CREDITS_API_KEY = "mock-private";
  process.env.AI_CREDITS_MODEL = "openai/gpt-4o-mini";
  process.env.AI_CREDITS_BASE_URL = "https://mock.invalid/v1/";
  process.env.JARVIS_PROVIDER = "aicredits";
  process.env.GROQ_API_KEY = "mock-other";
});
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/ai/operator", () => ({ operatorPromptFor: async () => "" }));
import { agentConfigs, runAgent } from "@/lib/ai/agent";
import { getOpenAiClient } from "@/lib/ai/client";
import { completeDetailed, streamWithFallback } from "@/lib/ai/complete";
import { env, listConfiguredProviders, resolveAiConfigs } from "@/lib/env";
const configs = () => agentConfigs("jarvis", null).configs;
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("requires opt-in and HTTPS, fails closed without credentials, and keeps other providers intact", () => {
  expect(configs().map(c => c.provider)).toEqual(["aicredits"]);
  expect(resolveAiConfigs("groq").map(c => c.provider)).not.toContain("aicredits");
  expect(resolveAiConfigs("groq")[0].provider).toBe("groq");
  expect(JSON.stringify(listConfiguredProviders())).not.toContain("mock-private");
  const key = env.aiCreditsApiKey, url = env.aiCreditsBaseUrl;
  try {
    Object.assign(env, { aiCreditsApiKey: "" });
    expect(agentConfigs("jarvis", null).missing).toContain("AI_CREDITS_API_KEY");
    Object.assign(env, { aiCreditsApiKey: key, aiCreditsBaseUrl: "http://mock.invalid" });
    expect(configs()).toEqual([]);
  } finally { Object.assign(env, { aiCreditsApiKey: key, aiCreditsBaseUrl: url }); }
});

it("uses Bearer, configured model/base, JSON mode, usage and a reused client", async () => {
  const request = vi.fn().mockResolvedValue(Response.json({ choices: [{ message: { content: "{}" } }], usage: { prompt_tokens: 9, completion_tokens: 1 } }));
  vi.stubGlobal("fetch", request);
  expect(getOpenAiClient(configs()[0])).toBe(getOpenAiClient(configs()[0]));
  expect(await completeDetailed(configs(), "Return JSON", "Hello", { json: true })).toMatchObject({ text: "{}", inTok: 9, outTok: 1 });
  const [url, init] = request.mock.calls[0];
  expect(url).toBe("https://mock.invalid/v1/chat/completions");
  expect(new Headers(init.headers).get("authorization")).toBe("Bearer mock-private");
  expect(JSON.parse(init.body)).toMatchObject({ model: "openai/gpt-4o-mini", response_format: { type: "json_object" } });
});

it.each([401, 429, 503])("sanitizes HTTP %i without duplicate inference or fallback", async status => {
  const request = vi.fn().mockResolvedValue(Response.json({ error: { message: "mock-private" } }, { status }));
  vi.stubGlobal("fetch", request);
  await expect(completeDetailed([...configs(), ...resolveAiConfigs("groq")], "s", "u")).rejects.toThrow(status === 401 ? /authentication failed/ : status === 429 ? /rate limited/ : /HTTP 503/);
  expect(request).toHaveBeenCalledTimes(1);
});

it("cancels in flight and times out", async () => {
  vi.stubGlobal("fetch", (_url: string, init: RequestInit) => new Promise((_, reject) => {
    init.signal!.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
  }));
  await expect(completeDetailed(configs(), "s", "u", { timeoutMs: 15 })).rejects.toThrow(/timed out/);
  const ac = new AbortController();
  const task = streamWithFallback(configs(), "s", "u", () => {}, { signal: ac.signal });
  setTimeout(() => ac.abort(), 10);
  await expect(task).rejects.toThrow(/cancelled/);
});

function sse(...deltas: object[]) {
  return new Response(deltas.map(delta => "data: " + JSON.stringify({ choices: [{ delta }] }) + "\n\n").join("") + "data: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
}
it("streams a split tool call and returns the tool result with bounded context and instructions", async () => {
  const request = vi.fn().mockResolvedValueOnce(sse(
    { tool_calls: [{ index: 0, id: "a", function: { name: "calculator", arguments: '{"expression":' } }] },
    { tool_calls: [{ index: 0, function: { arguments: '"8+9"}' } }] }
  )).mockResolvedValueOnce(sse({ content: "Sev" }, { content: "enteen" }));
  vi.stubGlobal("fetch", request);
  const events = [];
  for await (const ev of runAgent({ userId: "u", assistantName: "JARVIS", displayName: null, timezone: "UTC", message: "Add those",
    history: Array.from({ length: 40 }, (_, i) => ({ role: "user" as const, content: i === 39 ? "8 and 9" : "past " + i })),
    prefetch: { brain: Promise.resolve(null), memories: Promise.resolve([]) } })) events.push(ev);
  expect(events.at(-1)).toEqual({ type: "done", text: "Seventeen" });
  expect(request).toHaveBeenCalledTimes(2);
  const body = JSON.parse(request.mock.calls[1][1].body);
  expect(body.stream).toBe(true);
  expect(body.messages[0].role).toBe("system");
  expect(body.messages.at(-1)).toMatchObject({ role: "tool", tool_call_id: "a", content: expect.stringContaining("17") });
  expect(body.messages).toContainEqual({ role: "user", content: "8 and 9" });
  expect(body.messages.length).toBeLessThan(22);
  expect(JSON.stringify(events)).not.toContain("mock-private");
});
