import { describe, it, expect } from "vitest";
import { tvCommands, tvAddress } from "@/lib/tv/rules";
import { deviceState } from "../operator/src/tv/tv.mjs";

describe("TV commands", () => {
  it("power, volume, apps, YouTube", () => {
    expect(tvCommands("on")).toEqual([["shell", "input", "keyevent", "KEYCODE_WAKEUP"]]);
    expect(tvCommands("volume_up", { steps: 2 })).toHaveLength(2);
    expect(tvCommands("open_app", { app: "Netflix" })?.[1]).toEqual(["shell", "monkey", "-p", "com.netflix.ninja", "-c", "android.intent.category.LEANBACK_LAUNCHER", "1"]);
    expect(tvCommands("open_app", { app: "nonsense app" })).toBeNull();
    expect(tvCommands("play_youtube", { videoId: "dQw4w9WgXcQ" })?.[1]).toContain("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(tvCommands("play_youtube", { videoId: "bad id; rm" })).toBeNull();
  });
  it("never passes shell specials through", () => {
    expect(tvCommands("open_url", { url: "https://x.com/a;reboot" })).toBeNull();
    expect(tvCommands("type", { text: "lofi $(reboot) beats" })?.[0]).toEqual(["shell", "input", "text", "lofi%sreboot%sbeats"]);
  });
  it("addresses", () => {
    expect(tvAddress("192.168.1.7")).toBe("192.168.1.7:5555");
    expect(tvAddress("10.0.0.5:5037")).toBe("10.0.0.5:5037");
    expect(tvAddress("999.1.1.1")).toBeNull();
    expect(tvAddress("my tv")).toBeNull();
  });
  it("reads adb's device list", () => {
    const out = "List of devices attached\n192.168.1.7:5555\tdevice\n10.0.0.2:5555\tunauthorized\n";
    expect(deviceState(out, "192.168.1.7:5555")).toBe("ready");
    expect(deviceState(out, "10.0.0.2:5555")).toBe("unauthorized");
    expect(deviceState(out, "1.2.3.4:5555")).toBe("absent");
  });
});
