import { describe, it, expect, vi, afterAll } from "vitest";
vi.mock("server-only", () => ({}));
import { createHash } from "node:crypto";
vi.mock("@/lib/activity/record", () => ({ recordActivity: async () => {} }));
import { getDb, isDbConfigured } from "@/lib/db";
import { placeCall, recordResult } from "@/lib/calls/sarvam-agent";

// Real Postgres, fake Sarvam. Skipped when DATABASE_URL isn't set.
const d = isDbConfigured ? describe : describe.skip;

d("call → Sarvam → result", () => {
  let userId = "";
  afterAll(async () => { if (userId) await getDb().user.delete({ where: { id: userId } }).catch(() => {}); vi.unstubAllGlobals(); });

  it("places the call, then accepts only that call's one-time code", async () => {
    Object.assign(process.env, {
      SARVAM_AGENT_API_KEY: "sk_samvaad_test", SARVAM_ORG_ID: "org1", SARVAM_WORKSPACE_ID: "ws1", SARVAM_APP_ID: "app1",
      SARVAM_APP_VERSION: "10", SARVAM_CONNECTION_ID: "conn1", SARVAM_AGENT_PHONE_NUMBER: "+918064260541",
    });
    const att = `att-${Date.now()}`;
    const sent: { url: string; body: any; key: string }[] = [];
    let first = true;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      // like the real agent: it doesn't define call_kind, so the first try is refused
      if (first) { first = false; sent.push({ url: "refused", body: JSON.parse(String(init.body)), key: "" }); return new Response(JSON.stringify({ error: { message: "(422) Invalid Parameter", data: { details: "Agent variables '{'call_kind'}' not found in agent variables of app 'a'" } } }), { status: 422 }); }
      sent.push({ url: String(url), body: JSON.parse(String(init.body)), key: (init.headers as Record<string, string>)["X-API-Key"] });
      return new Response(JSON.stringify({ attempt_id: att }), { status: 200 });
    });
    const u = await getDb().user.create({ data: { email: `calls-${Date.now()}@test.local`, passwordHash: "x" } });
    userId = u.id;
    const call = await placeCall(u.id, { kind: "business", to: "080 6426 0541", toName: "Cafe", purpose: "order one cappuccino", ownerName: "Harsha" });
    expect(call.status).toBe("ringing");
    expect(sent.shift()!.url).toBe("refused");
    expect(sent[0].body.app_config.agent_variables.call_kind).toBeUndefined();
    expect(sent[0].body.app_config.agent_variables.task).toBeTruthy();
    expect(sent[0].url).toBe("https://apps.sarvam.ai/api/outbounds/v1/orgs/org1/workspaces/ws1/outbounds");
    expect(sent[0].key).toBe("sk_samvaad_test");
    expect(sent[0].body.user_config.user_phone_number).toBe("+918064260541");
    expect(sent[0].body.app_config.app_version).toBe(10);
    expect(sent[0].body.app_config.app_overrides.initial_bot_message).toMatch(/I'm JARVIS, Harsha's AI personal assistant/);

    expect(await recordResult(call.id, "wrong", { attempt_id: att, status: "connected" })).toBe(false);
    const row = await getDb().agentCall.update({ where: { id: call.id }, data: { tokenHash: createHash("sha256").update("good").digest("hex") } });
    expect(await recordResult(row.id, "good", { attempt_id: att, status: "connected", duration: 31, interaction_transcript: [{ role: "user", en_text: "sure" }] })).toBe(true);
    const done = await getDb().agentCall.findUniqueOrThrow({ where: { id: call.id } });
    expect(done.status).toBe("connected");
    expect(done.durationSec).toBe(31);
  });
});
