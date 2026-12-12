import "server-only";
import { z } from "zod";
import type { ToolDefinition } from "./types";
import { ToolError } from "./types";

/** JARVIS's autopilot on demand: health check, morning brief, weekly report, and "X said yes" → client. */
const none = z.object({});
const popupOf = (c: { head: string; accent: string; title: string; rows?: { k: string; v: string }[]; items?: string[] }) => c;

export const healthCheckTool: ToolDefinition<Record<string, never>> = {
  name: "health_check", agentScope: "jarvis", activityLabel: "Checking every part of JARVIS",
  description: "'Jarvis, health check' / 'is everything working?' — tests the brain, speech-to-text, laptop link, WhatsApp Web, Client Portal, Compass, Instagram, Google and the quotation PDF; green / red with what to fix. Read out what's red and how to fix it.",
  schema: none, inputSchema: { type: "object", properties: {} },
  async execute(_i, ctx) {
    const { healthChecks } = await import("@/lib/ops/service");
    const { healthCard } = await import("@/lib/ops/rules");
    const c = healthCard(await healthChecks(ctx.userId));
    return { data: { checks: c.rows, summary: c.say, popup: popupOf(c) }, summary: c.say };
  },
};
export const morningBriefTool: ToolDefinition<Record<string, never>> = {
  name: "morning_brief", agentScope: "jarvis", activityLabel: "Preparing your brief",
  description: "'brief me' / 'what's my day' / 'morning brief' — today's meetings, Compass follow-ups due, client payments due and messages answered overnight.",
  schema: none, inputSchema: { type: "object", properties: {} },
  async execute(_i, ctx) {
    const { morningBrief } = await import("@/lib/ops/service");
    const c = await morningBrief(ctx.userId);
    return { data: { ...c }, summary: c.say };
  },
};
export const weeklyReportTool: ToolDefinition<Record<string, never>> = {
  name: "weekly_report", agentScope: "jarvis", activityLabel: "Preparing the weekly report",
  description: "'weekly report' / 'how did last week go' — new leads, quotations, deals won, money collected and owed (last 7 days).",
  schema: none, inputSchema: { type: "object", properties: {} },
  async execute(_i, ctx) {
    const { weeklyReport } = await import("@/lib/ops/service");
    const c = await weeklyReport(ctx.userId);
    return { data: { ...c }, summary: c.say };
  },
};

const convertSchema = z.object({ lead: z.string().min(1).max(200).describe("The business that said yes.") });
export const clientConvertTool: ToolDefinition<z.infer<typeof convertSchema>> = {
  name: "client_convert", agentScope: "jarvis", activityLabel: "Turning the lead into a client",
  description: "'<business> said yes' / 'convert X to a client' — in one go: Compass → Converted, JARVIS's CRM → won, the latest quotation drafted as a Client Portal proposal, and the 50% advance invoice prepared. The invoice is only ISSUED after the user's yes (then call portal_bill with the returned details and confirmed=true). Report each step.",
  schema: convertSchema, inputSchema: { type: "object", properties: { lead: { type: "string" } }, required: ["lead"] },
  async execute(i, ctx) {
    const steps: string[] = [];
    // 1. Compass
    try {
      const { compassApi, compassCall, pickLead } = await import("./infinity-compass");
      if (compassApi()) {
        const all = await compassCall<{ id: string; name: string; stage: number }[]>("GET", "leads");
        const hit = pickLead(i.lead, all);
        if (hit && !Array.isArray(hit)) { await compassCall("POST", `leads/${hit.id}`, { stage: 10 }); steps.push(`✓ Compass: ${hit.name} → Converted`); }
        else steps.push(Array.isArray(hit) ? `• Compass: which one — ${hit.map((h) => h.name).join(", ")}?` : "• Compass: not in Compass");
      }
    } catch (e) { steps.push(`• Compass: ${(e as Error).message}`); }
    // 2. JARVIS's CRM + latest quotation
    const { getDb } = await import("@/lib/db");
    const { resolveLead } = await import("@/lib/robin/crm");
    let quote: { number: string; total: number; currency: string; discount: number; validUntil: Date | null; items: { service: string; description: string | null; quantity: number; unitPrice: number }[] } | null = null;
    let business = i.lead;
    try {
      const l = await resolveLead(ctx.userId, i.lead);
      business = l.businessName;
      await getDb().robinLead.update({ where: { id: l.id }, data: { stage: "won", stageChangedAt: new Date() } }).then(() => steps.push(`✓ JARVIS CRM: ${l.businessName} → won`)).catch(() => {});
      quote = await getDb().robinQuotation.findFirst({ where: { userId: ctx.userId, leadId: l.id }, orderBy: { createdAt: "desc" }, include: { items: { orderBy: { position: "asc" } } } });
    } catch (e) { steps.push(`• JARVIS CRM: ${(e as Error).message}`); }
    // 3. portal proposal from the quotation
    if (quote) {
      const { toPortal } = await import("./quotes");
      const p = await toPortal(ctx.userId, business, quote);
      steps.push(p.drafted ? `✓ Portal proposal ${p.number} drafted from ${quote.number}` : `• Portal: ${p.note}`);
    } else steps.push("• No quotation yet — prepare one first for the proposal and invoice");
    // 4. advance invoice (prepared, issued on yes)
    let invoice: Record<string, unknown> | null = null;
    if (quote) {
      try {
        const { planPortalBill } = await import("@/lib/portal/billing");
        const amount = Math.round(quote.total * 50) / 100;
        const plan = await planPortalBill({ project: business, amount, title: `Advance (50%) — ${quote.number}` });
        invoice = { project: business, amount, title: plan.title, due: plan.due };
        steps.push(`… Advance invoice ₹${amount.toLocaleString("en-IN")} ready — waiting for your yes`);
      } catch (e) { steps.push(`• Advance invoice: ${(e as Error).message}`); }
    }
    if (!steps.some((s) => s.startsWith("✓"))) throw new ToolError(`Couldn't convert ${i.lead}: ${steps.join(" ")}`);
    return { data: { steps, advance_invoice: invoice, next: invoice ? "Ask the user: issue the advance invoice? On yes → portal_bill with project, amount, title and confirmed=true." : null }, summary: steps.join(" · ") };
  },
};
