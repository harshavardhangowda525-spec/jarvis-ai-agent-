import "server-only";
import { z } from "zod";
import type { ToolDefinition } from "./types";
import { approvePulse, pulseCycle, pulseOverview, setPulsePaused } from "@/lib/pulse/service";

/**
 * Pulse CRM by chat/voice: the follow-ups the founder assigned to JARVIS in Pulse. JARVIS only ever sends
 * WhatsApp texts or emails for them — never calls. The first send needs the founder's clear yes.
 */
const schema = z.object({
  action: z.enum(["status", "preview", "approve", "check_now", "pause"]),
  confirmed: z.boolean().optional().describe("approve: true only after the user read/heard the exact messages and clearly said yes in their own words."),
});
export const pulseTool: ToolDefinition<z.infer<typeof schema>> = {
  name: "pulse",
  agentScope: "jarvis",
  activityLabel: "Checking Pulse",
  description: "Pulse CRM follow-ups the user assigned to JARVIS (sent as WhatsApp texts or emails only — JARVIS never calls Pulse clients). status (connected? approved? what was sent, replies, handovers); preview (the queue and the EXACT messages waiting for the user's first OK — read them out); approve (the one-time OK: sends the waiting messages and lets JARVIS run Pulse follow-ups by itself — only with confirmed:true after the user said yes to those exact messages); check_now; pause (stop Pulse sends; resuming is done by the user on the dashboard).",
  schema,
  inputSchema: { type: "object", properties: { action: { type: "string", enum: ["status", "preview", "approve", "check_now", "pause"] }, confirmed: { type: "boolean" } }, required: ["action"] },
  async execute(i, ctx) {
    const u = ctx.userId;
    switch (i.action) {
      case "status": case "preview": {
        const o = await pulseOverview(u);
        if (!o.connected) return { data: o, summary: "Pulse isn't connected: the PULSE_API_KEY is missing on the laptop (npm run set-key -- PULSE_API_KEY \"<key>\"). Never ask the user to paste it in chat." };
        if (i.action === "preview") {
          if (!o.drafts.length) return { data: o, summary: o.approved ? "Nothing waiting — Pulse follow-ups go out by themselves now." : "No Pulse follow-ups are due right now, so nothing is waiting for your OK." };
          return { data: { drafts: o.drafts.map((d) => ({ client: d.client, contact: d.contact, channel: d.channel, to: d.to, text: d.text })) }, summary: `${o.drafts.length} message(s) waiting. Read each one out exactly (client, channel, text), then ask for a clear yes before approve.` };
        }
        return { data: { approved: o.approved, paused: o.paused, lastRunAt: o.lastRunAt, lastError: o.lastError, waiting: o.drafts.length, recent: o.recent.slice(0, 10).map((r) => ({ client: r.client, channel: r.channel, status: r.status, outcome: r.outcome, handover: r.handover, reply: r.lastReply })) }, summary: `${o.approved ? "Running on its own" : "Waiting for your first OK"}${o.paused ? " (paused)" : ""} · ${o.drafts.length} waiting` };
      }
      case "approve": {
        if (i.confirmed !== true) return { data: null, summary: "Not approved: read the exact messages to the user (preview) and get a clear yes first." };
        const r = await approvePulse(u, "chat");
        return { data: r, summary: `Approved. Sent ${r.sent}, waiting ${r.waiting}, taken over ${r.dropped}, failed ${r.failed}. From now on Pulse follow-ups go out by themselves.` };
      }
      case "check_now": { const r = await pulseCycle(u); return { data: r, summary: r.ok ? `Pulse checked: ${r.state}` : `Pulse check failed: ${r.error}` }; }
      case "pause": await setPulsePaused(u, true); return { data: { paused: true }, summary: "Pulse follow-ups paused. Resume them on the Intelligence page." };
    }
  },
};
