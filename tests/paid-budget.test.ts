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
