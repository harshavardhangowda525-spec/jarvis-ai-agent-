import { describe, it, expect } from "vitest";
import { echoOf, likelyForMe } from "../operator/src/desktop/orb.mjs";

describe("the orb ignores the laptop's own sound", () => {
  it("its own voice coming back through the mic", () => {
    const said = "Boss, you've got a message from Papa... I've prepared a proper reply. Is it okay to send it?";
    expect(echoOf("Boss, you've got a message from Papa. I've prepared a proper reply. Is it okay to send it?", said)).toBe(true);
    expect(echoOf("And now I'll tell you if it doesn't go through.", "Sending it now — I'll tell you if it doesn't go through.")).toBe(true);
    expect(echoOf("play Believer on Spotify", said)).toBe(false);
  });
  it("songs, videos and other languages are never a follow-up command", () => {
    for (const t of ["para o mundo", "Agora, eu vou te apassar aqui também.", "Возвращение в Казахстане", "Я не знаю.", "아, 인갈로 갈 때", "जार उसके उमढ़ रहे दो"]) expect(likelyForMe(t)).toBe(false);
    for (const t of ["just go ahead and send it", "play the next song", "turn the volume down", "what's on my calendar"]) expect(likelyForMe(t)).toBe(true);
  });
});

import { wakeText, commandLike } from "../operator/src/desktop/orb.mjs";
describe("calling JARVIS", () => {
  it("'buddy' and common mishearings of Jarvis wake it; 'buddy' mid-sentence doesn't", () => {
    expect(wakeText("Hey buddy, open Compass")).toBe("Jarvis, open Compass");
    expect(wakeText("Service, open up")).toBe("Jarvis, open up");
    expect(wakeText("nervous open up")).toBe("Jarvis open up");
    expect(wakeText("I was talking to my buddy yesterday")).toBeNull();
  });
  it("no wake word: only clear commands or questions (and only in your voice — checked in the orb)", () => {
    for (const t of ["open Compass", "what is on my calendar today", "I want to send a message to mom", "play the next song"]) expect(commandLike(t)).toBe(true);
    for (const t of ["para o mundo", "nice song", "yeah", "the weather was nice yesterday"]) expect(commandLike(t)).toBe(false);
  });
});

describe("wake word — how 'hey buddy' / 'Jarvis' actually get transcribed", () => {
  it("wakes on the mishearings from the logs, not on ordinary talk", async () => {
    const { wakeText } = await import("../operator/src/desktop/orb.mjs");
    expect(wakeText("Hey body, open Spotify")).toBe("Jarvis, open Spotify");
    expect(wakeText("A buddy, open Spotify")).toBe("Jarvis, open Spotify");
    expect(wakeText("Hey Bodhi open spotify")).toBe("Jarvis open spotify");
    expect(wakeText("کہ جاربیس")).toBe("Jarvis");
    for (const t of ["My body hurts", "somebody said hi", "Travis said hi"]) expect(wakeText(t)).toBeNull();
  });
});
