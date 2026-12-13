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
