import { describe, it, expect } from "vitest";
import { heardForJarvis, looksForeign, isNoise, wakeText, FOLLOW_UP_MS } from "@/lib/voice/addressed";

describe("dashboard voice: only what's said to JARVIS", () => {
  const now = 1_000_000;
  it("drops what speech-to-text invents from noise, in any language", () => {
    for (const t of ["Gracias.", "Gracias. Gracias. Gracias.", "Obrigada.", "oh oh oh oh my god", "Thank you.", "Merci beaucoup", "Спасибо.", "धन्यवाद", "…"]) {
      expect(isNoise(t)).toBe(true);
      expect(heardForJarvis(t, now, now)).toBeNull();
    }
    expect(isNoise("order a coffee")).toBe(false);
  });
  it("with the wake word switched on, ignores the room unless JARVIS is called or you're mid-conversation", () => {
    const w = { requireWake: true };
    expect(heardForJarvis("I paid for 35 bucks but this is the best airport snack I have ever had.", null, now, w)).toBeNull();
    expect(heardForJarvis("We've got 645 to start for now.", now - FOLLOW_UP_MS - 1, now, w)).toBeNull();
    expect(heardForJarvis("Jarvis, order a small coffee", null, now)).toBe("Jarvis, order a small coffee");
    expect(heardForJarvis("ok so jarvish open settings", null, now)).toBe("Jarvis open settings");
    // a follow-up right after JARVIS answered needs no "Jarvis"
    expect(heardForJarvis("make it a cappuccino", now - 4000, now)).toBe("make it a cappuccino");
    expect(heardForJarvis("okay", now - 4000, now)).toBeNull();
    expect(heardForJarvis("thanks Jarvis", null, now)).toBeNull();
  });
  it("counts 'Jarvis' anywhere in a normal sentence, not deep in a long ramble", () => {
    expect(wakeText("can you just go ahead and play my song jarvis")).toBe("Jarvis, can you just go ahead and play my song");
    expect(wakeText("so I was telling my friend the other day at the office all about how jarvis works")).toBeNull();
    expect(wakeText("hey jar vis what's next")).toBe("Jarvis what's next");
  });
});

describe("phantom speech from the room (log of 11 Dec)", () => {
  const spokeAt = 1_000_000;
  const soon = spokeAt + 3_000;
  const inChat = { calledAt: spokeAt - 10_000, requireWake: true };
  it.each([
    "Enrique ahora vamos a tener el costo estrellado. A ver, no estábamos a hacer la casca de la",
    "Ainda não. Ainda não. Ainda não. Ainda não.",
    "Adiós.",
    "y la sexto ahora va a caer y un crédito rojo y que el crédito de su cliente",
  ])("drops foreign speech even right after JARVIS spoke: %s", (t) => {
    expect(heardForJarvis(t, spokeAt, soon, inChat)).toBeNull();
  });
  it("drops a long ramble that isn't an answer", () => {
    expect(heardForJarvis("i am looking at the the home of the home as shri. i was like, i was just getting you know, like the whole thing over there and then we went to the other place and it was all fine", spokeAt, soon, inChat)).toBeNull();
  });
  it("no follow-ups unless you started the conversation recently", () => {
    expect(heardForJarvis("And uh, you guys are in the hands of your friends.", spokeAt, soon, { calledAt: spokeAt - 120_000, requireWake: true })).toBeNull();
    expect(heardForJarvis("open settings", spokeAt, soon, { calledAt: null, requireWake: true })).toBeNull();
  });
  it("window closes 15 s after JARVIS finished", () => {
    expect(heardForJarvis("open settings", spokeAt, spokeAt + 16_000, inChat)).toBeNull();
    expect(heardForJarvis("open settings", spokeAt, soon, inChat)).toBe("open settings");
  });
  it("still takes your real commands", () => {
    expect(heardForJarvis("Jarvis, just go ahead and play up my song on Spotify.", null, soon)).toMatch(/^Jarvis/);
    expect(heardForJarvis("Jarvis, what's going on inside you?", null, soon)).toMatch(/^Jarvis/);
    expect(heardForJarvis("Hey Jarvis, navigate me to settings", null, soon)).toMatch(/^Jarvis/);
    expect(heardForJarvis("no, the second one", spokeAt, soon, inChat)).toBe("no, the second one");
    expect(looksForeign("play my song on Spotify")).toBe(false);
    expect(looksForeign("no, not that one")).toBe(false);
  });
});

describe("NIOS notices aren't re-announced when their link is re-signed", () => {
  it("drops the one-time S3 signature from the link", async () => {
    const { stableUrl, noticeFingerprint } = await import("@/lib/nios/watch");
    const a = "https://media-voc.s3.ap-south-1.amazonaws.com/2026/Aug/04/aGBff9.pdf?X-Amz-Credential=abc&X-Amz-Signature=111&X-Amz-Date=1";
    const b = "https://media-voc.s3.ap-south-1.amazonaws.com/2026/Aug/04/aGBff9.pdf?X-Amz-Credential=xyz&X-Amz-Signature=222&X-Amz-Date=2";
    expect(stableUrl(a)).toBe("https://media-voc.s3.ap-south-1.amazonaws.com/2026/aug/04/agbff9.pdf");
    expect(noticeFingerprint("voc", { url: a, title: "Fee" })).toBe(noticeFingerprint("voc", { url: b, title: "Fee" }));
    expect(stableUrl("https://nios.ac.in/notice?id=5")).toBe("https://nios.ac.in/notice?id=5");
  });
});

describe("no wake word needed (default)", () => {
  it("takes any command, any length, without 'Jarvis'", () => {
    const long = "go ahead and pull up the nearest cafés and then tell me how far the first one is from here and whether it is open right now";
    expect(heardForJarvis("open settings", null, 1)).toBe("open settings");
    expect(heardForJarvis(long, null, 1)).toBe(long);
  });
  it("still drops noise, filler and foreign speech from the room", () => {
    expect(heardForJarvis("Gracias. Gracias.", null, 1)).toBeNull();
    expect(heardForJarvis("Ainda não. Ainda não.", null, 1)).toBeNull();
    expect(heardForJarvis("okay", null, 1)).toBeNull();
  });
});

describe("phantom words from music / videos (log of 12 Dec)", () => {
  it.each(["Banili.", "E aí", "It's on the... It's on the... I'll get the... I'll get the...", "Hmm yeah"])("drops %s", (t) => {
    expect(heardForJarvis(t, null, 1)).toBeNull();
  });
  it("keeps real short commands", () => {
    expect(heardForJarvis("mute", null, 1)).toBe("mute");
    expect(heardForJarvis("next song", null, 1)).toBe("next song");
    expect(heardForJarvis("stop the music", null, 1)).toBe("stop the music");
  });
  it("while music plays, only 'Jarvis, …' counts", () => {
    expect(heardForJarvis("I'm going to go to the next video.", null, 1, { musicPlaying: true })).toBeNull();
    expect(heardForJarvis("Oh, mute.", null, 1, { musicPlaying: true })).toBeNull();
    expect(heardForJarvis("Jarvis, turn the music down", null, 1, { musicPlaying: true })).toMatch(/^Jarvis/);
  });
  it("normal long commands still go through without 'Jarvis'", () => {
    expect(heardForJarvis("Okay buddy, I just wanted to check out what's on my email inbox", null, 1)).toBeTruthy();
  });
});
