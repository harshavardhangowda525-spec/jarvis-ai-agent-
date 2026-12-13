import { describe, it, expect } from "vitest";
import { findKnowledge, clientKnowledge, CLIENT_PRICES, KNOWLEDGE } from "@/lib/company/knowledge";
import { buildBrief } from "@/lib/replies/company";
import { autoOk } from "@/lib/replies/rules";

describe("company knowledge base", () => {
  it("finds the right section for a question", () => {
    expect(findKnowledge("how much is CRM Premium")[0].id).toBe("apps");
    expect(findKnowledge("what is Orbit")[0].id).toBe("ai");
    expect(findKnowledge("payment terms and revisions")[0].id).toBe("policies");
    expect(findKnowledge("SEO pricing")[0].id).toBe("growth");
    expect(findKnowledge("who is the founder, mission")[0].id).toBe("identity");
    expect(findKnowledge("").length).toBe(KNOWLEDGE.length);
  });
  it("clients only ever hear established prices", () => {
    const k = clientKnowledge();
    expect(k).toContain("₹4,999"); expect(k).toContain("₹1,20,000");
    expect(k).not.toMatch(/₹1,499|₹22,000|₹65,999|₹2,499\/month/); // proposed AI / Orbit / marketing prices
    expect(buildBrief([], [])).toContain("PRICES YOU MAY QUOTE");
    const known = CLIENT_PRICES.map((p) => p.amount);
    expect(autoOk("Our CRM Premium is ₹55,000 one-time.", false, known)).toBe(true);
    expect(autoOk("Orbit Pro is ₹22,000 a year.", false, known)).toBe(false);
  });
});
