import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/integrations/grants", () => ({ access: vi.fn(), exchange: vi.fn(), saveGrant: vi.fn() }));
import { spendsMoney, isPreview, codArgs, readRpc, prepareZeptoOrder, placeZepto } from "@/lib/zepto";

describe("Zepto: money only moves after your yes, cash on delivery only", () => {
  it("knows Zepto's real tools that spend money", () => {
    for (const n of ["create_order", "create_wallet_order", "create_online_payment_order", "create_upi_reserve_pay_order", "check_payment_status"]) expect(spendsMoney(n)).toBe(true);
    for (const n of ["search_products", "search_multiple_products", "view_cart", "update_cart", "list_order_history", "get_order_detail", "get_payment_methods", "list_saved_addresses", "select_saved_address", "get_past_order_items", "zepto_shop", "update_drop_zone"]) expect(spendsMoney(n)).toBe(false);
  });
  it("the bill preview is allowed while browsing; placing is not", () => {
    expect(isPreview("create_order", { confirmOrder: false, userAddressId: "a" })).toBe(true);
    expect(isPreview("create_order", { confirmOrder: true })).toBe(false);
    expect(isPreview("create_order", { useZeptoCash: true })).toBe(false);
    expect(isPreview("create_wallet_order", {})).toBe(false);
  });
  it("places only create_order, confirmOrder on, Zepto Cash off; tokens work once", async () => {
    expect(codArgs({ userAddressId: "a", useZeptoCash: true, riderTip: 20 })).toEqual({ confirmOrder: true, useZeptoCash: false, userAddressId: "a", riderTip: 20 });
    expect(() => prepareZeptoOrder("u", "create_wallet_order", {}, null)).toThrow("CASH_ONLY");
    expect(() => prepareZeptoOrder("u", "create_online_payment_order", {}, null)).toThrow("CASH_ONLY");
    expect(() => prepareZeptoOrder("u", "create_order", { useZeptoCash: true }, null)).toThrow("CASH_ONLY");
    const r = prepareZeptoOrder("u", "create_order", { userAddressId: "a" }, { total: 120 });
    expect(JSON.parse(r.summary).args).toEqual({ confirmOrder: true, useZeptoCash: false, userAddressId: "a" });
    await expect(placeZepto("u", "wrong")).rejects.toThrow(/expired/);
  });
  it("reads JSON and event-stream replies", () => {
    expect(readRpc('{"jsonrpc":"2.0","id":1,"result":{"ok":1}}', "application/json")?.result).toEqual({ ok: 1 });
    expect(readRpc('event: message\ndata: {"jsonrpc":"2.0","id":1,"result":{"tools":[]}}\n\n', "text/event-stream")?.result).toEqual({ tools: [] });
  });
});

import { arrival, orderIdOf } from "@/lib/zepto";
describe("Zepto: call when it's ~2 minutes away", () => {
  it("finds the order id and reads how close it is", () => {
    expect(orderIdOf({ data: { orderId: "Z123" } })).toBe("Z123");
    expect(arrival({ status: "OUT_FOR_DELIVERY", etaInMins: 2 })).toBe("arriving");
    expect(arrival({ status: "OUT_FOR_DELIVERY", etaInMins: 9 })).toBe(null);
    expect(arrival({ message: "Your rider is arriving" })).toBe("arriving");
    expect(arrival({ status: "DELIVERED" })).toBe("over");
    expect(arrival({ orderStatus: "CANCELLED" })).toBe("over");
  });
});
