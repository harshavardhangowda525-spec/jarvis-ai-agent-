import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/integrations/grants", () => ({ access: vi.fn(), exchange: vi.fn(), saveGrant: vi.fn() }));
import { spendsMoney, cashOnly, readRpc, prepareZeptoOrder, placeZepto } from "@/lib/zepto";

describe("Zepto: money only moves after your yes, cash on delivery only", () => {
  it("knows which tools spend money", () => {
    for (const n of ["place_order", "confirm_order", "checkout", "create_order", "pay_for_order", "submit_order"]) expect(spendsMoney(n)).toBe(true);
    for (const n of ["search_products", "get_cart", "update_cart", "add_to_cart", "get_orders", "get_payment_methods", "order_preview", "list_addresses"]) expect(spendsMoney(n)).toBe(false);
  });
  it("cash on delivery only", () => {
    expect(cashOnly({ paymentMethod: "COD" })).toBe(true);
    expect(cashOnly({ payment: { mode: "CASH_ON_DELIVERY" } })).toBe(true);
    expect(cashOnly({ paymentMethod: "UPI" })).toBe(false);
    expect(cashOnly({ paymentMethod: "ZEPTO_CASH" })).toBe(false);
    expect(cashOnly({ paymentMethod: "wallet" })).toBe(false);
    expect(cashOnly({ addressId: "x" })).toBe(false); // no payment chosen = not placed
  });
  it("refuses a non-cash review, and a token works once", async () => {
    expect(() => prepareZeptoOrder("u", "place_order", { paymentMethod: "CARD" }, null)).toThrow("CASH_ONLY");
    expect(() => prepareZeptoOrder("u", "get_cart", { paymentMethod: "COD" }, null)).toThrow();
    prepareZeptoOrder("u", "place_order", { paymentMethod: "COD" }, { total: 120 });
    await expect(placeZepto("u", "wrong")).rejects.toThrow(/expired/);
  });
  it("reads JSON and event-stream replies", () => {
    expect(readRpc('{"jsonrpc":"2.0","id":1,"result":{"ok":1}}', "application/json")?.result).toEqual({ ok: 1 });
    expect(readRpc('event: message\ndata: {"jsonrpc":"2.0","id":1,"result":{"tools":[]}}\n\n', "text/event-stream")?.result).toEqual({ tools: [] });
  });
});
