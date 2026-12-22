import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
vi.mock("server-only", () => ({}));
type Row = Record<string, any>;
let logs: Row[] = [], cfg: Row, n = 0, queue: Row[] = [], posted: Row[] = [], wa: Row[] = [], inbox: Row[] = [], online = true, postFails = false, onGet: (() => void) | null = null;
const eq = (a: any, b: any) => (a instanceof Date && b instanceof Date ? +a === +b : (a ?? null) === (b ?? null));
const match = (r: Row, w: Row = {}): boolean => Object.entries(w).every(([k, v]) => {
  if (k === "OR") return v.some((x: Row) => match(r, x));
  if (k === "NOT") return !match(r, v);
  if (v && typeof v === "object" && !(v instanceof Date)) {
    if ("in" in v) return v.in.includes(r[k]);
    if ("notIn" in v) return !v.notIn.includes(r[k]);
    if ("gte" in v) return r[k] >= v.gte;
    if ("lt" in v) return r[k] < v.lt;
    if ("not" in v) return !eq(r[k], v.not);
    if ("equals" in v) return JSON.stringify(r[k]) === JSON.stringify(v.equals);
  }
  return eq(r[k], v);
});
const pulseLog = {
  findMany: async ({ where }: Row) => logs.filter((r) => match(r, where)).map((r) => ({ ...r })),
  findFirst: async ({ where }: Row) => logs.find((r) => match(r, where)) ?? null,
  findUniqueOrThrow: async ({ where }: Row) => ({ ...logs.find((r) => r.id === where.id)! }),
  count: async ({ where }: Row) => logs.filter((r) => match(r, where)).length,
  create: async ({ data }: Row) => { if (logs.some((r) => r.followupId === data.followupId)) throw new Error("unique"); const r = { id: `l${++n}`, status: "draft", pendingReports: [], ackSent: false, optOut: false, lastReplyAt: null, sentAt: null, createdAt: new Date(), updatedAt: new Date(), ...data }; logs.push(r); return r; },
  update: async ({ where, data }: Row) => Object.assign(logs.find((r) => r.id === where.id)!, data),
  updateMany: async ({ where, data }: Row) => { const h = logs.filter((r) => match(r, where)); h.forEach((r) => Object.assign(r, data)); return { count: h.length }; },
  deleteMany: async ({ where }: Row) => { const b = logs.length; logs = logs.filter((r) => !match(r, where)); return { count: b - logs.length }; },
};
vi.mock("@/lib/db", () => ({ getDb: () => ({ pulseLog, pulseConfig: { upsert: async () => cfg, update: async ({ data }: Row) => Object.assign(cfg, data) } }) }));
vi.mock("@/lib/activity/record", () => ({ recordActivity: async () => null }));
vi.mock("@/lib/integrations/google", () => ({ getGoogleAccessToken: async () => "t" }));
vi.mock("@/lib/autopilot/service", () => ({ sendEmailReply: async () => {} }));
vi.mock("@/lib/ai/brain", () => ({ getLiveBrain: async () => null }));
vi.mock("@/lib/ai/agent", () => ({ agentConfigs: () => ({ configs: [] }) }));
vi.mock("@/lib/proactive/store", () => ({ getProactive: async () => ({ paused: false }), metered: async () => { throw new Error("no brain"); }, raise: async () => ({}) }));
vi.mock("@/lib/whatsapp/web", () => ({
  queueWhatsApp: async (_u: string, m: Row) => { const job = { id: `j${wa.length}` }; wa.push({ ...m, ...job }); return { job }; },
  whatsappStatus: async () => ({ online, loggedIn: online }),
  whatsappOutcomes: async (_u: string, ids: string[]) => Object.fromEntries(ids.map((i) => [i, { ok: true, at: new Date(Date.now() - 1000).toISOString() }])),
  whatsappInboxSince: async () => inbox,
}));
import { parseQueue, addressFor, inQuiet, draftProblems, chooseDraft, classifyReply, chatIsClient, DEFAULT_RULES, type PulseItem } from "@/lib/pulse/core";
import { approvePulse, pulseCycle } from "@/lib/pulse/service";
import { holdsChat, pulseHeld } from "@/lib/pulse/guard";

const item = (id: string, o: Row = {}): any => ({ followupId: id, due: "2026-12-23T04:30:00.000Z", dueNow: true, channel: "WhatsApp", note: "Check in about the website draft", ...o, client: { id: `c_${id}`, name: "Cafe", contact: "Asha Rao", phone: "9800000001", whatsapp: "919800000001", email: "", service: "Website", ...(o.client ?? {}) } });
const noon = new Date("2026-12-23T06:30:00Z"), night = new Date("2026-12-23T17:30:00Z");

