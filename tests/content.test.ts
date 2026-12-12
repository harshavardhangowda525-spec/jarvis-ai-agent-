import { describe, it, expect } from "vitest";
import { isContentFile, nextSlot, titleOf } from "@/lib/content/rules";

describe("founder videos → Instagram at 5 PM", () => {
  it("only picks videos with 'founder video' in the name", () => {
    expect(isContentFile("Founder Video - why I quit.mp4")).toBe(true);
    expect(isContentFile("2026-12-12_founder_video_day1.MOV")).toBe(true);
    expect(isContentFile("founder video notes.txt")).toBe(false);
    expect(isContentFile("random clip.mp4")).toBe(false);
  });
  it("a readable title from the file name", () => {
    expect(titleOf("2026-12-12 founder video - why I quit.mp4")).toBe("why I quit");
  });
  it("today at 17:00 IST if there's time, else tomorrow; one a day", () => {
    const morning = new Date("2026-12-12T10:00:00+05:30");
    expect(nextSlot(morning)).toBe(new Date("2026-12-12T17:00:00+05:30").toISOString());
    expect(nextSlot(new Date("2026-12-12T16:50:00+05:30"))).toBe(new Date("2026-12-13T17:00:00+05:30").toISOString());
    const booked = [new Date("2026-12-12T17:00:00+05:30").toISOString()];
    expect(nextSlot(morning, "17:00", booked)).toBe(new Date("2026-12-13T17:00:00+05:30").toISOString());
  });
});
