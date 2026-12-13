import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
import { findPayee, withinLimits, limits } from "@/lib/razorpay/payees";

describe("JARVIS pays only people you added, within your limits", () => {
  const list = [{ name: "Ravi Kumar", fa: "fa_1", to: "ravi@okaxis", at: "" }, { name: "Priya Designs", fa: "fa_2", to: "bank ****1234", at: "" }];
  it("finds the payee you mean, never a guess", () => {
    expect(findPayee(list, "ravi")?.fa).toBe("fa_1");
    expect(findPayee(list, "Priya Designs")?.fa).toBe("fa_2");
    expect(findPayee(list, "Suresh")).toBeNull();
    expect(findPayee([...list, { name: "Ravi Sharma", fa: "fa_3", to: "x@y", at: "" }], "ravi")).toBeNull(); // two Ravis → ask
  });
  it("keeps to the per-payment and daily limits", () => {
    const l = limits({} as never);
    expect(l).toEqual({ each: 5000, day: 15000 });
    expect(withinLimits(2000, 0, l)).toBeNull();
    expect(withinLimits(6000, 0, l)).toMatch(/per payment/);
    expect(withinLimits(4000, 12000, l)).toMatch(/today's limit/);
    expect(withinLimits(0, 0, l)).toMatch(/more than/);
    expect(limits({ PAYOUT_MAX_EACH: "20000", PAYOUT_MAX_DAY: "50000" } as never)).toEqual({ each: 20000, day: 50000 });
  });
});

describe("people already in RazorpayX contacts", () => {
  it("a unique name match is enough; two matches never pay", () => {
    const rx = [{ name: "Anil Printers", fa: "fa_9", to: "anil@ybl", at: "" }, { name: "Anil Kumar", fa: "fa_8", to: "bank ****9911", at: "" }];
    expect(findPayee(rx, "Anil Printers")?.fa).toBe("fa_9");
    expect(findPayee(rx, "anil")).toBeNull();
  });
});
