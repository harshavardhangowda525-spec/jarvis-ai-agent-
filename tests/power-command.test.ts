import { describe, expect, it } from "vitest";
import { parsePowerIntent } from "@/lib/power-command";

describe("dashboard: done for today → shut the laptop down (after you confirm)", () => {
  it("your words", () => {
    for (const t of ["Jarvis, that's it for today", "turn yourself off", "turn off yourself", "I'm done for the day", "shut down my laptop"]) expect(parsePowerIntent(t)?.kind, t).toBe("shutdown");
    for (const t of ["shut down EV", "turn off the lights", "power down"]) expect(parsePowerIntent(t), t).toBeNull();
    expect(parsePowerIntent("cancel shutdown")?.kind).toBe("cancel");
  });
});
