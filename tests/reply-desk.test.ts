import { describe, it, expect } from "vitest";
import { draftKey, cleanDraft } from "@/lib/replies/rules";

describe("reply desk rules", () => {
  it("same message → same key; different → different", () => {
    expect(draftKey("whatsapp", "Ravi", "Hi  there")).toBe(draftKey("whatsapp", "ravi", "hi there"));
    expect(draftKey("whatsapp", "Ravi", "hi")).not.toBe(draftKey("whatsapp", "Ravi", "hello"));
  });
  it("SKIP and quotes", () => {
    expect(cleanDraft("SKIP")).toBeNull();
    expect(cleanDraft(" skip. ")).toBeNull();
    expect(cleanDraft('"Sure, will do!"')).toBe("Sure, will do!");
    expect(cleanDraft("Reply: Noted, thanks")).toBe("Noted, thanks");
  });
});
