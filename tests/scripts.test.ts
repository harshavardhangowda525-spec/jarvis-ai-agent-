import { describe, it, expect } from "vitest";
import { parseScript, toNote, fromNote } from "@/lib/scripts/rules";

describe("scripts for the teleprompter", () => {
  it("reel JSON → sections + caption section", () => {
    const r = parseScript('Sure! {"title":"Why cafés need websites","sections":[{"title":"Hook","body":"Your café is invisible."},{"title":"CTA","body":"DM me."}],"caption":"Cafés, listen up","hashtags":["cafe","website"]}', "reel");
    expect(r.title).toBe("Why cafés need websites");
    expect(r.sections.map((s) => s.title)).toEqual(["Hook", "CTA", "Caption (for posting)"]);
    expect(r.sections[2].body).toMatch(/#cafe #website/);
  });
  it("calling script; plain text falls back to one section", () => {
    expect(parseScript('{"title":"Gyms","sections":[{"title":"Opener","body":"Hi, is this the owner?"}]}', "call").sections[0].title).toBe("Opener");
    expect(parseScript("just some text", "call").sections).toHaveLength(1);
  });
  it("saved as a note and loaded back the same", () => {
    const s = [{ id: "s0", title: "Hook", body: "Line one\nLine two" }, { id: "s1", title: "CTA", body: "DM me." }];
    expect(fromNote(toNote(s))).toEqual(s);
  });
});
