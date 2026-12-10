import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { voiceStudioConfig, voiceStudioRequest } from "@/lib/voice/voicestudio";

describe("VoiceStudio voice", () => {
  it("is off until a voice is named", () => {
    expect(voiceStudioConfig({})).toBeNull();
    expect(voiceStudioConfig({ VOICESTUDIO_VOICE: "Jarvis" })).toEqual({ url: "http://127.0.0.1:3900", voice: "Jarvis", model: "omnivoice", key: "" });
  });
  it("uses 127.0.0.1 for localhost (Windows IPv6)", () => {
    expect(voiceStudioConfig({ VOICESTUDIO_VOICE: "J", VOICESTUDIO_URL: "http://localhost:3900" })?.url).toBe("http://127.0.0.1:3900");
  });
  it("asks the local speech API for WAV", () => {
    const r = voiceStudioRequest(voiceStudioConfig({ VOICESTUDIO_VOICE: "Jarvis", VOICESTUDIO_URL: "http://127.0.0.1:3900/", VOICESTUDIO_API_KEY: "k" })!, "Hello boss");
    expect(r.url).toBe("http://127.0.0.1:3900/v1/audio/speech");
    expect(JSON.parse(String(r.init.body))).toEqual({ model: "omnivoice", voice: "Jarvis", input: "Hello boss", response_format: "wav" });
    expect((r.init.headers as Record<string, string>).Authorization).toBe("Bearer k");
  });
});
