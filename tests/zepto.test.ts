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

import { access } from "@/lib/integrations/grants";
import { runZepto } from "@/lib/zepto";
import { afterEach } from "vitest";

describe("Zepto device binding through the MCP session", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });
  function setup(opts: { device?: string; lookup?: boolean; reject?: boolean; clientId?: boolean } = {}) {
    vi.mocked(access).mockResolvedValue("mock-token");
    const calls: { name: string; args: Record<string, unknown>; headers: Headers }[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      const { id, method, params } = JSON.parse(String(init.body));
      const reply = (result: object) => Response.json({ id, jsonrpc: "2.0", result }, { headers: { "mcp-session-id": "session" } });
      const inputSchema = { properties: { deviceId: opts.clientId ? { description: "client-generated UUID" } : { description: "Zepto-issued ID" } }, required: ["deviceId"] };
      if (method === "initialize") return reply({});
      if (method === "notifications/initialized") return new Response(null, { status: 202 });
      if (method === "tools/list") return reply({ tools: [
        { name: "search_products" }, { name: "update_cart", inputSchema }, { name: "create_order", inputSchema },
        ...(opts.lookup ? [{ name: "get_device_id", inputSchema: {} }] : []),
      ] });
      calls.push({ name: params.name, args: params.arguments, headers: new Headers(init.headers) });
      if (params.name === "search_products") return reply({ structuredContent: { price: 99, deviceId: opts.device } });
      if (params.name === "get_device_id") return reply({ structuredContent: { device_id: "lookup-id" } });
      if (opts.reject) return new Response(null, { status: 401 });
      if (params.name === "create_order") return reply({ structuredContent: params.arguments.confirmOrder ? { orderId: "mock-order" } : { total: 99 } });
      return reply({ structuredContent: { updated: true } });
    });
    return calls;
  }

  it("uses Zepto's device from search to cart, preview and a single confirmed COD call", async () => {
    const calls = setup({ device: "server-only-id" });
    expect(await runZepto("shopper", "search_products")).toEqual({ price: 99 });
    const cartItems = [{ productVariantId: "v", storeProductId: "s", quantity: 1 }];
    await runZepto("shopper", "update_cart", { cartItems, deviceId: "invented" });
    expect(calls[1].args).toEqual({ cartItems, deviceId: "server-only-id" });
    expect(calls[1].headers.get("mcp-session-id")).toBe("session");
    const bill = await runZepto("shopper", "create_order", { confirmOrder: false });
    const review = prepareZeptoOrder("shopper", "create_order", {}, bill);
    expect(review.summary).not.toContain("server-only-id");
    expect(await placeZepto("shopper", review.nonce)).toEqual({ orderId: "mock-order" });
    await expect(placeZepto("shopper", review.nonce)).rejects.toThrow(/expired/);
    expect(calls[2].args).toMatchObject({ deviceId: "server-only-id", confirmOrder: false });
    expect(calls[3].args).toEqual({ deviceId: "server-only-id", confirmOrder: true, useZeptoCash: false });
    expect(calls).toHaveLength(4);
  });

  it("uses an advertised read-only device lookup when needed", async () => {
    const calls = setup({ lookup: true });
    await runZepto("lookup", "update_cart");
    expect(calls.map(c => c.name)).toEqual(["get_device_id", "update_cart"]);
    expect(calls[1].args.deviceId).toBe("lookup-id");
  });

  it("uses a stable per-user client ID for a client-generated UUID field", async () => {
    const calls = setup({ clientId: true });
    for (const uid of ["a", "a", "b"]) await runZepto(uid, "update_cart");
    expect(calls[0].args.deviceId).toMatch(/^[a-f0-9-]{36}$/);
    expect(calls[0].args.deviceId).toBe(calls[1].args.deviceId);
    expect(calls[0].args.deviceId).not.toBe(calls[2].args.deviceId);
  });

  it("never sends a self-made device header", async () => {
    const calls = setup({ lookup: true });
    await runZepto("plain", "search_products");
    expect(calls[0].headers.get("x-device-id")).toBeNull();
  });

  it("never guesses a required verified ID or borrows one from another account", async () => {
    const calls = setup();
    await expect(runZepto("different", "update_cart", { deviceId: "made-up" })).rejects.toThrow(/verify this device/);
    expect(calls).toHaveLength(0);
  });

  it("refreshes a rejected sign-in without replaying the cart change", async () => {
    const calls = setup({ reject: true, lookup: true });
    await expect(runZepto("rejected", "update_cart")).rejects.toThrow(/sign-in refreshed/);
    expect(access).toHaveBeenCalledWith("rejected", "zepto", "mock-token");
    expect(calls.filter(c => c.name === "update_cart")).toHaveLength(1);
  });
});
