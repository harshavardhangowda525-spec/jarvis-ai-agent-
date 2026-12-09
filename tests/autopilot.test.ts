import { describe, expect, it } from "vitest";
import { decide, DEFAULT_RULES, holdReason, isAutomatedSender, normalizeRules, topicOf } from "@/lib/autopilot/rules";
import { isWakeCommand, magicPacket, normalizeMac } from "@/lib/wake/wake";
import { summarize, verifyWebhookSignature } from "@/lib/razorpay/math";
import { createHmac } from "node:crypto";

const ON = { ...DEFAULT_RULES, enabled: true };

describe("autopilot rules", () => {
  it("holds money, contracts and bookings for the user", () => {
    expect(holdReason("Can you send the invoice?", ON)).toBe("money");
    expect(holdReason("Please sign the agreement", ON)).toBe("contract");
    expect(holdReason("can we do a call tomorrow around 4?", ON)).toBe("booking");
    expect(holdReason("can we do a call tomorrow around 4?", { ...ON, meetings: true })).toBeNull();
    expect(holdReason("How much for a salon website?", ON)).toBeNull();
  });
  it("auto-replies only when autopilot and the channel are on", () => {
    expect(decide("How much for a website?", "instagram", ON).action).toBe("auto");
    expect(decide("How much for a website?", "instagram", DEFAULT_RULES).action).toBe("draft");
    expect(decide("How much for a website?", "email", { ...ON, email: false }).action).toBe("draft");
    expect(decide("Refund please", "email", ON)).toMatchObject({ action: "draft", hold: "money" });
  });
  it("classifies topics", () => {
    expect(topicOf("How much for a salon website?")).toBe("price");
    expect(topicOf("can I see your portfolio")).toBe("portfolio");
    expect(topicOf("Thanks!")).toBe("thanks");
  });
  it("never answers robots", () => {
    expect(isAutomatedSender("noreply@github.com")).toBe(true);
    expect(isAutomatedSender("ravi@fitzone.in", "Website")).toBe(false);
    expect(isAutomatedSender("ravi@x.in", "hi", { "list-unsubscribe": "<mailto:x>" })).toBe(true);
  });
  it("fills missing rules with safe defaults", () => {
    expect(normalizeRules({ enabled: "yes", email: false })).toEqual({ ...DEFAULT_RULES, email: false });
  });
});

describe("wake on LAN", () => {
  it("hears the wake phrase", () => {
    expect(isWakeCommand("Jarvis, wake up, daddy's home")).toBe(true);
    expect(isWakeCommand("jarvis wake up daddys home")).toBe(true);
    expect(isWakeCommand("Turn on my laptop")).toBe(true);
    expect(isWakeCommand("wake me up at 7")).toBe(false);
  });
  it("builds the magic packet", () => {
    expect(normalizeMac("aa-bb-cc-dd-ee-ff")).toBe("AA:BB:CC:DD:EE:FF");
    expect(normalizeMac("nope")).toBeNull();
    const p = magicPacket("AA:BB:CC:DD:EE:FF");
    expect(p.length).toBe(102);
    expect([...p.slice(0, 6)]).toEqual([255, 255, 255, 255, 255, 255]);
    expect([...p.slice(96)]).toEqual([0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff]);
  });
});

describe("razorpay", () => {
  it("verifies webhook signatures", () => {
    const body = '{"event":"payment.captured"}';
    const sig = createHmac("sha256", "s3cret").update(body).digest("hex");
    expect(verifyWebhookSignature(body, sig, "s3cret")).toBe(true);
    expect(verifyWebhookSignature(body, sig, "other")).toBe(false);
    expect(verifyWebhookSignature(body, null, "s3cret")).toBe(false);
  });
  it("summarizes captured payments", () => {
    const now = Date.UTC(2026, 11, 9, 12);
    const s = summarize([
      { id: "a", amount: 4850000, status: "captured", method: "upi", created_at: now / 1000 - 60 },
      { id: "b", amount: 100000, status: "failed", method: "card", created_at: now / 1000 - 60 },
      { id: "c", amount: 200000, status: "captured", method: "card", created_at: now / 1000 - 86_400 },
    ], now, "Asia/Kolkata");
    expect(s.today).toBe(48500);
    expect(s.yesterday).toBe(2000);
    expect(s.last30).toBe(50500);
    expect(s.series).toHaveLength(30);
    expect(s.methods[0]).toMatchObject({ method: "UPI" });
  });
});
