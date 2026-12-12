import "server-only";
import { z } from "zod";
import type { ToolDefinition } from "./types";
import { ToolError } from "./types";
import { getDb } from "@/lib/db";
import { RobinError, createLead, resolveLead } from "@/lib/robin/crm";
import { createQuotation } from "@/lib/robin/quotes";
import { money } from "@/lib/robin/types";
import { queueWhatsApp, WaError } from "@/lib/whatsapp/web";

/**
 * JARVIS's quotations: a modern PDF quotation (made from the user's own services and prices) and,
 * when the user says so, the PDF on WhatsApp from their own number.
 */
const run = async <T>(f: () => Promise<T>) => { try { return await f(); } catch (e) { if (e instanceof RobinError || e instanceof WaError) throw new ToolError(e.message); throw e; } };

async function leadFor(userId: string, name: string, phone?: string) {
  try { return await resolveLead(userId, name); }
  catch (e) {
    // a business that isn't in the CRM yet is added (the quote needs somewhere to live)
    if (e instanceof RobinError && e.code === "not_found" && !/^\d+$/.test(name.trim())) {
      return (await createLead(userId, { businessName: name.trim(), phone: phone ?? null, whatsapp: phone ?? null, source: "jarvis" }, "voice")).lead;
    }
    throw e;
  }
}

/**
 * The same quotation as a DRAFT proposal in the Client Portal (clients never see drafts — the user
 * reviews and sends it there). Same items and prices as the quotation, our terms, and the quotation's
 * discount noted. Never fails the quotation: if the portal can't take it, the reason comes back.
 */
type Q = { number: string; items: { service: string; description: string | null; quantity: number; unitPrice: number }[]; discount: number; total: number; currency: string; validUntil?: Date | string | null };
export async function toPortal(userId: string, business: string, q: Q): Promise<{ drafted: boolean; number?: string; note: string }> {
  try {
    const { portalUrl } = await import("@/lib/portal/service");
    if (!portalUrl()) return { drafted: false, note: "Client Portal isn't connected — no proposal made." };
    const { draftPortalProposal } = await import("@/lib/portal/proposals");
    const { quoteTerms } = await import("@/lib/robin/terms");
    const valid = q.validUntil ? new Date(q.validUntil).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "the date shown";
    const terms = quoteTerms("", valid)
      .map((t) => (t.startsWith("Payment:") ? "Payment: as per the payment schedule in this proposal. Work starts only after the initial advance is received." : t))
      .map((t, n) => `${n + 1}. ${t}`).join("\n");
    const brief = `Quotation ${q.number} for ${business}: ${q.items.map((x) => `${x.service}${x.quantity > 1 ? ` × ${x.quantity}` : ""}${x.description ? ` (${x.description})` : ""}`).join("; ")}.${q.discount ? ` Quotation includes a discount of ${money(q.discount, q.currency)} — total ${money(q.total, q.currency)}.` : ""}`;
    const r = await draftPortalProposal(userId, {
      client: business, title: `${q.items[0]?.service ?? "Services"}${q.items.length > 1 ? ` + ${q.items.length - 1} more` : ""} — ${q.number}`, brief,
      items: q.items.map((x) => ({ service: x.service, quantity: x.quantity, price: x.unitPrice })), terms, textTimeoutMs: 25_000,
    });
    const notes = [...r.notes, ...(q.discount ? [`Apply the ${money(q.discount, q.currency)} discount in the portal so its total matches the quotation.`] : [])];
    return { drafted: true, number: r.number, note: `Draft proposal ${r.number} in the portal (not sent — review and send it there).${notes.length ? ` ${notes.join(" ")}` : ""}` };
  } catch (e) {
    return { drafted: false, note: `Couldn't add it to the portal: ${(e as Error).message}` };
  }
}

