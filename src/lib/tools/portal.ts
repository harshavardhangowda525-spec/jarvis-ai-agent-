import "server-only";
import { z } from "zod";
import type { ToolDefinition } from "./types";
import { ToolError } from "./types";

/**
 * The Client Portal (Infinity Web & Apps): JARVIS reads it as the user's
 * portal admin, and posts a message to a client only when the user asks.
 */
async function guard<T>(fn: () => Promise<T>): Promise<T> {
  const { PortalError } = await import("@/lib/portal/service");
  try { return await fn(); } catch (e) {
    if (e instanceof PortalError) throw new ToolError(e.message);
    const m = (e as Error)?.message ?? "";
    if (/ENOTFOUND|ECONNREFUSED|timeout|password authentication|getaddrinfo/i.test(m)) throw new ToolError("I couldn't reach the Client Portal's database right now (check the internet / CLIENT_PORTAL_DATABASE_URL).");
    throw e;
  }
}

const overviewSchema = z.object({ focus: z.enum(["all", "money", "messages", "projects"]).optional().describe("What the user asked about, if specific.") });
export const portalOverviewTool: ToolDefinition<z.infer<typeof overviewSchema>> = {
  name: "portal_overview",
  description: "The Client Portal at a glance: every client project with progress %, next milestone and due date, overdue items, unread client messages, open client requests, approvals waiting, payments to confirm, and money still owed (by invoice). Use for 'how are my projects?', 'who owes me money?', 'any client messages?'.",
  schema: overviewSchema,
  inputSchema: { type: "object", properties: { focus: { type: "string", enum: ["all", "money", "messages", "projects"] } } },
  agentScope: "jarvis",
  activityLabel: "Checking the Client Portal",
  async execute() {
    const { portalOverview, inr } = await import("@/lib/portal/service");
    const o = await guard(() => portalOverview());
    return {
      data: { ...o, outstandingText: inr(o.outstanding), projects: o.projects.map((p) => ({ ...p, balanceText: p.balance ? inr(p.balance) : null })) },
      summary: `${o.projects.length} projects · ${o.unreadMessages} unread messages · ${inr(o.outstanding)} outstanding.`,
    };
  },
};

const projectSchema = z.object({ project: z.string().min(1).max(100).describe("Project or client name, e.g. 'FitZone', 'Bloom Coaching website'.") });
export const portalProjectTool: ToolDefinition<z.infer<typeof projectSchema>> = {
  name: "portal_project",
  description: "One client's project from the Client Portal in detail: milestones and their status/dates, the latest messages with the client, invoices with what's paid and still due, and open requests. Use before answering about or replying to a specific client.",
  schema: projectSchema,
  inputSchema: { type: "object", properties: { project: { type: "string" } }, required: ["project"] },
  agentScope: "jarvis",
  activityLabel: "Opening a portal project",
  async execute(i) {
    const { portalProject } = await import("@/lib/portal/service");
    const r = await guard(() => portalProject(i.project));
    return { data: r, summary: `${r.project.name} (${r.project.client}) — ${r.project.progress}% done.` };
  },
};

const replySchema = z.object({
  project: z.string().min(1).max(100).describe("Project or client name."),
  message: z.string().min(1).max(4000).describe("The exact message to post to the client, written as Harsha's team (friendly, professional)."),
});
export const portalReplyTool: ToolDefinition<z.infer<typeof replySchema>> = {
  name: "portal_reply",
  description: "Post a message to a client in their Client Portal project (Messages) — the client is notified. ONLY after the user has seen the exact text and said yes (show it first: '🟡 OK to send? → …'). Never on your own, never with prices, dates or promises the user didn't give.",
  schema: replySchema,
  inputSchema: { type: "object", properties: { project: { type: "string" }, message: { type: "string" } }, required: ["project", "message"] },
  agentScope: "jarvis",
  activityLabel: "Replying in the Client Portal",
  async execute(i) {
    const { portalReply } = await import("@/lib/portal/service");
    const r = await guard(() => portalReply(i.project, i.message));
    return { data: r, summary: `Posted to ${r.client} (${r.project}); ${r.notified} client user${r.notified === 1 ? "" : "s"} notified.` };
  },
};

