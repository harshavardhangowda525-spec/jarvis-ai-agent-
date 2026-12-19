import { z } from "zod";
import { ToolError, type ToolDefinition } from "./types";

/** Zepto (official MCP): search, cart, addresses, order history. Placing an order is zepto_order (cash on delivery, your yes). */
const schema = z.object({ name: z.string().optional(), args: z.record(z.unknown()).optional() });
export const zeptoTool: ToolDefinition<z.infer<typeof schema>> = {
  name: "zepto", agentScope: "jarvis", activityLabel: "Checking Zepto", schema,
  description: "Zepto groceries (official Zepto connection). Call a Zepto tool by name with args. The server handles device IDs. Never ask for one or invent one. If a cart update fails, report it and stop before checkout. The order flow: 1) list_saved_addresses → select_saved_address (their Home unless they say otherwise); 2) get_past_order_items, then search_products (one item) or search_multiple_products (several); 3) update_cart with cartItems [{productVariantId, storeProductId, quantity}] from the search results; 4) create_order with confirmOrder false → Zepto's bill preview (nothing is placed); 5) zepto_order step review → read items, fees and total, ask yes; 6) zepto_order step place only on yes. view_cart shows the cart, list_order_history the orders. Free delivery over ₹99 — say if they're just under. Never use create_wallet_order / create_online_payment_order / create_upi_reserve_pay_order (blocked). Omit name to see all tools.",
  inputSchema: { type: "object", properties: { name: { type: "string" }, args: { type: "object" } } },
  async execute({ name, args }, ctx) {
    const { runZepto, receiptFor } = await import("@/lib/zepto");
    try {
      const result = await runZepto(ctx.userId, name, args ?? {});
      // the full bill (cart / cash-on-delivery preview): show it as the receipt pop-up
      const receipt = name && /^(create_order|get_cart|view_cart|cart|get_bill|bill|checkout)/i.test(name) ? receiptFor(ctx.userId, result) : null;
      return { data: { result, ...(receipt && receipt.items.length ? { receipt } : {}) } };
    }
    catch (e) {
      const m = (e as Error).message;
      if (m === "ORDER_STEP") throw new ToolError("That step spends money — use zepto_order (step review, cash on delivery) and place it only after the user's yes.");
      if (/verify this device/i.test(m)) throw new ToolError(m);
      if (/Reconnect|connected/i.test(m)) throw new ToolError("Zepto isn't connected — on the laptop open Settings → Integrations → Connect Zepto (phone number + OTP), then ask again.");
      throw new ToolError(`Zepto: ${m.slice(0, 200)}`);
    }
  },
};

const orderSchema = z.object({
  step: z.enum(["review", "place"]),
  name: z.string().optional().describe("review: Zepto's order-placing tool name (from the zepto tool list)."),
  args: z.record(z.unknown()).optional().describe("review: its exact arguments, with the payment method set to cash on delivery."),
  bill: z.unknown().optional().describe("review: Zepto's order preview / cart total, to show the user."),
  confirm_token: z.string().optional(), confirmed: z.boolean().optional(),
});
export const zeptoOrderTool: ToolDefinition<z.infer<typeof orderSchema>> = {
  name: "zepto_order", agentScope: "jarvis", activityLabel: "Zepto order", schema: orderSchema,
  description: "Place a Zepto order, CASH ON DELIVERY ONLY, in two steps. 1) step review with name \"create_order\", args {userAddressId} and bill = the preview create_order (confirmOrder false) returned → read the items, address, fees and total and ask yes. 2) only on their yes: step place with confirm_token and confirmed true (it places create_order with confirmOrder true, Zepto Cash off). Say it's ordered only when this returns Zepto's order.",
  inputSchema: { type: "object", properties: { step: { type: "string", enum: ["review", "place"] }, name: { type: "string" }, args: { type: "object" }, bill: {}, confirm_token: { type: "string" }, confirmed: { type: "boolean" } }, required: ["step"] },
  async execute(i, ctx) {
    const { prepareZeptoOrder, placeZepto, receiptFor } = await import("@/lib/zepto");
    if (i.step === "review") {
      const name = i.name || "create_order", args = i.args ?? {};
      try {
        const r = prepareZeptoOrder(ctx.userId, name, args, i.bill ?? null);
        const receipt = receiptFor(ctx.userId, i.bill ?? null);
        return { data: { ...(receipt && receipt.items.length ? { receipt } : {}), confirm_token: r.nonce, review: JSON.parse(r.summary), next: "Read the items, address, fees and total (cash on delivery) and ask for a yes. Valid 5 minutes." }, summary: "Zepto order ready — waiting for your yes." };
      } catch (e) {
        throw new ToolError((e as Error).message === "CASH_ONLY" ? "Only cash on delivery: Zepto's create_order (never the wallet, UPI or online-payment order tools, never Zepto Cash)." : "Use create_order (Zepto's cash-on-delivery order) for the review.");
      }
    }
    if (!i.confirmed || !i.confirm_token) throw new ToolError("Read the order to the user first and place it only after they say yes (with the confirm_token from review).");
    try {
      const placed = await placeZepto(ctx.userId, i.confirm_token);
      // JARVIS watches it and phones you when it's about 2 minutes away
      void import("@/lib/zepto").then((m) => m.watchZeptoOrder(ctx.userId, placed)).catch(() => {});
      return { data: { placed: true, zepto: placed, note: "I'll call you when it's about 2 minutes away." }, summary: "Order placed on Zepto (cash on delivery)." };
    }
    catch (e) {
      const m = (e as Error).message;
      throw new ToolError(/expired/i.test(m) ? "That order review expired (5 minutes) — review it again." : `Zepto didn't confirm the order (${m.slice(0, 150)}). Check your Zepto orders before trying again — I won't retry on my own.`);
    }
  },
};
