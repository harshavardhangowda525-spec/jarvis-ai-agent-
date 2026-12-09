import { describe, it, expect, vi, afterAll } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/activity/record", () => ({ recordActivity: async () => {} }));
import { getDb, isDbConfigured } from "@/lib/db";
import { alertTick } from "@/lib/calls/alert-calls";

// Real Postgres, fake Sarvam. Skipped when DATABASE_URL isn't set.
const d = isDbConfigured ? describe : describe.skip;

d("JARVIS calls you when something important happens", () => {
  let userId = "";
  afterAll(async () => { if (userId) await getDb().user.delete({ where: { id: userId } }).catch(() => {}); vi.unstubAllGlobals(); });

  it("one call for a finished build + an email that needs you; then waits", async () => {
    const email = `alerts-${Date.now()}@test.local`;
    Object.assign(process.env, {
      SARVAM_AGENT_API_KEY: "sk_samvaad_test", SARVAM_ORG_ID: "o", SARVAM_WORKSPACE_ID: "w", SARVAM_APP_ID: "a", SARVAM_APP_VERSION: "10",
      SARVAM_CONNECTION_ID: "c", SARVAM_AGENT_PHONE_NUMBER: "+918064260541", JARVIS_OWNER_PHONE: "6360471652", JARVIS_OWNER_EMAIL: email, JARVIS_CALL_QUIET: "off",
    });
    const bodies: any[] = [];
    vi.stubGlobal("fetch", async (_u: string, init: RequestInit) => { bodies.push(JSON.parse(String(init.body))); return new Response(JSON.stringify({ attempt_id: `att-${Date.now()}-${bodies.length}` })); });
    const db = getDb();
    const u = await db.user.create({ data: { email, passwordHash: "x" } });
    userId = u.id;
    expect(await alertTick()).toEqual({});                      // nothing happened → no call
    const site = await db.astonSite.create({ data: { userId, name: "Third Wave Cafe", previewToken: `t${Date.now()}` } });
    await db.astonVersion.create({ data: { siteId: site.id, n: 1, status: "ready", spec: {}, html: "", checks: {} } });
    await db.autopilotItem.create({ data: { userId, channel: "email", sourceId: `m${Date.now()}`, status: "pending", counterpart: "\"Ravi\" <ravi@x.com>", subject: "Quote for the app", incoming: "hi" } });
    const r = await alertTick();
    expect(r.called).toMatch(/^2 things: the Third Wave Cafe website build is done.*; Ravi emailed about "Quote for the app" and it needs your answer$/);
    expect(bodies[0].user_config.user_phone_number).toBe("+916360471652");
    expect(bodies[0].app_config.app_overrides.initial_bot_message).toMatch(/^Hi .*, it's JARVIS\. I'm calling about 2 things/);
    // more news right away → waits (20 minutes between calls)
    await db.autopilotItem.create({ data: { userId, channel: "email", sourceId: `n${Date.now()}`, status: "pending", counterpart: "Asha", subject: "Invoice", incoming: "hi" } });
    expect((await alertTick()).waiting).toBe("called recently");
    expect(bodies.length).toBe(1);
  });
});
