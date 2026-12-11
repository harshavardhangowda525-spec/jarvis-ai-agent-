import { describe, it, expect } from "vitest";
import { heardForJarvis, isNoise, wakeText, FOLLOW_UP_MS } from "@/lib/voice/addressed";

describe("dashboard voice: only what's said to JARVIS", () => {
  const now = 1_000_000;
  it("drops what speech-to-text invents from noise, in any language", () => {
    for (const t of ["Gracias.", "Gracias. Gracias. Gracias.", "Obrigada.", "oh oh oh oh my god", "Thank you.", "Merci beaucoup", "Спасибо.", "धन्यवाद", "…"]) {
      expect(isNoise(t)).toBe(true);
      expect(heardForJarvis(t, now, now)).toBeNull();
    }
    expect(isNoise("order a coffee")).toBe(false);
  });
  it("ignores people / videos in the room unless JARVIS is called or you're mid-conversation", () => {
    expect(heardForJarvis("I paid for 35 bucks but this is the best airport snack I have ever had.", null, now)).toBeNull();
    expect(heardForJarvis("We've got 645 to start for now.", now - FOLLOW_UP_MS - 1, now)).toBeNull();
    expect(heardForJarvis("Jarvis, order a small coffee", null, now)).toBe("Jarvis, order a small coffee");
    expect(heardForJarvis("ok so jarvish open settings", null, now)).toBe("Jarvis open settings");
    // a follow-up right after JARVIS answered needs no "Jarvis"
    expect(heardForJarvis("make it a cappuccino", now - 4000, now)).toBe("make it a cappuccino");
    expect(heardForJarvis("okay", now - 4000, now)).toBeNull();
    expect(heardForJarvis("thanks Jarvis", null, now)).toBeNull();
  });
  it("only counts 'Jarvis' near the start, not mentioned mid-sentence", () => {
    expect(wakeText("I was telling my friend about how jarvis works")).toBeNull();
    expect(wakeText("hey jar vis what's next")).toBe("Jarvis what's next");
  });
});
