import { describe, it, expect, vi, beforeEach } from "vitest";

const runSwiggy = vi.fn(), review = vi.fn();
vi.mock("@/lib/swiggy", () => ({
  callback: "http://localhost:3000/api/swiggy", domains: ["food", "im", "dineout", "scenes"],
  prepareTable: vi.fn(), runSwiggy: (...a: unknown[]) => runSwiggy(...a), review: (...a: unknown[]) => review(...a),
  sameAddress: (a: string, b: string) => a.split("__")[0] === b.split("__")[0],
}));
import { swiggyTool } from "@/lib/tools/swiggy";

const ctx = { userId: "u1" } as never;
describe("the bill comes with the cart (no second step the brain can drop)", () => {
  beforeEach(() => { runSwiggy.mockReset(); review.mockReset(); });
  it("Instamart: reading a cart with items returns Swiggy's bill and the yes-token, using the full address id", async () => {
    runSwiggy.mockResolvedValueOnce({ products: [] });
    await swiggyTool.execute({ domain: "im", name: "search_products", args: { query: "butter", addressId: "addr1__long" } }, ctx);
    runSwiggy.mockResolvedValueOnce({ items: [{ itemName: "MOOZ", quantity: 1 }], selectedAddressDetails: { id: "addr1" } });
    review.mockResolvedValue({ summary: JSON.stringify({ totalINR: "₹171" }), nonce: "tok" });
    const r = await swiggyTool.execute({ domain: "im", name: "get_cart", args: {} }, ctx);
    expect(review).toHaveBeenCalledWith("u1", "im", "addr1__long");
    expect(r.data).toMatchObject({ checkout: { bill: { totalINR: "₹171" }, confirm_token: "tok" } });
  });
  it("an empty cart, or a bill Swiggy won't give, never blocks the cart result", async () => {
    runSwiggy.mockResolvedValueOnce({ items: [], selectedAddressDetails: { id: "a" } });
    expect((await swiggyTool.execute({ domain: "im", name: "get_cart", args: {} }, ctx)).data).not.toHaveProperty("checkout");
    runSwiggy.mockResolvedValueOnce({ items: [{ itemName: "X", quantity: 1 }], selectedAddressDetails: { id: "addr1" } });
    review.mockRejectedValue(new Error("No cash option. Swiggy offered: UPI"));
    const r = await swiggyTool.execute({ domain: "im", name: "get_cart", args: {} }, ctx);
    expect(r.data).not.toHaveProperty("checkout");
    expect(JSON.stringify(r.data)).toContain("No cash option");
  });
});