const itemSchema = z.object({ service: z.string().max(200), quantity: z.number().positive().max(1000).optional(), price: z.number().positive().max(10_000_000).optional().describe("Only if the USER said this price.") });
const proposalSchema = z.object({
  client: z.string().min(1).max(200).describe("The client's business or owner name as in the portal."),
  title: z.string().min(1).max(200).describe("e.g. 'Website with online ordering'."),
  project_type: z.enum(["website", "android_app", "ios_app", "cross_platform_app", "website_app", "custom_software"]).optional(),
  brief: z.string().min(5).max(4000).describe("Everything the user said about what the client needs."),
  items: z.array(itemSchema).max(30).optional().describe("Services to include — names from the price list (portal_price_list), with a price only if the user gave one."),
  total: z.number().positive().max(10_000_000).optional().describe("A total price the USER stated (used as one package line if no items)."),
  approved: z.boolean().optional().describe("true ONLY after you showed the user this proposal's preview (client, items, total) and they said yes. Omit/false → returns the preview, writes nothing."),
});
export const portalProposalDraftTool: ToolDefinition<z.infer<typeof proposalSchema>> = {
  name: "portal_proposal_draft",
  description:
    "Write a full proposal for a client INTO the Client Portal: 'make a proposal for Muscle House for a website with online ordering', 'prepare a proposal for Ravi's café at 25k'. " +
    "Two steps, ALWAYS: 1) call without approved → it returns a preview (client, line items, total, payment schedule) and writes nothing; read it to the user and ask for a yes. 2) only after they say yes, call again with the same details and approved=true → it's written into the portal as a draft (not sent; the client can't see drafts). " +
    "Prices come only from the user's portal price list or a price the user said — never invent one; if neither, ask. Read back any notes it returns.",
  schema: proposalSchema,
  inputSchema: { type: "object", properties: { client: { type: "string" }, title: { type: "string" }, project_type: { type: "string", enum: ["website", "android_app", "ios_app", "cross_platform_app", "website_app", "custom_software"] }, brief: { type: "string" }, items: { type: "array", items: { type: "object", properties: { service: { type: "string" }, quantity: { type: "number" }, price: { type: "number" } }, required: ["service"] } }, total: { type: "number" } }, required: ["client", "title", "brief"] },
  agentScope: "jarvis",
  activityLabel: "Drafting a proposal in the portal",
  async execute(i, ctx) {
    const { draftPortalProposal, previewPortalProposal } = await import("@/lib/portal/proposals");
    const { inr } = await import("@/lib/portal/service");
    const ask = { client: i.client, title: i.title, projectType: i.project_type, brief: i.brief, items: i.items?.map((x) => ({ service: x.service, quantity: x.quantity, price: x.price })), total: i.total };
    if (!i.approved) {
      const p = await guard(() => previewPortalProposal(ask));
      return {
        data: { needs_approval: true, client: p.client, title: p.title, items: p.items.map((x) => `${x.name}${x.quantity > 1 ? ` × ${x.quantity}` : ""} — ${inr(x.amount)}${x.source === "price_list" ? " (price list)" : ""}`), total: inr(p.total), payments: p.milestones.map((m) => `${m.label} ${m.value}% — ${inr(m.amount)}`), notes: p.notes, next: "Nothing written yet. Read this to the user and ask: shall I put this proposal in the portal? Only on a yes, call again with approved=true." },
        summary: `Proposal for ${p.client}: ${inr(p.total)} — waiting for your yes.`,
      };
    }
    const r = await guard(() => draftPortalProposal(ctx.userId, ask));
    return {
      data: { number: r.number, client: r.client, total: inr(r.total), items: r.items.map((x) => `${x.name} — ${inr(x.amount)}${x.source === "price_list" ? " (price list)" : ""}`), valid_until: r.validUntil, notes: r.notes, status: r.status },
      summary: `Draft proposal ${r.number} for ${r.client}: ${inr(r.total)} — not sent yet.`,
    };
  },
};

export const portalPriceListTool: ToolDefinition<{ category?: string }> = {
  name: "portal_price_list",
  description: "The user's own service price list from the Client Portal (name, category, price range). Use before a proposal to pick services, or for 'what do we charge for X?'.",
  schema: z.object({ category: z.string().max(40).optional() }),
  inputSchema: { type: "object", properties: { category: { type: "string", description: "Optional: website, app, ai… (omit for everything)." } } },
  agentScope: "jarvis",
  activityLabel: "Reading your price list",
  async execute(i) {
    const { portalPriceList } = await import("@/lib/portal/proposals");
    const all = await guard(() => portalPriceList());
    const list = i.category ? all.filter((s) => s.category.toLowerCase().includes(i.category!.toLowerCase())) : all;
    return { data: list.map((s) => ({ category: s.category, name: s.name, price: s.default_price ?? (s.min_price != null ? `₹${s.min_price}${s.max_price ? `–₹${s.max_price}` : "+"}` : "on request"), unit: s.unit })), summary: `${list.length} services on your price list.` };
  },
};

