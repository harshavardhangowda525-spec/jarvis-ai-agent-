import "server-only";
import { z } from "zod";
import type { ToolDefinition } from "./types";

/** Busy mode: everyone who messages (WhatsApp, Client Portal) gets an instant "he's busy, back in 10 minutes". */
const schema = z.object({
  action: z.enum(["on", "off", "status", "message", "auto_on", "auto_off"]),
  text: z.string().max(400).optional().describe("message: the exact busy note to send (empty = back to the default)."),
});
export const busyModeTool: ToolDefinition<z.infer<typeof schema>> = {
  name: "busy_mode",
  agentScope: "jarvis",
  activityLabel: "Busy mode",
  description: "'Jarvis, I'm busy' (on) / 'I'm back' (off) / 'am I on busy mode?' (status) / 'set my busy message to …' (message). While busy — or away from the laptop 5+ minutes — everyone who messages on WhatsApp or the Client Portal (clients and family) gets an instant note that the user is busy and will reply in about 10 minutes (alerts/OTPs/banks are ignored; one note per chat every 2 hours). Replies normally go out automatically with no approval: 'stop auto replies' / 'ask me before replying' → auto_off, 'reply to everyone yourself' → auto_on.",
  schema,
  inputSchema: { type: "object", properties: { action: { type: "string", enum: ["on", "off", "status", "message", "auto_on", "auto_off"] }, text: { type: "string" } }, required: ["action"] },
  async execute(i, ctx) {
    const { setBusy } = await import("@/lib/replies/service");
    const r = await setBusy(ctx.userId, i.action === "on" ? { on: true } : i.action === "off" ? { on: false } : i.action === "message" ? { text: i.text ?? "" } : i.action === "auto_on" ? { auto: true } : i.action === "auto_off" ? { auto: false } : {});
    const summary = i.action === "auto_on" ? "Auto-reply on — I'll answer everyone myself, no approval needed." : i.action === "auto_off" ? "Auto-reply off — I'll ask you before sending replies." : i.action === "on" ? `Busy mode on — everyone gets: "${r.text}"` : i.action === "off" ? "Busy mode off — welcome back." : i.action === "message" ? `Busy note set: "${r.text}"` : r.busy ? `You're on busy mode${r.manual ? "" : " (away from the laptop)"}.` : "Busy mode is off.";
    return { data: r, summary };
  },
};
