import { describe, it, expect } from "vitest";
import { buildItems, matchService, milestonesFor, pickClient, proposalNumber } from "@/lib/portal/proposal-rules";

const svc = [
  { name: "Online ordering system", category: "website", unit: "fixed", min_price: 5000, max_price: 15000, default_price: null },
  { name: "Payment gateway integration", category: "website", unit: "fixed", min_price: 2000, max_price: 5000, default_price: null },
  { name: "Additional page", category: "website", unit: "per_page", min_price: 500, max_price: 1500, default_price: 800 },
];
describe("portal proposals", () => {
  it("numbers like the portal", () => expect(proposalNumber(2026, 7)).toBe("IWA-P-2026-0007"));
  it("finds the client", () => {
    const list = [{ business_name: "Muscle House", owner_name: "Sunil", email: "a@x.in" }, { business_name: "Brew Bros Café", owner_name: "Ravi", email: "b@x.in" }];
    expect(pickClient("muscle house", list)).toEqual(list[0]);
    expect(pickClient("Ravi", list)).toEqual(list[1]);
    expect(pickClient("nobody", list)).toBeNull();
  });
  it("matches services on the price list", () => {
    expect(matchService("online ordering", svc)?.name).toBe("Online ordering system");
    expect(matchService("payment gateway", svc)?.name).toBe("Payment gateway integration");
    expect(matchService("drone delivery", svc)).toBeNull();
  });
  it("never invents a price", () => {
    const r = buildItems([{ service: "online ordering" }, { service: "extra pages", quantity: 3 }, { service: "drone delivery" }], svc, null, "Site");
    expect(r.items.map((i) => [i.name, i.amount])).toEqual([["Online ordering system", 5000], ["Additional page", 2400]]);
    expect(r.notes.join(" ")).toMatch(/drone delivery.*left out/);
    expect(buildItems([{ service: "drone delivery" }], svc, null, "Site").problem).toBeTruthy();
    expect(buildItems([], svc, null, "Site").items).toEqual([]);
  });
  it("a price you said wins; a total alone becomes one package line", () => {
    expect(buildItems([{ service: "online ordering", price: 9000 }], svc, null, "Site").items[0]).toMatchObject({ amount: 9000, source: "you_said" });
    expect(buildItems([], svc, 25000, "Café website").items).toEqual([expect.objectContaining({ name: "Café website — complete package", amount: 25000 })]);
  });
  it("40/20/20/20 adds up exactly", () => {
    const m = milestonesFor(14999);
    expect(m.map((x) => x.value)).toEqual([40, 20, 20, 20]);
    expect(m.reduce((s, x) => s + x.amount, 0)).toBe(14999);
  });
});