const previewSchema = z.object({
  project: z.string().min(1).max(200).describe("The portal project or client name."),
  url: z.string().url().describe("The public https demo link (e.g. ASTON's preview)."),
  title: z.string().max(200).optional(),
  notes: z.string().max(2000).optional().describe("What changed / what to look at."),
  confirmed: z.boolean().describe("true only after the user said yes to publishing THIS link to THIS client."),
});
export const portalPreviewTool: ToolDefinition<z.infer<typeof previewSchema>> = {
  name: "portal_preview_publish",
  description:
    "Show a client a demo in their portal: publishes a demo link (ASTON's preview or any public https site) on their project, they get a 'new preview' notification and can review it / request changes. " +
    "Client-facing: first tell the user the client, project and link, and call with confirmed=true only after they say yes.",
  schema: previewSchema,
  inputSchema: { type: "object", properties: { project: { type: "string" }, url: { type: "string" }, title: { type: "string" }, notes: { type: "string" }, confirmed: { type: "boolean" } }, required: ["project", "url", "confirmed"] },
  agentScope: "jarvis",
  activityLabel: "Publishing a demo to the portal",
  async execute(i) {
    if (!i.confirmed) throw new ToolError("Tell the user which client and link, and publish only after they say yes.");
    const { publishPortalPreview } = await import("@/lib/portal/proposals");
    const r = await guard(() => publishPortalPreview(i.project, i.url, i.title, i.notes));
    return { data: r, summary: `Demo v${r.version} is on ${r.client}'s portal${r.notified ? " — they've been notified" : ""}.` };
  },
};

const msSchema = z.object({
  project: z.string().min(1).max(200).describe("The client or project name as in the portal."),
  milestones: z.array(z.object({
    title: z.string().min(1).max(200),
    description: z.string().max(2000).optional(),
    due_date: z.string().max(10).optional().describe("YYYY-MM-DD, only if the user said a date."),
    weight: z.number().min(0).max(1000).optional().describe("Relative size for the progress bar (default 1)."),
  })).min(1).max(20),
});
export const portalMilestonesTool: ToolDefinition<z.infer<typeof msSchema>> = {
  name: "portal_milestones_add",
  description: "Add milestones to a client's project in the Client Portal when the user asks: 'add milestones for Regain — design, development, launch'. They're added after the project's existing ones as not started; the client sees them on their project page. Read back what was added.",
  schema: msSchema,
  inputSchema: { type: "object", properties: { project: { type: "string" }, milestones: { type: "array", items: { type: "object", properties: { title: { type: "string" }, description: { type: "string" }, due_date: { type: "string" }, weight: { type: "number" } }, required: ["title"] } } }, required: ["project", "milestones"] },
  agentScope: "jarvis",
  activityLabel: "Adding milestones in the portal",
  async execute(i) {
    const { addPortalMilestones } = await import("@/lib/portal/billing");
    const r = await guard(() => addPortalMilestones(i.project, i.milestones));
    return { data: r, summary: `Added ${r.added.length} milestone${r.added.length === 1 ? "" : "s"} to ${r.project} (${r.client}).` };
  },
};

const billSchema = z.object({
  project: z.string().min(1).max(200).describe("The client or project name as in the portal."),
  amount: z.number().positive().max(10_000_000).optional().describe("Only an amount the USER said."),
  milestone: z.string().max(200).optional().describe("A payment milestone from the client's proposal schedule, e.g. 'initial advance' — the amount comes from the proposal."),
  title: z.string().max(200).optional(),
  description: z.string().max(2000).optional(),
  due_days: z.number().min(0).max(90).optional().describe("Days until due (default 7)."),
  confirmed: z.boolean().optional().describe("true ONLY after the user heard this exact bill (client, title, amount, due date) and said yes."),
});
export const portalBillTool: ToolDefinition<z.infer<typeof billSchema>> = {
  name: "portal_bill",
  description: "Issue a bill (invoice) to a client in the Client Portal: 'bill Regain the initial advance', 'raise an invoice of 4,999 for Muscle House'. Two steps: without confirmed → returns the bill (client, title, amount, due date) and writes nothing; read it to the user and ask. Only after their yes, call again with the same details and confirmed=true → issued with the portal's own number and the client notified. Amount only from the user or the proposal's payment schedule — never invent one. No GST is added.",
  schema: billSchema,
  inputSchema: { type: "object", properties: { project: { type: "string" }, amount: { type: "number" }, milestone: { type: "string" }, title: { type: "string" }, description: { type: "string" }, due_days: { type: "number" }, confirmed: { type: "boolean" } }, required: ["project"] },
  agentScope: "jarvis",
  activityLabel: "Preparing a bill in the portal",
  async execute(i) {
    const { planPortalBill, issuePortalBill } = await import("@/lib/portal/billing");
    const plan = await guard(() => planPortalBill(i));
    const show = { client: plan.client, project: plan.project, title: plan.title, amount: `₹${plan.amount.toLocaleString("en-IN")}`, due: plan.due, from: plan.label ? `proposal schedule: ${plan.label}` : "amount you said" };
    if (!i.confirmed) return { data: { needs_approval: true, ...show, next: "Nothing issued yet. Read this to the user and ask: shall I issue it? Only on a yes, call again with confirmed=true." }, summary: `Bill for ${plan.client}: ${show.amount} — waiting for your yes.` };
    const r = await guard(() => issuePortalBill(plan));
    return { data: { issued: true, number: r.number, ...show, client_notified: r.notified > 0 }, summary: `Issued ${r.number} to ${plan.client}: ${show.amount}, due ${plan.due}.` };
  },
};
