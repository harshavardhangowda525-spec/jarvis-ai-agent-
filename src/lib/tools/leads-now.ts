import { z } from "zod";
import { ToolError, type ToolDefinition } from "./types";

const schema = z.object({});
export const leadsNowTool: ToolDefinition<z.infer<typeof schema>> = {
  name: "leads_now", agentScope: "jarvis", activityLabel: "Finding leads on Google Places", schema,
  description: "Run one Google Places lead search right now (a test of the key, or a daytime top-up): 'find leads now', 'test the Places key', 'get me some leads'. Fresh businesses with no website go into Compass. The full run happens by itself every night 1–9 AM.",
  inputSchema: { type: "object", properties: {} },
  async execute(_i, ctx) {
    const { leadsNow } = await import("@/lib/prospects/places");
    const r = await leadsNow(ctx.userId);
    if ("error" in r && r.error) throw new ToolError(/permission/i.test(r.error) ? `Google refused the Places key (${r.error}). In Google Cloud → Credentials → the key: API restrictions = "Places API (New)", Application restrictions = None; and check Places API (New) is enabled with billing linked.` : r.error);
    const x = r as { added?: number; requests?: number };
    return { data: r, summary: typeof x.added === "number" ? `Google Places works — ${x.added} new lead${x.added === 1 ? "" : "s"} in Compass today (${x.requests ?? 0} searches used).` : "Done." };
  },
};
