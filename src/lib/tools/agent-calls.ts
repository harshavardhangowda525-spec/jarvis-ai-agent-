import "server-only";
import { z } from "zod";
import type { ToolDefinition } from "./types";
import { ToolError } from "./types";
import { getDb } from "@/lib/db";
import { CallError, ownerPhone, placeCall, recentCalls } from "@/lib/calls/sarvam-agent";

/** Real phone calls through Sarvam's voice agent (JARVIS's own number). */
const wrap = async <T,>(f: () => Promise<T>) => { try { return await f(); } catch (e) { if (e instanceof CallError) throw new ToolError(e.message); throw e; } };
const ownerName = async (userId: string) => {
  const p = await getDb().profile.findUnique({ where: { userId }, select: { displayName: true } }).catch(() => null);
  return p?.displayName?.split(/\s+/)[0] || "my boss";
};

const meSchema = z.object({ about: z.string().max(300).optional().describe("What the call is about, if they said (e.g. 'today's status'). Empty = a test call.") });
export const callMeTool: ToolDefinition<z.infer<typeof meSchema>> = {
  name: "call_me",
  description: "Phone the USER now from JARVIS's own number (Sarvam voice agent): 'call me', 'give me a test call', 'ring me and tell me today's status'. Never for anyone else.",
  schema: meSchema,
  inputSchema: { type: "object", properties: { about: { type: "string" } } },
  agentScope: "jarvis",
  activityLabel: "Calling you",
  async execute(i, ctx) {
    return wrap(async () => {
      const me = ownerPhone();
      if (!me) throw new ToolError("I don't have your number — add JARVIS_OWNER_PHONE=+91… to .env.local.");
      const c = await placeCall(ctx.userId, { kind: "me", to: me, purpose: i.about ?? "", ownerName: await ownerName(ctx.userId) });
      return { data: { calling: c.toNumber, note: "Your phone should ring within a few seconds." }, summary: "Calling you now." };
    });
  },
};

