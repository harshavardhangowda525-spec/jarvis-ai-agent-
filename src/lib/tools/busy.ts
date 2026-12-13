import "server-only";
import { z } from "zod";
import type { ToolDefinition } from "./types";

/** Busy mode: everyone who messages (WhatsApp, Client Portal) gets an instant "he's busy, back in 10 minutes". */
const schema = z.object({
  action: z.enum(["on", "off", "status", "message"]),
  text: z.string().max(400).optional().describe("message: the exact busy note to send (empty = back to the default)."),
});
export const busyModeTool: ToolDefinition<z.infer<typeof schema>> = {
  name: "busy_mode",
  agentScope: "jarvis",
  activityLabel: "Busy mode",
  description: "'Jarvis, I'm busy' (on) / 'I'm back' (off) / 'am I on busy mode?' (status) / 'set my busy message to …' (message). While busy — or away from the laptop 5+ minutes — everyone who messages on WhatsApp or the Client Portal (clients and family) gets an instant note that the user is busy and will reply in about 10 minutes (alerts/OTPs/banks are ignored; one note per chat every 2 hours).",
  schema,
  inputSchema: { type: "object", properties: { action: { type: "string", enum: ["on", "off", "status", "message"] }, text: { type: "string" } }, required: ["action"] },
  async execute(i, ctx) {
    const { setBusy } = await import("@/lib/replies/service");
    const r = await setBusy(ctx.userId, i.action === "on" ? { on: true } : i.action === "off" ? { on: false } : i.action === "message" ? { text: i.text ?? "" } : {});
    const summary = i.action === "on" ? `Busy mode on — everyone gets: "${r.text}"` : i.action === "off" ? "Busy mode off — welcome back." : i.action === "message" ? `Busy note set: "${r.text}"` : r.busy ? `You're on busy mode${r.manual ? "" : " (away from the laptop)"}.` : "Busy mode is off.";
    return { data: r, summary };
  },
};
