import { describe, it, expect } from "vitest";
import { zeptoReceipt, harvestImages, zeptoImageHost } from "@/lib/zepto-bill";

describe("zepto receipt", () => {
  it("reads items, fees, total and photos from a cart-like bill", () => {
    const bill = { cart: { items: [
      { product: { name: "Coca-Cola Can", images: [{ url: "https://cdn.zeptonow.com/coke.png" }] }, quantity: 2, sellingPriceInPaise: 4000, packSize: "300 ml" },
      { productName: "Lays Classic", qty: 1, price: 20 },
    ] }, billing: { deliveryFee: 25, handlingCharge: 9, discount: 10, toPay: 104 }, address: { fullAddress: "Home, MG Road" } };
    const r = zeptoReceipt(bill)!;
    expect(r.items).toEqual([
      { name: "Coca-Cola Can", qty: 2, price: 40, size: "300 ml", image: "https://cdn.zeptonow.com/coke.png" },
      { name: "Lays Classic", qty: 1, price: 20 },
    ]);
    expect(r.total).toBe(104);
    expect(r.lines).toContainEqual({ label: "Discount", amount: -10 });
    expect(r.lines).toContainEqual({ label: "Delivery Fee", amount: 25 });
    expect(r.address).toBe("Home, MG Road");
  });
  it("fills photos seen earlier and refuses foreign image hosts", () => {
    const seen = new Map<string, string>();
    harvestImages({ products: [{ name: "Lays Classic", imageUrl: "https://cdn.zeptonow.com/lays.png" }] }, seen);
    expect(zeptoReceipt('{"items":[{"name":"Lays Classic","quantity":1}]}', seen)!.items[0].image).toBe("https://cdn.zeptonow.com/lays.png");
    expect(zeptoImageHost("https://cdn.zeptonow.com/a.png")).toBe(true);
    expect(zeptoImageHost("https://evil.com/zeptonow.com.png")).toBe(false);
    expect(zeptoImageHost("http://cdn.zeptonow.com/a.png")).toBe(false);
  });
  it("returns null for nothing useful", () => { expect(zeptoReceipt("nope")).toBeNull(); });
});
