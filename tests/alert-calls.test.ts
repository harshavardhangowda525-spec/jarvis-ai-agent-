import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { quietNow, alertPurpose } from "@/lib/calls/alert-calls";

describe("quiet hours", () => {
  const at = (iso: string) => new Date(iso);
  it("22-8 in India", () => {
    expect(quietNow("Asia/Kolkata", "22-8", at("2026-12-09T17:00:00Z"))).toBe(true);  // 22:30 IST
    expect(quietNow("Asia/Kolkata", "22-8", at("2026-12-09T01:00:00Z"))).toBe(true);  // 06:30 IST
    expect(quietNow("Asia/Kolkata", "22-8", at("2026-12-09T06:00:00Z"))).toBe(false); // 11:30 IST
  });
  it("can be switched off", () => expect(quietNow("Asia/Kolkata", "off", at("2026-12-09T17:00:00Z"))).toBe(false));
});

describe("what the call is about", () => {
  it("one thing", () => expect(alertPurpose([{ key: "a", text: "the Cafe website build is done." }])).toBe("the Cafe website build is done"));
  it("many things, capped", () => {
    const p = alertPurpose(Array.from({ length: 6 }, (_, i) => ({ key: String(i), text: `thing ${i}` })));
    expect(p).toMatch(/^6 things: thing 0; thing 1; thing 2; thing 3; and 2 more on your dashboard$/);
  });
});
