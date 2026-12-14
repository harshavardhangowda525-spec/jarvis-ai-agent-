import { describe, it, expect } from "vitest";
import { analyse, levels, marketShortcut, marketSymbol, pressure, reasons, spokenReport, type Driver } from "@/lib/market/analysis";
import { driverFrom, marketKey, marketKeyOk, parseFlows } from "@/lib/market/report";
import { edgeArgs, edgeHere, safeWebUrl } from "@/lib/edge";
import type { Candle } from "@/lib/mike/types";
import { parseOpenApp } from "@/lib/local-apps";
import { commandLike } from "../operator/src/desktop/orb.mjs";

const day = 86_400_000;
function bars(closes: number[], vol = 1000): Candle[] {
  return closes.map((c, i) => ({ t: i * day, o: i ? closes[i - 1] : c, h: Math.max(c, i ? closes[i - 1] : c) + 0.5, l: Math.min(c, i ? closes[i - 1] : c) - 0.5, c, v: vol }));
}
const falling = Array.from({ length: 120 }, (_, i) => 300 - i * 0.25 + Math.sin(i / 3) * 1.5);
const drivers: Driver[] = [
  { id: "nasdaq", name: "US · Nasdaq", last: 15000, changePct: -1.2, spark: [1, 2] },
  { id: "bank", name: "Bank Nifty", last: 50000, changePct: -1.1, spark: [] },
  { id: "it", name: "Nifty IT", last: 35000, changePct: -1.4, spark: [] },
  { id: "crude", name: "Brent crude", last: 80, changePct: 1.8, spark: [], unit: "price" },
];

describe("market page — what the user says", () => {
  it("opens the page for NiftyBees chart / analysis, including mishearings", () => {
    for (const t of ["pull up NiftyBees chart and give me the whole analysis", "Jarvis, pull up Nifty Beast chart", "show me nifty bees analysis", "nifty bees chart", "open the Nifty BeES chart"]) expect(marketShortcut(t)).toBe("NIFTYBEES");
    expect(marketShortcut("bank nifty chart")).toBe("BANKNIFTY");
    expect(marketShortcut("pull up the nifty 50 chart")).toBe("NIFTY");
  });
  it("leaves trade-setup asks and unrelated talk to the brain", () => {
    for (const t of ["give me entry and stop loss for nifty bees 15 minute", "nifty bees prediction", "buy nifty bees", "open amazon", "what's the weather", ""]) expect(marketShortcut(t)).toBeNull();
  });
  it("maps names to Yahoo symbols", () => {
    expect(marketSymbol(undefined).yahoo).toBe("NIFTYBEES.NS");
    expect(marketSymbol("nifty").yahoo).toBe("^NSEI");
    expect(marketSymbol("RELIANCE").yahoo).toBe("RELIANCE.NS");
    expect(marketSymbol("x; rm -rf").symbol).toMatch(/^[A-Z0-9&-]+$/);
  });
});

describe("market page — the analysis", () => {
  it("finds support under and resistance over the price", () => {
    const d = bars(falling);
    const p = falling.at(-1)!;
    const lv = levels(d, p);
    expect(lv.support).toBeLessThan(p);
    expect(lv.resistance).toBeGreaterThan(p);
  });
  it("splits volume into sellers vs buyers", () => {
    const d = bars([10, 9, 8, 9, 8, 7, 6, 7, 6, 5, 4]);
    const pr = pressure(d);
    expect(pr.sellers + pr.buyers).toBe(100);
    expect(pr.sellers).toBeGreaterThan(50);
  });
  it("gives reasons that point the same way as the move, strongest first", () => {
    const rs = reasons("falling", drivers, { date: "13-Dec-2026", fii: -2840, dii: 1910 }, { price: 270, sma20: 274, sma50: 278, rsi: 42, volVsAvg: 1.4 });
    expect(rs).toHaveLength(3);
    expect(rs[0].bold).toMatch(/FIIs sold ₹2,840 cr/);
    expect(rs.every((r) => r.tone === "down")).toBe(true);
    expect(rs.map((r) => r.bold).join(" ")).not.toMatch(/DIIs/); // the DII buying doesn't explain a fall
  });
  it("builds a full report with a verdict and sensible levels", () => {
    const r = analyse({ symbol: "NIFTYBEES", name: "Nifty 50 ETF", daily: bars(falling), intraday: [], drivers, flows: null, asOf: 0, freshness: "closed", note: "" });
    expect(["BUY", "WAIT", "SELL"]).toContain(r.signal.verdict);
    expect(r.trend.label).toBe("downtrend");
    expect(r.signal.stopLoss).toBeLessThan(r.signal.buyBelow);
    expect(r.signal.target).toBeGreaterThan(r.price);
    expect(r.chart.length).toBe(60);
    expect(r.summary).toMatch(/Not financial advice/);
    expect(spokenReport(r)).toMatch(/^Nifty BeES is (down|up|flat).*not financial advice\.$/);
  });
  it("refuses to analyse without enough history", () => {
    expect(() => analyse({ symbol: "X", name: "X", daily: bars([1, 2, 3]), intraday: [], drivers: [], flows: null, asOf: 0, freshness: "", note: "" })).toThrow();
  });
});

