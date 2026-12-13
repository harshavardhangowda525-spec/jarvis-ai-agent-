import { describe, it, expect } from "vitest";
import { loadWindowsUserEnv } from "@/lib/win-user-env";

describe("keys saved with setx", () => {
  it("does nothing off Windows and never overwrites a key that's already set", () => {
    const env: NodeJS.ProcessEnv = { INFINITY_CRM_URL: "https://x" } as never;
    loadWindowsUserEnv(["INFINITY_CRM_URL", "INFINITY_CRM_TOKEN"], env, "linux");
    expect(env).toEqual({ INFINITY_CRM_URL: "https://x" });
  });
});
