import { describe, it, expect, vi, afterEach } from "vitest";
vi.mock("server-only", () => ({}));
import { upiName } from "@/lib/razorpay/client";

describe("UPI name check never blocks a real UPI id", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
  const reply = (status: number, body: unknown) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));
  it("name when the bank shares it; invalid only when Razorpay says so; unknown when the lookup isn't enabled", async () => {
    vi.stubEnv("RAZORPAY_KEY_ID", "rzp_live_x"); vi.stubEnv("RAZORPAY_KEY_SECRET", "s");
    reply(200, { success: true, customer_name: "Harshavardhan G" });
    expect(await upiName("6360471652@fam")).toEqual({ name: "Harshavardhan G" });
    reply(200, { success: false });
    expect(await upiName("nobody@fam")).toEqual({ invalid: true });
    reply(400, { error: { description: "Invalid VPA. Please enter a valid Virtual Payment Address" } });
    expect((await upiName("bad@x")).invalid).toBe(true);
    reply(400, { error: { description: "The requested URL was not found on the server." } });
    expect((await upiName("6360471652@fam")).unknown).toBeTruthy();
    reply(403, { error: { description: "Access forbidden for requested resource" } });
    expect((await upiName("yashu.giri2008-1@oksbi")).unknown).toBeTruthy();
  });
});