describe("market page — data + access", () => {
  it("reads NSE's FII/DII rows", () => {
    expect(parseFlows([{ category: "DII **", date: "13-Dec-2026", netValue: "1,910.5" }, { category: "FII/FPI **", date: "13-Dec-2026", netValue: "-2,840.2" }])).toEqual({ date: "13-Dec-2026", fii: -2840.2, dii: 1910.5 });
    expect(parseFlows({})).toBeNull();
  });
  it("takes a driver's day move from its last two closes", () => {
    const d = driverFrom({ id: "crude", yahoo: "BZ=F", name: "Brent crude", unit: "price" }, { candles: bars([80, 81.6]), price: 81.6, prevClose: null, open: true, exchange: "" });
    expect(d?.changePct).toBe(2);
    expect(driverFrom({ id: "x", yahoo: "x", name: "x" }, null)).toBeNull();
  });
  it("the page key works today and tomorrow, for that symbol only", () => {
    const secret = "s".repeat(32), now = 1_800_000_000_000;
    const k = marketKey("NIFTYBEES", secret, now);
    expect(marketKeyOk("NIFTYBEES", k, secret, now)).toBe(true);
    expect(marketKeyOk("NIFTYBEES", k, secret, now + day)).toBe(true);
    expect(marketKeyOk("NIFTYBEES", k, secret, now + 3 * day)).toBe(false);
    expect(marketKeyOk("RELIANCE", k, secret, now)).toBe(false);
    expect(marketKeyOk("NIFTYBEES", k, "short", now)).toBe(false);
  });
});

describe("open in Edge", () => {
  it("only on the Windows laptop, and can be turned off", () => {
    expect(edgeHere({}, "win32")).toBe(true);
    expect(edgeHere({ VERCEL: "1" }, "win32")).toBe(true); // a pulled .env.local on the laptop
    expect(edgeHere({ VERCEL: "1" }, "linux")).toBe(false);
    expect(edgeHere({ EDGE_OPEN: "off" }, "win32")).toBe(false);
    expect(edgeHere({}, "linux")).toBe(false);
  });
  it("only real web addresses, as plain arguments", () => {
    expect(safeWebUrl("https://www.amazon.in/s?k=a&b=c")).toBe("https://www.amazon.in/s?k=a&b=c");
    for (const u of ["javascript:alert(1)", "file:///c:/x", "https://x.com/\" & calc", "notaurl"]) expect(safeWebUrl(u)).toBeNull();
    expect(edgeArgs("https://a.b/", true)[0]).toBe("--app=https://a.b/");
    expect(edgeArgs("https://a.b/").at(-1)).toBe("https://a.b/");
  });
});

describe("'pull up NiftyBees chart' reaches JARVIS", () => {
  it("isn't taken for an app, and the orb hears it without 'Jarvis'", () => {
    for (const t of ["pull up NiftyBees chart", "bring up the whole analysis"]) expect(parseOpenApp(t)).toBeNull();
    expect(parseOpenApp("open spotify")).toEqual(["spotify"]);
    expect(commandLike("pull up NiftyBees chart")).toBe(true);
  });
});
