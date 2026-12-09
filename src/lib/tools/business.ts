import { z } from "zod";
import type { ToolDefinition } from "./types";
import { ToolError } from "./types";

/** JARVIS's business tools: Razorpay money in, payouts (always your OK), and the welcome-home report. */

const summarySchema = z.object({ latest: z.number().int().min(1).max(20).optional().describe("How many recent payments to list (default 6).") });
export const razorpaySummaryTool: ToolDefinition<z.infer<typeof summarySchema>> = {
  name: "razorpay_summary",
  description:
    "How the money is doing, from Razorpay: received today / yesterday / last 30 days, by UPI / cards / netbanking, unpaid payment links (owed to you), settlements and the latest payments. " +
    "Use for 'how much did I make today', 'any payments?', 'who still owes me', 'show Razorpay'.",
  schema: summarySchema,
  inputSchema: { type: "object", properties: { latest: { type: "integer" } } },
  agentScope: "jarvis",
  activityLabel: "Checking Razorpay",
  async execute(i, ctx) {
    const { paymentsOverview } = await import("@/lib/razorpay/client");
    const o = await paymentsOverview(ctx.timezone);
    if (!o.connected) throw new ToolError(o.error ?? "Razorpay isn't connected.");
    if (o.error) throw new ToolError(o.error);
    const s = o.summary!;
    return {
      data: {
        mode: o.mode, today: s.today, yesterday: s.yesterday, last30Days: s.last30, previous30Days: s.prev30, paymentsLast30: s.count30, byMethod: s.methods,
        owedToYou: o.owed, settledToBank: o.settled,
        unpaidLinks: o.links?.filter((l) => l.status === "created" || l.status === "partially_paid").slice(0, 8),
        latest: o.recent?.slice(0, i.latest ?? 6),
      },
      summary: `₹${Math.round(s.today).toLocaleString("en-IN")} today${o.mode === "test" ? " (test mode)" : ""}.`,
    };
  },
};

const linkSchema = z.object({
  amount: z.number().min(1).max(10_000_000).describe("Amount in rupees."),
  description: z.string().min(2).max(300).describe("What it's for, e.g. 'Advance — 5-page website'."),
  name: z.string().max(120).optional(), email: z.string().email().optional(), contact: z.string().max(20).optional(),
  notify: z.boolean().optional().describe("Let Razorpay send the link to their email / phone."),
});
export const razorpayPaymentLinkTool: ToolDefinition<z.infer<typeof linkSchema>> = {
  name: "razorpay_payment_link",
  description:
    "Create a Razorpay payment link to COLLECT money from a client ('send Sweet Crumbs a payment link for ₹9,250 advance'). Returns the link. " +
    "Confirm the amount and who it's for first. Never use this to pay anyone — that's razorpay_payout_request.",
  schema: linkSchema,
  requiresConfirmation: true,
  inputSchema: { type: "object", properties: { amount: { type: "number" }, description: { type: "string" }, name: { type: "string" }, email: { type: "string" }, contact: { type: "string" }, notify: { type: "boolean" } }, required: ["amount", "description"] },
  agentScope: "jarvis",
  activityLabel: "Creating a payment link",
  async execute(i) {
    const { createPaymentLink, RazorpayError } = await import("@/lib/razorpay/client");
    try {
      const l = await createPaymentLink(i);
      return { data: l, summary: `Payment link for ₹${i.amount.toLocaleString("en-IN")}: ${l.url}` };
    } catch (e) { if (e instanceof RazorpayError) throw new ToolError(e.message); throw e; }
  },
};

const payoutSchema = z.object({
  vendor: z.string().min(2).max(120),
  amount: z.number().min(1).max(10_000_000).describe("Rupees."),
  reason: z.string().min(3).max(400).describe("What it pays for (invoice number etc.)."),
  fundAccountId: z.string().max(40).optional().describe("The vendor's RazorpayX fund account id (fa_…), if known."),
});
export const razorpayPayoutRequestTool: ToolDefinition<z.infer<typeof payoutSchema>> = {
  name: "razorpay_payout_request",
  description:
    "Prepare a payment TO someone (vendor, freelancer). It does NOT pay: it puts an approval card in the Approval Center / Payments page. " +
    "The money only moves when the user presses Approve.",
  schema: payoutSchema,
  inputSchema: { type: "object", properties: { vendor: { type: "string" }, amount: { type: "number" }, reason: { type: "string" }, fundAccountId: { type: "string" } }, required: ["vendor", "amount", "reason"] },
  agentScope: "jarvis",
  activityLabel: "Preparing a payout for your OK",
  async execute(i, ctx) {
    const { requestPayout } = await import("@/lib/autopilot/service");
    const r = await requestPayout(ctx.userId, i);
    return { data: { waitingForApproval: true, ...r, where: "/dashboard/payments" }, summary: `Payout of ₹${i.amount.toLocaleString("en-IN")} to ${i.vendor} is waiting for your OK.` };
  },
};

const reportSchema = z.object({ days: z.number().int().min(0).max(7).optional().describe("0 = today so far, 1 = yesterday (default).") });
export const welcomeHomeTool: ToolDefinition<z.infer<typeof reportSchema>> = {
  name: "welcome_home_report",
  description:
    "What happened in the business yesterday (or today so far): emails and Instagram DMs JARVIS replied to, drafts waiting, Razorpay payments, new leads, quotations, website work. " +
    "Use when the user comes home ('Jarvis wake up, daddy's home', 'what happened yesterday', 'catch me up').",
  schema: reportSchema,
  inputSchema: { type: "object", properties: { days: { type: "integer" } } },
  agentScope: "jarvis",
  activityLabel: "Putting yesterday together",
  async execute(i, ctx) {
    const { dayReport } = await import("@/lib/autopilot/report");
    const r = await dayReport(ctx.userId, i.days ?? 1);
    return { data: r, summary: r.text };
  },
};
