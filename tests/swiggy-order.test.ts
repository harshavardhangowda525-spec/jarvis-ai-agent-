import { describe, it, expect, vi, beforeEach } from "vitest";

const review = vi.fn();
const confirm = vi.fn();
vi.mock("@/lib/swiggy", () => ({ review: (...a: unknown[]) => review(...a), confirm: (...a: unknown[]) => confirm(...a) }));
import { swiggyOrderTool } from "@/lib/tools/swiggy-order";

const ctx = { userId: "u1" } as never;
describe("Swiggy order by voice, only with your yes", () => {
  beforeEach(() => { review.mockReset(); confirm.mockReset(); });
  it("checkout returns the bill and a token, and places nothing", async () => {
    review.mockResolvedValue({ summary: JSON.stringify({ items: [{ name: "Cappuccino", quantity: 1 }], totalINR: "₹180", address: "Home" }), nonce: "tok" });
    const r = await swiggyOrderTool.execute({ step: "checkout", domain: "food", addressId: "a1" }, ctx);
    expect(r.data).toMatchObject({ confirm_token: "tok", bill: { totalINR: "₹180" } });
    expect(confirm).not.toHaveBeenCalled();
  });
  it("won't place without the yes and the token", async () => {
    await expect(swiggyOrderTool.execute({ step: "place", domain: "food", addressId: "a1", confirm_token: "tok" }, ctx)).rejects.toThrow(/yes/);
    await expect(swiggyOrderTool.execute({ step: "place", domain: "food", addressId: "a1", confirmed: true }, ctx)).rejects.toThrow(/yes/);
    expect(confirm).not.toHaveBeenCalled();
  });
  it("places after the yes", async () => {
    confirm.mockResolvedValue({ orderId: "123" });
    const r = await swiggyOrderTool.execute({ step: "place", domain: "food", addressId: "a1", confirm_token: "tok", confirmed: true }, ctx);
    expect(confirm).toHaveBeenCalledWith("u1", "tok");
    expect(r.data).toMatchObject({ placed: true, swiggy: { orderId: "123" } });
  });
  it("a changed cart is refused, never retried", async () => {
    confirm.mockRejectedValue(new Error("Cart changed"));
    await expect(swiggyOrderTool.execute({ step: "place", domain: "food", addressId: "a1", confirm_token: "tok", confirmed: true }, ctx)).rejects.toThrow(/changed/);
    expect(confirm).toHaveBeenCalledTimes(1);
  });
  it("no cash quote → explains instead of paying online", async () => {
    review.mockRejectedValue(new Error("No complete cash quote"));
    await expect(swiggyOrderTool.execute({ step: "checkout", domain: "food", addressId: "a1" }, ctx)).rejects.toThrow(/cash-on-delivery/);
  });
});
