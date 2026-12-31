import { z } from "zod";
import type { ToolDefinition } from "./types";
import { ToolError } from "./types";

const schema = z.object({ order: z.string().trim().min(2).max(500).describe("What to do there, starting with a verb: 'open TradingView and Zerodha', 'close Chrome', 'status', 'stop'.") });

export const secondPcTool: ToolDefinition<z.infer<typeof schema>> = {
  name: "second_pc",
  description: "The user's SECOND PC / other laptop: open apps or sites there or do something on its screen. Use only when the user names that PC (\"on my second laptop\", \"on the other PC\"); everything else happens on the main PC. Never buys, sells, pays or shuts down.",
  schema,
  inputSchema: { type: "object", properties: { order: { type: "string", description: "What to do there, starting with a verb." } }, required: ["order"] },
  agentScope: "jarvis",
  activityLabel: "Working on your second PC",
  async execute({ order }) {
    const { sayToSecondPc } = await import("@/lib/second-pc/hub");
    const { mentionsSecondPc } = await import("../../../operator/src/second/words.mjs");
    const text = /^status\b/i.test(order) ? "is my second pc on" : mentionsSecondPc(order) ? order : `${order} on my second pc`;
    const said = await sayToSecondPc(text);
    if (!said) throw new ToolError("Give one plain order for the second PC, like 'open TradingView'.");
    return { data: { result: said, note: "Tell the user exactly this; don't claim more." }, summary: said };
  },
};
