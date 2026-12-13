import { z } from "zod";
import type { ToolDefinition } from "./types";
import { findKnowledge } from "@/lib/company/knowledge";

/** "What does Infinity charge for a CRM?", "what's Orbit?", "what's our payment policy?" → the company knowledge base. */
const schema = z.object({ question: z.string().max(300).optional() });
export const companyInfoTool: ToolDefinition<z.infer<typeof schema>> = {
  name: "company_info", agentScope: "jarvis", activityLabel: "Checking the company handbook", schema,
  description: "The Infinity Web & Apps company knowledge base (the owner's official reference): identity, founder, mission/vision, services, website/app/CRM/billing prices, AI automation & Orbit, SEO/marketing, industry solutions, delivery process, payment/revisions/maintenance/ownership policies, what's still unconfirmed. Use it for ANY question about the company, its services or prices — answer only from it, keep each price's status (established / documented / proposed / project-specific) and say when something is unconfirmed.",
  inputSchema: { type: "object", properties: { question: { type: "string" } } },
  async execute(i) {
    const sections = findKnowledge(i.question);
    return { data: { sections: sections.map((s) => ({ title: s.title, text: s.text })), rule: "Answer from these sections only. Established/documented prices are 'starting from'; proposed ones are internal planning, not offers; project-specific ones applied to one client." }, summary: `From the company handbook: ${sections.map((s) => s.title).join(" · ").slice(0, 160)}` };
  },
};