const bizSchema = z.object({
  phone: z.string().min(6).max(30).describe("The business's phone number, exactly as found (from web search / Maps)."),
  name: z.string().min(1).max(120).describe("The business's name, e.g. 'Third Wave Coffee, Indiranagar'."),
  purpose: z.string().min(5).max(500).describe("Exactly what to say/ask, written for the business, e.g. 'I'd like to order one large cappuccino for pickup in 20 minutes under the name Harsha. Could you confirm the price and when it'll be ready?'"),
  restaurant: z.enum(["enquiry", "availability", "reservation"]).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  party_size: z.number().int().positive().max(200).optional(),
  order_item: z.string().max(120).optional().describe("When ORDERING: just the item, e.g. 'cappuccino' or 'masala dosa'. JARVIS then follows its ordering script: asks if it's available, places the order, asks the price, and asks them to WhatsApp the payment QR/UPI to the user."),
  quantity: z.string().max(40).optional().describe("When ordering: how many / what size, e.g. 'one', 'two large'."),
  language: z.enum(["English", "Hindi", "Kannada", "Tamil", "Telugu", "Malayalam", "Marathi", "Bengali", "Gujarati", "Punjabi", "Odia"]).optional().describe("Language to start in; default English."),
  confirmed: z.boolean().describe("true only if the user has clearly confirmed THIS business and THIS request in the conversation."),
});
export const callBusinessTool: ToolDefinition<z.infer<typeof bizSchema>> = {
  name: "call_business",
  description:
    "Phone a business FOR the user from JARVIS's own number (Sarvam voice agent) — order food or coffee, book a table, ask opening hours or prices. " +
    "First find the business and its phone number (web search), then tell the user the name, number and exactly what you'll say, and only call once they say yes (confirmed=true). " +
    "For restaurant calls set restaurant to enquiry, availability or reservation. Confirm local date (YYYY-MM-DD), time (HH:mm), party_size and venue before reserving. No charges or binding terms. Never claim a booking without explicit evidence from call_results. " +
    "For ORDERS pass order_item (+ quantity): the agent opens 'Hello, am I speaking with …? I'm JARVIS, <user>'s AI personal assistant. I'd like to order … — is that available?', places the order, asks the price and asks them to WhatsApp the payment QR/UPI to the user, who pays. " +
    "The agent always says it's an AI assistant calling for the user. It never gives card details or pays on the call.",
  schema: bizSchema,
  inputSchema: { type: "object", properties: { phone: { type: "string" }, name: { type: "string" }, purpose: { type: "string" }, restaurant: { type: "string", enum: ["enquiry", "availability", "reservation"] }, date: { type: "string" }, time: { type: "string" }, party_size: { type: "integer" }, order_item: { type: "string" }, quantity: { type: "string" }, language: { type: "string" }, confirmed: { type: "boolean" } }, required: ["phone", "name", "purpose", "confirmed"] },
  agentScope: "jarvis",
  activityLabel: "Calling a business",
  async execute(i, ctx) {
    if (!i.confirmed) throw new ToolError("Ask the user to confirm the business and what to say before calling.");
    if (i.restaurant && i.order_item) throw new ToolError("Keep food orders separate from table enquiries.");
    if (i.restaurant && i.restaurant !== "enquiry" && (!i.date || !i.time || !i.party_size))
      throw new ToolError("Confirm the restaurant's local date, time and number of guests.");
    if (i.restaurant && i.date && new Date(i.date + "T00:00:00Z").toJSON()?.slice(0, 10) !== i.date)
      throw new ToolError("Check the reservation date.");
    const purpose = i.restaurant ? [
      i.restaurant === "reservation" ? "Please reserve a table only if free and non-binding" :
        i.restaurant === "availability" ? "Please check table availability only, without booking" : "I have an enquiry only, no booking",
      i.party_size && "for " + i.party_size + " guests", i.date, i.time, ". " + i.purpose,
    ].filter(Boolean).join(" ") : i.purpose;
    return wrap(async () => {
      const c = await placeCall(ctx.userId, { kind: "business", restaurant: !!i.restaurant, to: i.phone, toName: i.name, purpose, ownerName: await ownerName(ctx.userId), language: i.language, order: i.order_item ? { item: i.order_item, quantity: i.quantity } : null });
      return { data: { calling: i.name, number: c.toNumber, note: "The result (and what they said) comes in when the call ends — ask me 'how did the call go?'." }, summary: `Calling ${i.name}.` };
    });
  },
};

export const callResultsTool: ToolDefinition<{ count?: number }> = {
  name: "call_results",
  description: "How JARVIS's recent phone calls went: 'how did the call go?', 'did the café confirm my order?', 'what did they say?'. When a call has a report, give the boss that report (outcome + what was agreed); never claim more than it says. 'ringing' = still on the line.",
  schema: z.object({ count: z.number().int().min(1).max(10).optional() }),
  inputSchema: { type: "object", properties: { count: { type: "integer", description: "How many recent calls (default 5)." } } },
  agentScope: "jarvis",
  activityLabel: "Checking calls",
  async execute(i, ctx) {
    const calls = await recentCalls(ctx.userId, i.count ?? 5);
    return {
      data: calls.map((c) => ({
        to: c.kind !== "business" ? "you" : c.toName || c.toNumber, purpose: c.purpose, status: c.status, seconds: c.durationSec, failure: c.failure,
        at: c.createdAt.toISOString(), report: (c.variables as { report?: string } | null)?.report ?? null, details: c.variables, transcript: Array.isArray(c.transcript) ? (c.transcript as { role: string; en_text: string }[]).slice(-12) : null,
      })),
      summary: calls.length ? `Last call: ${calls[0].status.replace("_", " ")}.` : "No calls yet.",
    };
  },
};
