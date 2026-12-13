import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { saidYes } from "@/lib/calls/sarvam-agent";

describe("your answer on a renewal call", () => {
  const t = (...mine: string[]) => mine.flatMap((m) => [{ role: "agent", en_text: "Shall I send the renewal?" }, { role: "user", en_text: m }]);
  it("yes sends; no, later or unclear sends nothing", () => {
    expect(saidYes(t("Yes, send it"))).toBe(true);
    expect(saidYes(t("haan go ahead"))).toBe(true);
    expect(saidYes(t("No, not now"))).toBe(false);
    expect(saidYes(t("yes", "wait, don't"))).toBe(false);
    expect(saidYes(t("hmm"))).toBe(false);
    expect(saidYes([{ role: "agent", en_text: "Yes, I'll send it" }])).toBe(false); // JARVIS's own words never count
  });
});
