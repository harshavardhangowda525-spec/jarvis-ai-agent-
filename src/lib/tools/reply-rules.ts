import "server-only";
import { z } from "zod";
import { getDb } from "@/lib/db";
import type { ToolDefinition } from "./types";
import { ToolError } from "./types";

/** The owner's own rules for client replies (WhatsApp + Client Portal), added to JARVIS's company brief. */
const schema = z.object({
  action: z.enum(["add", "list", "remove"]),
  rule: z.string().max(500).optional().describe("add: the rule in the owner's words, e.g. 'we don't work on Sundays'."),
  number: z.number().int().min(1).max(50).optional().describe("remove: the rule number from list."),
});
export const replyRulesTool: ToolDefinition<z.infer<typeof schema>> = {
  name: "reply_rules",
  agentScope: "jarvis",
  activityLabel: "Updating how I reply to clients",
  description: "Teach JARVIS how to reply to clients and leads (its instant WhatsApp / Client Portal replies): 'for client replies remember we don't work on Sundays', 'tell clients our office hours are 10 to 7', 'what rules do you follow for replies?', 'remove rule 2'.",
  schema,
  inputSchema: { type: "object", properties: { action: { type: "string", enum: ["add", "list", "remove"] }, rule: { type: "string" }, number: { type: "number" } }, required: ["action"] },
  async execute(i, ctx) {
    const db = getDb();
    const where = { userId_provider: { userId: ctx.userId, provider: "reply_rules" } };
    const row = await db.integration.findUnique({ where, select: { metadata: true } });
    let rules = ((row?.metadata as { rules?: string[] } | null)?.rules ?? []).slice(0, 50);
    if (i.action === "add") {
      const r = i.rule?.trim();
      if (!r) throw new ToolError("What should I remember for client replies?");
      rules = [...rules.filter((x) => x.toLowerCase() !== r.toLowerCase()), r].slice(-50);
    } else if (i.action === "remove") {
      if (!i.number || !rules[i.number - 1]) throw new ToolError(`There's no rule ${i.number ?? ""} — ${rules.length} rule${rules.length === 1 ? "" : "s"} saved.`);
      rules = rules.filter((_, n) => n !== i.number! - 1);
    }
    if (i.action !== "list") await db.integration.upsert({ where, create: { userId: ctx.userId, provider: "reply_rules", status: "connected", metadata: { rules } }, update: { metadata: { rules } } });
    return { data: { rules: rules.map((r, n) => `${n + 1}. ${r}`) }, summary: i.action === "add" ? "Got it — I'll follow that in client replies." : i.action === "remove" ? "Removed." : `${rules.length} reply rule${rules.length === 1 ? "" : "s"}.` };
  },
};
