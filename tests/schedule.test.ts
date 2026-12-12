import { describe, it, expect } from "vitest";
import { dueNow, istParts } from "@/lib/schedule/plan";

const ist = (d: string, hm: string) => new Date(`${d}T${hm}:00+05:30`);
describe("daily schedule reminders (IST)", () => {
  it("weekday block comes 3 minutes early", () => {
    const due = dueNow(ist("2026-12-14", "09:12")); // Monday
    expect(due.map((d) => d.title)).toContain("Deep development work");
    expect(due.find((d) => d.title === "Deep development work")!.text).toMatch(/starts in 3 minutes, till 11:15\. Let's grind\./);
  });
  it("weekend uses the weekend schedule", () => {
    expect(dueNow(ist("2026-12-19", "10:12")).map((d) => d.title)).toContain("Develop Kairo"); // Saturday
    expect(dueNow(ist("2026-12-19", "06:12")).map((d) => d.title)).not.toContain("NIOS study session");
  });
  it("recurring reminders and the journal questions", () => {
    expect(dueNow(ist("2026-12-14", "05:58")).map((d) => d.title)).toContain("Manifestation");
    expect(dueNow(ist("2026-12-13", "07:00")).map((d) => d.title)).toContain("Weekly body measurement"); // Sunday
    expect(dueNow(ist("2026-12-14", "20:27")).find((d) => d.title === "Daily journaling")!.text).toMatch(/biggest win/);
  });
  it("keys are per day so each reminder comes once", () => {
    expect(istParts(ist("2026-12-14", "23:59")).date).toBe("2026-12-14");
    const a = dueNow(ist("2026-12-14", "09:12")), b = dueNow(ist("2026-12-14", "09:14"));
    expect(a[0].key).toBe(b[0].key);
  });
});
