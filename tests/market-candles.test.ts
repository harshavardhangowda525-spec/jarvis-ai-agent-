import { describe, it, expect } from "vitest";
import { withLive } from "@/lib/market/candles";
import { vwapSeries } from "@/components/market/candle-chart";

const IST = 5.5 * 3600_000;
const at = (hhmm: string) => Date.parse(`2026-12-15T${hhmm}:00Z`) - IST; // IST wall time → UTC ms

describe("live candles", () => {
  const bars = [{ t: at("09:15"), o: 290, h: 291, l: 289.5, c: 290.5, v: 100 }, { t: at("09:20"), o: 290.5, h: 291.2, l: 290.1, c: 291, v: 80 }];
  it("folds the live price into the forming candle", () => {
    const out = withLive(bars, 291.8, "5m", at("09:22"));
    expect(out).toHaveLength(2);
    expect(out[1]).toMatchObject({ o: 290.5, h: 291.8, c: 291.8 });
  });
  it("starts a new candle when its 5-minute bucket begins", () => {
    const out = withLive(bars, 290.9, "5m", at("09:26"));
    expect(out).toHaveLength(3);
    expect(out[2]).toMatchObject({ t: at("09:25"), o: 291, c: 290.9, l: 290.9, h: 291 });
  });
  it("leaves daily candles and missing prices alone", () => {
    expect(withLive(bars, 300, "1d", at("09:26"))).toBe(bars);
    expect(withLive(bars, null, "5m", at("09:26"))).toBe(bars);
  });
  it("VWAP resets each trading day", () => {
    const v = vwapSeries([{ t: at("09:15"), o: 1, h: 12, l: 8, c: 10, v: 10 }, { t: at("09:20"), o: 1, h: 22, l: 18, c: 20, v: 10 }, { t: at("09:15") + 86_400_000, o: 1, h: 32, l: 28, c: 30, v: 5 }]);
    expect(v[0]).toBe(10); expect(v[1]).toBe(15); expect(v[2]).toBe(30);
  });
});
