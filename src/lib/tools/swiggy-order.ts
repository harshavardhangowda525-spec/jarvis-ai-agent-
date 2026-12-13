import "server-only";
import { z } from "zod";
import { confirm, review } from "../swiggy";
import { ToolError, type ToolDefinition } from "./types";

/**
 * Placing a Swiggy order by voice, with the user's yes on the exact bill:
 * 1) checkout → the live cart's items, address, bill and total (cash on delivery) + a one-time code;
 *    JARVIS reads it out and asks "shall I place it?"
 * 2) place (only after the yes, with that code) → Swiggy places the order. If the cart changed in
 *    between, it refuses. Cash on delivery only — JARVIS never pays online.
 */
const schema = z.object({
  step: z.enum(["checkout", "place"]),
  domain: z.enum(["food", "im"]).describe("food = Swiggy Food; im = Instamart."),
  addressId: z.string().min(1).describe("The delivery address id from swiggy get_addresses (the one the cart was built for)."),
  confirm_token: z.string().optional().describe("From the checkout step — only for step=place."),
  confirmed: z.boolean().optional().describe("true ONLY after the user heard this exact bill and said yes."),
});
export const swiggyOrderTool: ToolDefinition<z.infer<typeof schema>> = {
  name: "swiggy_order",
  agentScope: "jarvis",
  activityLabel: "Placing a Swiggy order",
  description:
    "Place a Swiggy Food / Instamart order (cash on delivery) once the cart is ready. " +
    "step=checkout → returns the bill (items, restaurant, address, total) and a confirm_token; read the items, address and total to the user and ask 'shall I place it?'. " +
    "Only after they say yes: step=place with the same domain, addressId, confirm_token and confirmed=true. Never place without that yes, never invent the total, and only say it's ordered when this returns the order from Swiggy.",
  schema,
  inputSchema: { type: "object", properties: { step: { type: "string", enum: ["checkout", "place"] }, domain: { type: "string", enum: ["food", "im"] }, addressId: { type: "string" }, confirm_token: { type: "string" }, confirmed: { type: "boolean" } }, required: ["step", "domain", "addressId"] },
  async execute(i, ctx) {
    if (i.step === "checkout") {
      try {
        const r = await review(ctx.userId, i.domain, i.addressId);
        return { data: { bill: JSON.parse(r.summary), confirm_token: r.nonce, next: "Read the items, address and total (cash on delivery) to the user and ask for a yes. Valid for 5 minutes." }, summary: "Bill ready — waiting for your yes." };
      } catch (e) {
        const m = (e as Error).message;
        throw new ToolError(/cash option/i.test(m)
          ? `Swiggy isn't offering cash on delivery for this order, so I won't place it (${m.split("offered: ")[1] ? "Swiggy offered: " + m.split("offered: ")[1] : "no payment options came back"}). Pay in the Swiggy app if you want it.`
          : /cash quote/i.test(m)
          ? "Swiggy didn't give a complete cash-on-delivery bill for this cart (cash may not be available here, an item is out of stock, or the address doesn't match). Check the cart, or pay in the Swiggy app."
          : /Busy/.test(m) ? "Another checkout is in progress — wait a moment." : "Swiggy isn't connected or didn't answer — connect it in Settings → Integrations (on the laptop) and try again.");
      }
    }
    if (!i.confirmed || !i.confirm_token) throw new ToolError("Read the bill to the user first and place it only after they say yes (with the confirm_token from checkout).");
    try {
      const result = await confirm(ctx.userId, i.confirm_token);
      return { data: { placed: true, swiggy: result }, summary: "Order placed on Swiggy." };
    } catch (e) {
      const m = (e as Error).message;
      throw new ToolError(/changed/i.test(m) ? "The cart or price changed since I read it to you — let me check out again." : /expired/i.test(m) ? "That bill expired (5 minutes) — let me check out again." : "Swiggy didn't confirm the order. Check your Swiggy orders before trying again — I won't retry on my own.");
    }
  },
};