const prepSchema = z.object({
  lead: z.string().min(1).max(120).describe("The business (or CRM lead number) the quotation is for."),
  phone: z.string().max(30).optional().describe("Their phone / WhatsApp number, if the user gave one."),
  items: z.array(z.object({ service: z.string().min(1).max(120), price: z.number().min(0).optional().describe("ONLY if the user said a price; otherwise omit and the price from Rubin → Settings → Services is used"), quantity: z.number().min(1).optional(), description: z.string().max(300).optional() })).min(1).max(10),
  discount: z.number().min(0).optional(),
});
export const quotationPrepareTool: ToolDefinition<z.infer<typeof prepSchema>> = {
  name: "quotation_prepare",
  agentScope: "jarvis",
  activityLabel: "Preparing the quotation",
  description: "Make a quotation as a modern, branded PDF for a business: 'prepare a quotation for Bean Story — website and SEO'. Prices come from the user's services in Settings unless the user says a price — never invent one. Adds the business to the CRM if it isn't there. The PDF (with terms & conditions and the signature agreement) prints on screen and downloads to the user's computer automatically, and the same quotation is drafted as a proposal in the Client Portal (a draft — not sent; tell the user its number or why it couldn't be added). No GST is ever added. Put durations and renewal prices the user gave (e.g. '4 years', 'renews at ₹1,200/year') in each item's description. Nothing is sent: offer to WhatsApp it (quotation_whatsapp) and send only after their yes.",
  schema: prepSchema,
  inputSchema: { type: "object", properties: { lead: { type: "string" }, phone: { type: "string" }, items: { type: "array", items: { type: "object", properties: { service: { type: "string" }, price: { type: "number" }, quantity: { type: "number" }, description: { type: "string" } }, required: ["service"] } }, discount: { type: "number" } }, required: ["lead", "items"] },
  async execute(i, ctx) {
    const l = await run(() => leadFor(ctx.userId, i.lead, i.phone));
    // the same quotation asked for again within 15 minutes (a retry) is reused, never duplicated
    const recent = await getDb().robinQuotation.findFirst({ where: { userId: ctx.userId, leadId: l.id, createdAt: { gte: new Date(Date.now() - 15 * 60_000) } }, orderBy: { createdAt: "desc" }, include: { items: { orderBy: { position: "asc" } } } });
    const same = (r: NonNullable<typeof recent>) => r.items.length === i.items.length && i.items.every((x, n) => x.price == null || (Math.abs(r.items[n].unitPrice - x.price) < 0.01 && Math.abs(r.items[n].quantity - (x.quantity ?? 1)) < 0.01)) && Math.abs(r.discount - (i.discount ?? 0)) < 0.01;
    const q = recent && same(recent) ? recent : await run(() => createQuotation(ctx.userId, l.id, { items: i.items.map((x) => ({ service: x.service, unitPrice: x.price ?? null, quantity: x.quantity, description: x.description })), discount: i.discount }, "voice"));
    const portal = q === recent ? { drafted: false, note: "Same quotation as a few minutes ago — reused it (the portal proposal was handled then)." } : await toPortal(ctx.userId, l.businessName, q);
    return {
      data: { id: q.id, lead: l.businessName, number: q.number, total: money(q.total, q.currency), status: "ready — not sent", items: q.items.map((x) => `${x.service} ${money(x.amount, q.currency)}`), pdf: `/api/robin/quotations/${q.id}/pdf?inline=1`, whatsappNumber: l.whatsapp || l.phone || null,
        portal,
        // for the console's "printing" screen (and the automatic download)
        print: { id: q.id, number: q.number, business: l.businessName, client: q.clientName ?? null, date: new Date().toISOString(), validUntil: q.validUntil ? new Date(q.validUntil).toISOString() : null,
          lines: q.items.map((x) => ({ service: x.service, description: x.description ?? null, quantity: x.quantity, amount: money(x.amount, q.currency) })),
          portal: portal.drafted ? portal.number ?? null : null, subtotal: money(q.subtotal, q.currency), discount: q.discount ? money(q.discount, q.currency) : null, tax: q.taxAmount ? money(q.taxAmount, q.currency) : null, total: money(q.total, q.currency) } },
      summary: `Quotation ${q.number} for ${l.businessName}: ${money(q.total, q.currency)}${portal.drafted ? ` · portal proposal ${portal.number} drafted` : ""}`,
    };
  },
};

const sendSchema = z.object({
  lead: z.string().min(1).max(120).describe("The business whose latest quotation to send."),
  to: z.string().max(30).optional().describe("Number to send to, if the user gave one (else the lead's WhatsApp / phone)."),
  message: z.string().max(1000).optional().describe("The short message that goes with the PDF, written as the user."),
  confirmed: z.boolean().describe("true only once the user has seen the recipient, number and message and said yes."),
});
export const quotationWhatsAppTool: ToolDefinition<z.infer<typeof sendSchema>> = {
  name: "quotation_whatsapp",
  agentScope: "jarvis",
  activityLabel: "Sending the quotation on WhatsApp",
  description: "Send a business's latest quotation as a PDF on WhatsApp from the user's own number (WhatsApp Web on their laptop): 'send the quotation to Bean Story on WhatsApp'. Show who, the number and the message first; send only after they say yes (confirmed=true). The CRM marks it sent once it really goes out.",
  schema: sendSchema,
  inputSchema: { type: "object", properties: { lead: { type: "string" }, to: { type: "string" }, message: { type: "string" }, confirmed: { type: "boolean" } }, required: ["lead", "confirmed"] },
  async execute(i, ctx) {
    const l = await run(() => resolveLead(ctx.userId, i.lead));
    const q = await getDb().robinQuotation.findFirst({ where: { userId: ctx.userId, leadId: l.id, status: { in: ["draft", "sent"] } }, orderBy: { createdAt: "desc" } });
    if (!q) throw new ToolError(`${l.businessName} has no quotation yet — prepare one first.`);
    const to = i.to || l.whatsapp || l.phone;
    if (!to) throw new ToolError(`I don't have a WhatsApp number for ${l.businessName}. What's their number?`);
    const text = i.message?.trim() || `Hi${q.clientName ? ` ${q.clientName}` : ""}, here's our quotation ${q.number} for ${l.businessName} (${money(q.total, q.currency)}). Happy to answer any questions.`;
    if (!i.confirmed) throw new ToolError(`Show the user: WhatsApp to ${l.businessName} (${to}) with quotation ${q.number} as a PDF and this message: "${text}". Send only after they say yes.`);
    const name = `${q.number}-${l.businessName.replace(/[^\w]+/g, "-").replace(/^-|-$/g, "")}.pdf`;
    const r = await run(() => queueWhatsApp(ctx.userId, { to, text, name: l.businessName, file: { kind: "quotation", id: q.id, name } }));
    const note = !r.online ? "Your laptop isn't running JARVIS right now — it goes out as soon as it is."
      : !r.loggedIn ? "WhatsApp Web isn't linked yet — scan the QR on your laptop and it goes out right after."
      : "Going out from your WhatsApp in a few seconds, with the PDF attached.";
    return { data: { to: r.job.to, lead: l.businessName, quotation: q.number, total: money(q.total, q.currency), queued: true, note }, summary: note };
  },
};
