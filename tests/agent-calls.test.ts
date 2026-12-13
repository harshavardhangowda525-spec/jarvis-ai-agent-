import { describe, expect, it, vi, beforeAll } from "vitest";
vi.mock("server-only", () => ({}));
import { e164, opener, callsConfigured, orderOpener, orderScript, spokenNumber, unknownVariables, agentApp, orderApp, ORDER_AGENT } from "@/lib/calls/sarvam-agent";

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
    expect(o).toMatch(/I'm JARVIS, Harsha's AI personal assistant/);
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

describe("ordering script", () => {
  const order = { item: "cappuccino", quantity: "one" };
  it("opens like a person would, and says it's an AI assistant", () => {
    expect(orderOpener({ ownerName: "Harsha", toName: "Third Wave Coffee", order })).toBe(
      "Hello, am I speaking with Third Wave Coffee? Hi, I'm JARVIS, Harsha's AI personal assistant. I'd like to order one cappuccino — is that available?",
    );
  });
  it("places the order, asks the price, and asks for the QR on your WhatsApp", () => {
    const s = orderScript({ ownerName: "Harsha", toName: "Cafe", order, payTo: "+916360471652" });
    expect(s).toMatch(/place an order for one cappuccino/);
    expect(s).toMatch(/How much will that be/);
    expect(s).toMatch(/payment QR code or UPI ID on WhatsApp to 6 3 6 0 4, 7 1 6 5 2\? Harsha will pay you right away/);
    expect(s).toMatch(/never pay on the call/);
    expect(orderScript({ ownerName: "Harsha", order, payTo: null })).toMatch(/tell me your UPI ID/);
  });
  it("reads numbers digit by digit", () => expect(spokenNumber("+916360471652")).toBe("6 3 6 0 4, 7 1 6 5 2"));
});

describe("Sarvam variables the agent doesn't have", () => {
  it("reads the names out of Sarvam's error", () => {
    expect(unknownVariables("Agent variables '{'task', 'order_item', 'call_kind'}' not found in agent variables of app 'Jarvis-x'")).toEqual(["task", "order_item", "call_kind"]);
    expect(unknownVariables("something else")).toEqual([]);
  });
});

describe("two Sarvam agents: one orders, one calls you", () => {
  it("calls to you use the 'me' agent when it's set; orders use the main one", () => {
    const e = { SARVAM_APP_ID: "order-agent", SARVAM_APP_VERSION: "3", SARVAM_ME_APP_ID: "me-agent", SARVAM_ME_APP_VERSION: "2" } as unknown as NodeJS.ProcessEnv;
    expect(agentApp("business", e)).toEqual({ app_id: "order-agent", app_version: 3 });
    // calls to you: always the "JARVIS calls me" agent, whatever the settings say
    expect(agentApp("me", e)).toEqual({ app_id: "Conversatio-6c64dd55-51e6", app_version: 3 });
    expect(agentApp("alert", e)).toEqual({ app_id: "Conversatio-6c64dd55-51e6", app_version: 3 });
    expect(agentApp("me", { SARVAM_APP_ID: "order-agent", SARVAM_APP_VERSION: "3" } as unknown as NodeJS.ProcessEnv)).toEqual({ app_id: "Conversatio-6c64dd55-51e6", app_version: 3 });
  });
});

describe("orders always use the Sarvam ordering agent", () => {
  it("defaults to Conversatio-a91caafa-adee v4", () => {
    expect(orderApp({} as NodeJS.ProcessEnv)).toEqual({ app_id: "Conversatio-a91caafa-adee", app_version: 4 });
    expect(orderApp({ SARVAM_APP_ID: "general", SARVAM_APP_VERSION: "9" } as never)).toEqual(ORDER_AGENT);
  });
  it("can be overridden", () => {
    expect(orderApp({ SARVAM_ORDER_APP_ID: "x", SARVAM_ORDER_APP_VERSION: "5" } as never)).toEqual({ app_id: "x", app_version: 5 });
    expect(orderApp({ SARVAM_ORDER_APP_ID: "Conversatio-a91caafa-adee" } as never).app_version).toBe(4);
    expect(orderApp({ SARVAM_RESTAURANT_APP_VERSION: "3" } as never)).toEqual({ app_id: "Conversatio-a91caafa-adee", app_version: 3 });
  });
});