beforeEach(() => {
  logs = []; cfg = { approvedAt: null, paused: false }; queue = [item("f1")]; posted = []; wa = []; inbox = []; online = true; postFails = false; onGet = null;
  process.env.PULSE_API_KEY = "test";
  vi.useFakeTimers({ now: noon, toFake: ["Date"] });
  vi.stubGlobal("fetch", async (url: string, init: Row = {}) => {
    if (url.endsWith("/results")) { if (postFails) return new Response("", { status: 500 }); posted.push(...JSON.parse(init.body).results); return Response.json({ skipped: [] }); }
    onGet?.(); return Response.json({ queue, rules: { quietFrom: 21, quietTo: 9, timezone: "Asia/Kolkata", language: "English + Kannada" } });
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); delete process.env.PULSE_API_KEY; });

describe("Pulse rules", () => {
  it("reads the queue, keeps each item's own channel, never switches", () => {
    expect(parseQueue({ queue: [item("a"), { bad: 1 }] })).toMatchObject({ dropped: 1, items: [{ followupId: "a" }] });
    expect(addressFor(item("a"))).toEqual({ channel: "WhatsApp", to: "919800000001" });
    expect(addressFor(item("a", { channel: "Email" }))).toHaveProperty("error");
    expect(addressFor(item("a", { channel: "Call" }))).toHaveProperty("error");
  });
  it("quiet hours, and drafts about money, calls or a fake person fall back to the safe check-in", () => {
    expect(inQuiet(DEFAULT_RULES, night)).toBe(true); expect(inQuiet(DEFAULT_RULES, noon)).toBe(false);
    for (const t of ["Hi Asha, we can do it for ₹20,000 this week!", "Hi Asha, this is Harsha from Infinity Web & Apps.", "Hi Asha, I'll call you tomorrow about the site."]) {
      expect(draftProblems(t).length).toBeGreaterThan(0);
      expect(chooseDraft(t, item("a") as PulseItem, DEFAULT_RULES).ai).toBe(false);
    }
    expect(draftProblems(chooseDraft(null, item("a") as PulseItem, DEFAULT_RULES).text)).toEqual([]);
  });
  it("'man' / 'mam' is not a name, and nobody is told they already have a website", () => {
    const t = chooseDraft(null, item("a", { note: "", client: { name: "HSR PHYSIOTHERAPY CENTRE (Dr. M)", contact: "mam ", status: "contacted" } }) as PulseItem, DEFAULT_RULES).text;
    expect(t).toContain("Hi HSR Physiotherapy Centre team"); expect(t).not.toMatch(/your website|mam/);
  });
  it("sorts replies and matches the chat to the client", () => {
    expect(classifyReply("How much will it cost?").kind).toBe("handover");
    expect(classifyReply("Please call me").kind).toBe("handover");
    expect(classifyReply("not interested, stop").kind).toBe("not_interested");
    expect(classifyReply("Is this a bot?").kind).toBe("bot_question");
    expect(classifyReply("Thanks!").kind).toBe("thanks");
    expect(chatIsClient("+91 98000 00001", { whatsapp: "919800000001" })).toBe(true);
    expect(chatIsClient("Asha", { whatsapp: "919800000001", contact: "Asha Rao" })).toBe(false);
  });
});

describe("Pulse runs", () => {
  it("sends nothing before the OK, then the exact shown text once, and reports it", async () => {
    expect((await pulseCycle("u", noon)).state).toBe("awaiting_ok");
    expect(wa).toHaveLength(0); expect(posted).toHaveLength(0);
    const shown = logs[0].text;
    await approvePulse("u", "dashboard");
    expect(wa.map((m) => m.text)).toEqual([shown]);
    expect(posted).toEqual([{ followupId: "f1", outcome: "Sent", summary: `Sent: ${shown}` }]);
    await pulseCycle("u", noon); await pulseCycle("u", noon);
    expect(wa).toHaveLength(1); expect(posted).toHaveLength(1);
  });
  it("not due, taken over right before sending, quiet hours, or laptop offline → not sent", async () => {
    cfg.approvedAt = noon;
    queue = [item("f1", { dueNow: false })]; await pulseCycle("u", noon); expect(logs).toHaveLength(0);
    queue = [item("f2")]; let gets = 0; onGet = () => { if (++gets === 2) queue = []; };
    await pulseCycle("u", noon); expect(logs[0].status).toBe("dropped"); onGet = null;
    queue = [item("f3")]; await pulseCycle("u", night);
    online = false; await pulseCycle("u", noon);
    expect(wa).toHaveLength(0);
  });
  it("a report that never reached Pulse is sent again — the message is not", async () => {
    cfg.approvedAt = noon; postFails = true;
    expect((await pulseCycle("u", noon)).ok).toBe(false);
    postFails = false; await pulseCycle("u", noon);
    expect(wa).toHaveLength(1); expect(posted).toHaveLength(1);
  });
  it("answers a price question once, hands it over; a stop is final", async () => {
    cfg.approvedAt = noon; await pulseCycle("u", noon);
    inbox = [{ chat: "+91 98000 00001", text: "What is the price?", at: new Date(+noon + 60_000).toISOString() }];
    await pulseCycle("u", noon); await pulseCycle("u", noon);
    expect(wa).toHaveLength(2);
    expect(posted[1]).toMatchObject({ followupId: "f1", handover: "Asked about price or payment" });
    expect(holdsChat(await pulseHeld("u"), "+91 98000 00001")).toBe(true); // the reply desk stays out
    inbox = [{ chat: "+91 98000 00001", text: "not interested, stop", at: new Date(+noon + 120_000).toISOString() }];
    await pulseCycle("u", noon);
    expect(wa).toHaveLength(2); expect(posted[2].handover).toBe("Not interested, please mark Rejected");
    queue = [item("f9", { client: { id: "c_f1" } })]; await pulseCycle("u", noon);
    expect(wa).toHaveLength(2); expect(posted[3].outcome).toContain("not to be contacted");
  });
});
