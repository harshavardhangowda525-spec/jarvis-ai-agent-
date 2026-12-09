import { describe, expect, it, vi, beforeAll } from "vitest";
vi.mock("server-only", () => ({}));
import { e164, opener, callsConfigured } from "@/lib/calls/sarvam-agent";

describe("phone numbers", () => {
  it("cleans what people type", () => {
    expect(e164("+91<6360471652>")).toBe("+916360471652");
    expect(e164("6360471652")).toBe("+916360471652");
    expect(e164("063604-71652")).toBe("+916360471652");
    expect(e164("080 6426 0541")).toBe("+918064260541");
    expect(e164("+1 (415) 555-0100")).toBe("+14155550100");
    expect(e164("12")).toBeNull();
    expect(e164("")).toBeNull();
  });
});

describe("what the agent says first", () => {
  it("always says it's an AI assistant to a business", () => {
    const o = opener("business", { ownerName: "Harsha", purpose: "i'd like to order one cappuccino for pickup.", toName: "Third Wave Coffee" });
    expect(o).toMatch(/AI assistant calling on behalf of Harsha/);
    expect(o).toMatch(/I'd like to order one cappuccino for pickup\.$/);
  });
  it("test call to you", () => {
    expect(opener("me", { ownerName: "Harsha", purpose: "" })).toMatch(/test call/);
    expect(opener("me", { ownerName: "Harsha", purpose: "today's status" })).toMatch(/calling about today's status/);
  });
});

describe("settings", () => {
  beforeAll(() => { for (const k of ["SARVAM_AGENT_API_KEY", "SARVAM_API_KEY", "SARVAM_ORG_ID"]) delete process.env[k]; });
  it("names what's missing", () => {
    const c = callsConfigured();
    expect(c.ok).toBe(false);
    if (!c.ok) expect(c.missing).toContain("SARVAM_AGENT_API_KEY");
    process.env.SARVAM_API_KEY = "sk_samvaad_x";
    const d = callsConfigured();
    if (!d.ok) expect(d.missing).not.toContain("SARVAM_AGENT_API_KEY");
  });
});
