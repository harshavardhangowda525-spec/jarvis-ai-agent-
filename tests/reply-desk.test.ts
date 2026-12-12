import { describe, it, expect } from "vitest";
import { draftKey, cleanDraft, parsePlan, safeAck, awaySummary } from "@/lib/replies/rules";
import { COMPANY_BRIEF, buildBrief } from "@/lib/replies/company";

describe("reply desk rules", () => {
  it("same message → same key; different → different", () => {
    expect(draftKey("whatsapp", "Ravi", "Hi  there")).toBe(draftKey("whatsapp", "ravi", "hi there"));
    expect(draftKey("whatsapp", "Ravi", "hi")).not.toBe(draftKey("whatsapp", "Ravi", "hello"));
  });
  it("SKIP and quotes", () => {
    expect(cleanDraft("SKIP")).toBeNull();
    expect(cleanDraft('"Sure, will do!"')).toBe("Sure, will do!");
  });
  it("parses the model's plan; unreadable → waits for the owner", () => {
    expect(parsePlan('{"kind":"business","ack":"Thanks! Noted.","reply":"The starter site is ₹4,999."}')).toEqual({ kind: "business", ack: "Thanks! Noted.", reply: "The starter site is ₹4,999." });
    expect(parsePlan("Hello there, sure")).toEqual({ kind: "business", ack: null, reply: "Hello there, sure" });
    expect(parsePlan('{"kind":"skip"}').kind).toBe("skip");
  });
  it("only harmless acknowledgements go out unchecked", () => {
    expect(safeAck("Thanks for reaching out! Noted — I'll get back to you with the details shortly.")).toBe(true);
    expect(safeAck("Got it, our team is on it 👍")).toBe(true);
    for (const bad of ["It's ₹4,999 for the starter site.", "We'll deliver by Friday.", "Sure, 20% discount!", "Done by tomorrow", "Pay the advance and we start", "We can launch within 2 weeks", "Free hosting included"]) expect(safeAck(bad)).toBe(false);
    expect(safeAck(null)).toBe(false);
  });
  it("tells you who got a reply while you were away", () => {
    expect(awaySummary([{ who: "Ravi", reply: "x" }, { who: "Acme", reply: "y" }])).toBe("While you were away I replied to 2 messages — Ravi and Acme.");
    expect(awaySummary([])).toBe("");
  });
  it("the company brief has the essentials and the owner's rules", () => {
    for (const k of ["Infinity Web & Apps", "₹4,999", "No GST", "6360471652", "2 rounds of revisions"]) expect(COMPANY_BRIEF).toContain(k);
    const b = buildBrief(["we don't work on Sundays"], [{ category: "website", name: "Additional page", min: 500, max: 1500 }]);
    expect(b).toContain("we don't work on Sundays");
    expect(b).toContain("Additional page (website): ₹500–₹1500");
  });
});
