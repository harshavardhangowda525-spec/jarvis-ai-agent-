import { describe, it, expect } from "vitest";
import { haversineKm, kindOf, pickIndex, distanceLine, fmtKm, validHere } from "@/lib/geo/rules";

const places = [{ name: "Third Wave Coffee" }, { name: "Blue Tokai" }, { name: "Café Noir" }];
describe("geo view rules", () => {
  it("knows what you asked for", () => {
    expect(kindOf("nearest cafés").label).toBe("cafés");
    expect(kindOf("restaurants near me").label).toBe("restaurants");
    expect(kindOf("a pharmacy close by").label).toBe("pharmacies");
  });
  it("measures straight-line distance", () => {
    const km = haversineKm({ lat: 12.9719, lng: 77.6412 }, { lat: 12.9784, lng: 77.6455 });
    expect(km).toBeGreaterThan(0.8); expect(km).toBeLessThan(0.95);
  });
  it("understands which one you mean", () => {
    expect(pickIndex("the second one", places)).toBe(1);
    expect(pickIndex("number 3", places)).toBe(2);
    expect(pickIndex("the last one", places)).toBe(2);
    expect(pickIndex("blue tokai", places)).toBe(1);
    expect(pickIndex("the nearest", places)).toBe(0);
    expect(pickIndex("the ninth one", places)).toBeNull();
    expect(pickIndex(2, places)).toBe(1);
  });
  it("says the distance from real numbers only", () => {
    expect(distanceLine({ id: "1", name: "Blue Tokai", kind: "", address: null, lat: 0, lng: 0, km: 0.9, drive: { km: 1.2, min: 5 }, walk: { km: 1, min: 13 } }))
      .toBe("Blue Tokai is 1.2 km from you by road — about 5 min by car, or 13 min on foot.");
    expect(distanceLine({ id: "1", name: "X", kind: "", address: null, lat: 0, lng: 0, km: 0.64 })).toBe("X is 640 m from you in a straight line.");
    expect(fmtKm(2.345)).toBe("2.3 km");
  });
  it("rejects a bad location", () => {
    expect(validHere(0, 0)).toBe(false); expect(validHere(95, 10)).toBe(false); expect(validHere(12.97, 77.64)).toBe(true);
  });
});
