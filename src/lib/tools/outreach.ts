import "server-only";
import { z } from "zod";
import type { ToolDefinition } from "./types";
import { ToolError } from "./types";
import { approveOutreach, draftOutreach, listOutreach, OutreachError } from "@/lib/outreach/service";
import { askInstagramOpen, instagramStatus } from "@/lib/outreach/instagram";

/** Outreach to CRM leads from the user's own WhatsApp / Instagram (no APIs): draft → the user approves → sent slowly. */
const draftSchema = z.object({
  channel: z.enum(["whatsapp", "instagram"]).describe("whatsapp = from their own number; instagram = DMs from their own account."),
  count: z.number().int().min(1).max(40).optional().describe("How many leads (default 10)."),
  pitch: z.string().max(400).optional().describe("What to offer, if the user said (e.g. 'websites for cafés with online ordering')."),
});
export const outreachDraftTool: ToolDefinition<z.infer<typeof draftSchema>> = {
  name: "outreach_draft",
  description:
    "Write personal first messages to NEW leads from the CRM, from the user's own WhatsApp or Instagram (no APIs): 'WhatsApp outreach to 10 new leads', 'DM the cafés on Instagram'. " +
    "Nothing is sent: it makes drafts the user reviews (read them a few, or point to Outreach in the dashboard). Every message is personal, has no invented facts or prices, and ends with an opt-out line.",
  schema: draftSchema,
  inputSchema: { type: "object", properties: { channel: { type: "string", enum: ["whatsapp", "instagram"] }, count: { type: "number" }, pitch: { type: "string" } }, required: ["channel"] },
  agentScope: "jarvis",
  activityLabel: "Drafting outreach",
  async execute(i, ctx) {
    try {
      const r = await draftOutreach(ctx.userId, i);
      return { data: { ...r, drafts: r.drafts.slice(0, 5), review: "/dashboard/outreach" }, summary: `${r.drafted} ${i.channel === "whatsapp" ? "WhatsApp" : "Instagram"} drafts ready for your review — nothing sent yet.` };
    } catch (e) { if (e instanceof OutreachError) throw new ToolError(e.message); throw e; }
  },
};

const sendSchema = z.object({
  channel: z.enum(["whatsapp", "instagram"]).optional().describe("Only this channel's drafts (default: all drafts)."),
  confirmed: z.boolean().describe("true only after the user has seen the drafts (or was told what they say) and clearly said to send them."),
});
export const outreachSendTool: ToolDefinition<z.infer<typeof sendSchema>> = {
  name: "outreach_send",
  description:
    "Approve the outreach DRAFTS so they go out from the user's own WhatsApp / Instagram — slowly (one every few minutes, a daily cap) so the accounts aren't flagged: 'send them', 'approve the outreach'. " +
    "Only with the user's clear yes (confirmed=true). Leads who reply STOP are never messaged again.",
  schema: sendSchema,
  inputSchema: { type: "object", properties: { channel: { type: "string", enum: ["whatsapp", "instagram"] }, confirmed: { type: "boolean" } }, required: ["confirmed"] },
  agentScope: "jarvis",
  activityLabel: "Approving outreach",
  async execute(i, ctx) {
    if (!i.confirmed) throw new ToolError("Show the user the drafts (or what they say) and send only after they clearly say yes.");
    const r = await approveOutreach(ctx.userId, { all: true, channel: i.channel });
    if (!r.approved) throw new ToolError("There are no drafts waiting — draft some first (outreach_draft).");
    return { data: r, summary: `${r.approved} message${r.approved === 1 ? "" : "s"} approved — they go out one every few minutes from your laptop.` };
  },
};

export const outreachStatusTool: ToolDefinition<Record<string, never>> = {
  name: "outreach_status",
  description: "How the WhatsApp / Instagram outreach is going: drafts waiting, sent today (and the daily caps), failures and why, whether Instagram is signed in. 'how's the outreach going?'",
  schema: z.object({}),
  inputSchema: { type: "object", properties: { reason: { type: "string", description: "Optional: why (e.g. what the user asked)." } } },
  agentScope: "jarvis",
  activityLabel: "Checking outreach",
  async execute(_i, ctx) {
    const [l, ig] = await Promise.all([listOutreach(ctx.userId), instagramStatus(ctx.userId)]);
    const count = (s: string) => l.rows.filter((r) => r.status === s).length;
    const failed = l.rows.filter((r) => r.status === "failed").slice(0, 5).map((r) => ({ name: r.name, channel: r.channel, error: r.error }));
    return { data: { drafts: count("draft"), waiting: count("approved") + count("sending"), sent: count("sent"), sentToday: l.sentToday, caps: l.caps, failed, instagram: ig }, summary: `${count("draft")} drafts, ${count("approved") + count("sending")} going out, ${count("sent")} sent.` };
  },
};

export const instagramConnectTool: ToolDefinition<Record<string, never>> = {
  name: "instagram_connect",
  description: "Sign in to the user's Instagram for DMs: opens Instagram in JARVIS's browser on their laptop so they can log in once (JARVIS keeps them signed in). 'connect my Instagram'. JARVIS never types their password.",
  schema: z.object({}),
  inputSchema: { type: "object", properties: { reason: { type: "string", description: "Optional: why (e.g. what the user asked)." } } },
  agentScope: "jarvis",
  activityLabel: "Opening Instagram",
  async execute(_i, ctx) {
    const r = await askInstagramOpen(ctx.userId);
    const note = r.loggedIn ? "Instagram is already signed in." : r.online ? "Opening Instagram on your laptop — sign in there once." : "Start JARVIS on your laptop; Instagram opens there for you to sign in (within about 20 seconds).";
    return { data: r, summary: note };
  },
};
