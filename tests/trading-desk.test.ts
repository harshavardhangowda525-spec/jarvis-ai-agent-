import { describe, it, expect } from "vitest";
import { coach, riskPlan, roundTrips, type Fill } from "@/lib/market/trading";
import { kiteChecksum, kiteExpiry, kiteLoginUrl } from "@/lib/kite";
import { createHash } from "node:crypto";

const D = 86_400_000;
const f = (id: string, symbol: string, side: "BUY" | "SELL", qty: number, price: number, at: number): Fill => ({ id, symbol, side, qty, price, at });

describe("risk / reward for the units you buy", () => {
  it("works out ₹ risk, ₹ reward and R:R (with charges)", () => {
    const p = riskPlan({ units: 100, entry: 295, stop: 287, target: 311, costPct: 0 });
    expect(p.risk).toBe(800); expect(p.reward).toBe(1600); expect(p.rr).toBe(2); expect(p.verdict).toBe("good");
    expect(p.breakEvenWinRate).toBe(33);
    const c = riskPlan({ units: 100, entry: 295, stop: 287, target: 311 });
    expect(c.risk).toBeGreaterThan(800); expect(c.reward).toBeLessThan(1600);
  });
  it("turns rupees into units and sizes for 1% / 2% of capital", () => {
    const p = riskPlan({ amount: 29_500, entry: 295, stop: 285, target: 315, capital: 100_000, costPct: 0 });
    expect(p.units).toBe(100);
    expect(p.maxUnitsFor).toEqual([{ pct: 1, units: 100 }, { pct: 2, units: 200 }]);
    expect(p.riskPct).toBe(1);
  });
  it("flags a poor shape and bad inputs", () => {
    expect(riskPlan({ units: 10, entry: 100, stop: 90, target: 105 }).verdict).toBe("poor");
    expect(riskPlan({ units: 10, entry: 100, stop: 110, target: 120 }).verdict).toBe("invalid");
    expect(riskPlan({ units: 0, entry: 100, stop: 90, target: 120 }).verdict).toBe("invalid");
  });
});

describe("round trips + the coach", () => {
  it("matches sells to the oldest buys", () => {
    const rt = roundTrips([f("1", "X", "BUY", 10, 100, 0), f("2", "X", "BUY", 10, 110, D), f("3", "X", "SELL", 15, 120, 2 * D)]);
    expect(rt).toHaveLength(2);
    expect(rt[0]).toMatchObject({ qty: 10, buy: 100, pnl: 200 });
    expect(rt[1]).toMatchObject({ qty: 5, buy: 110, pnl: 50 });
  });
  it("spots big losses vs small wins, and holdings bleeding without a stop", () => {
    const fills: Fill[] = [];
    let t = 0;
    const trade = (sym: string, buy: number, sell: number) => { fills.push(f(`${t}b`, sym, "BUY", 10, buy, t * D), f(`${t}s`, sym, "SELL", 10, sell, t * D + 2 * D)); t += 3; };
    trade("A", 100, 102); trade("B", 100, 101); trade("C", 100, 92); trade("D", 100, 90); trade("E", 100, 103); trade("F", 100, 91);
    const rep = coach({ fills, holdings: [{ symbol: "TATA", qty: 10, avg: 100, last: 85, pnl: -150 }, { symbol: "NIFTYBEES", qty: 50, avg: 280, last: 294, pnl: 700 }], stopsOn: [], now: 200 * D });
    expect(rep.stats.trades).toBe(6);
    expect(rep.stats.winRate).toBe(50);
    expect(rep.notes[0].severity).toBe(3);
    expect(rep.notes.map((n) => n.area)).toEqual(expect.arrayContaining(["Cutting losses", "Stops"]));
    expect(rep.notes.find((n) => n.area === "Stops")!.finding).toMatch(/TATA/);
  });
  it("says so when there's nothing yet", () => {
    expect(coach({ fills: [], holdings: [], stopsOn: [] }).notes[0].area).toBe("Data");
  });
});

describe("Zerodha (Kite Connect) helpers", () => {
  it("checksum is sha256(key + request_token + secret)", () => {
    expect(kiteChecksum("k", "rt", "s")).toBe(createHash("sha256").update("krts").digest("hex"));
    expect(kiteLoginUrl("abc")).toBe("https://kite.zerodha.com/connect/login?v=3&api_key=abc");
  });
  it("the login lasts until 6 AM IST next morning", () => {
    const noonIst = Date.UTC(2026, 11, 14, 6, 30); // 12:00 IST
    expect(kiteExpiry(noonIst).toISOString()).toBe("2026-12-15T00:30:00.000Z"); // 6:00 IST on the 15th
    const fourAmIst = Date.UTC(2026, 11, 13, 22, 30); // 04:00 IST on the 14th
    expect(kiteExpiry(fourAmIst).toISOString()).toBe("2026-12-14T00:30:00.000Z");
  });
});
