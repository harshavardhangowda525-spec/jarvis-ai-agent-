import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
import { costInr, monthlyBudgetInr, maxOutputTokens } from "@/lib/ai/paid-budget";

describe("AI Credits budget", () => {
  it("prices a call in rupees", () => {
    expect(costInr(1_000_000, 0, [88, 440])).toBe(88);
    expect(costInr(1000, 300, [88, 440])).toBeCloseTo(0.088 + 0.132, 5);
  });
  it("reads the cap and output limit from the environment", () => {
    process.env.JARVIS_MONTHLY_BUDGET_INR = "500"; process.env.JARVIS_MAX_OUTPUT_TOKENS = "300";
    expect(monthlyBudgetInr()).toBe(500); expect(maxOutputTokens()).toBe(300);
    process.env.JARVIS_MAX_OUTPUT_TOKENS = "nonsense"; expect(maxOutputTokens()).toBe(300);
  });
});

import { completeWithFallback } from "@/lib/ai/complete";
import { notePaid, paidAllowed } from "@/lib/ai/paid-budget";
import type { AiConfig } from "@/lib/env";
describe("the monthly cap holds everywhere", () => {
  it("background answers stop using AI Credits once the limit is reached, even when the database can't answer", async () => {
    const fetch = vi.fn(async () => Response.json({ choices: [{ message: { content: "ok" } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }));
    vi.stubGlobal("fetch", fetch);
    const paid = [{ provider: "aicredits", kind: "openai", apiKey: "k", baseUrl: "https://mock.invalid/v1", model: "m" }] as AiConfig[];
    expect(await completeWithFallback(paid, "s", "u")).toBe("ok");
    notePaid(500);
    expect(await paidAllowed()).toBe(false);
    await expect(completeWithFallback(paid, "s", "u")).rejects.toThrow(/limit/);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
