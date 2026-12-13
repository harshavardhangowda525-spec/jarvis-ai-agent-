import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { getDb, isDbConfigured } from "@/lib/db";
import { igHandle, gapReady, parseDrafts, templateDraft, outreachCap, OPT_OUT } from "@/lib/outreach/rules";
import { safeHandle } from "../operator/src/outreach/instagram.mjs";

describe("outreach rules", () => {
  it("reads Instagram handles safely", () => {
    expect(igHandle("@sweetcrumbs.blr")).toBe("sweetcrumbs.blr");
    expect(igHandle("https://www.instagram.com/sweetcrumbs.blr/?hl=en")).toBe("sweetcrumbs.blr");
    expect(igHandle("https://instagram.com/p/abc123")).toBeNull();
    expect(igHandle("bad handle!")).toBeNull();
    expect(safeHandle("ok.handle_1")).toBe("ok.handle_1");
    expect(safeHandle("../../evil")).toBeNull();
  });
  it("paces messages 90–240 s apart and caps the day", () => {
    const at = new Date(1_000_000);
    expect(gapReady(null, "", 0)).toBe(true);
    expect(gapReady(at, "x", +at + 60_000)).toBe(false);
    expect(gapReady(at, "x", +at + 241_000)).toBe(true);
    expect(outreachCap("whatsapp", {})).toBe(Infinity);
    expect(outreachCap("instagram", {})).toBe(15);
    expect(outreachCap("whatsapp", { OUTREACH_WHATSAPP_DAILY: "8" })).toBe(8);
  });
  it("keeps only the AI drafts we asked for, always with the opt-out", () => {
    const m = parseDrafts('Sure! [{"id":"a","text":"Hi Sweet Crumbs, loved your 4.8 stars — would you be open to a quick look?"},{"id":"zzz","text":"not ours, ignore this one please"}]', new Set(["a"]));
    expect([...m.keys()]).toEqual(["a"]);
    expect(m.get("a")).toContain(OPT_OUT);
    expect(parseDrafts("no json", new Set(["a"])).size).toBe(0);
  });
  it("the template never invents facts", () => {
    const t = templateDraft({ businessName: "Glow Salon", area: "Indiranagar", rating: 4.6, reviews: 210, websiteStatus: "none" }, "modern websites");
    expect(t).toContain("Glow Salon"); expect(t).toContain("4.6★ from 210 reviews"); expect(t).toContain("don't have a website"); expect(t).toContain("STOP");
    expect(templateDraft({ businessName: "X" }, "apps")).not.toMatch(/★|₹/);
  });
});

const d = isDbConfigured ? describe : describe.skip;
d("outreach: draft → your OK → paced sending → results (integration)", () => {
  let userId = "";
  beforeAll(async () => {
    userId = (await getDb().user.create({ data: { email: `outreach-${Date.now()}@example.com`, passwordHash: "x" } })).id;
    await getDb().prospect.createMany({ data: [
      { userId, businessName: "Sweet Crumbs", phone: "+91 98450 11111", phoneKey: "9845011111", instagram: "@sweetcrumbs.blr", area: "Koramangala", rating: 4.8, reviews: 320 },
      { userId, businessName: "Glow Salon", phone: "+91 98450 22222", phoneKey: "9845022222", area: "Indiranagar" },
      { userId, businessName: "Do Not Disturb Cafe", phone: "+91 98450 33333", phoneKey: "9845033333", doNotContact: true },
      { userId, businessName: "Already Won", phone: "+91 98450 44444", phoneKey: "9845044444", status: "won" },
    ] });
  });
  afterAll(async () => { await getDb().user.deleteMany({ where: { id: userId } }).catch(() => {}); });

  it("drafts only for leads that may be contacted, sends nothing until approved, then one at a time", async () => {
    const S = await import("@/lib/outreach/service");
    const r = await S.draftOutreach(userId, { channel: "whatsapp", count: 10 });
    expect(r.drafted).toBe(2);
    expect(r.drafts.map((x) => x.name).sort()).toEqual(["Glow Salon", "Sweet Crumbs"]);
    expect(await S.releaseWhatsAppOutreach(userId)).toBeNull(); // nothing approved yet
    // a second draft run doesn't message the same leads twice
    await expect(S.draftOutreach(userId, { channel: "whatsapp" })).rejects.toThrow(/No new leads/);

    const { rows } = await S.listOutreach(userId, "draft");
    await S.approveOutreach(userId, { ids: [rows[0].id], edits: { [rows[0].id]: "Edited by me. Reply STOP to opt out." } });
    await S.skipOutreach(userId, [rows[1].id]);
    const id = await S.releaseWhatsAppOutreach(userId);
    expect(id).toBe(rows[0].id);
    const m = await getDb().outreachMessage.findUniqueOrThrow({ where: { id: id! } });
    expect(m.status).toBe("sending"); expect(m.text).toBe("Edited by me. Reply STOP to opt out.");
    // WhatsApp Web reports it went → sent, and the CRM notes it
    await S.whatsappOutreachResults(userId, [{ id: m.jobId!, ok: true }]);
    expect((await getDb().outreachMessage.findUniqueOrThrow({ where: { id: id! } })).status).toBe("sent");
    expect(await getDb().prospectEvent.count({ where: { userId, prospectId: m.prospectId!, kind: "message" } })).toBe(1);
  });

  it("Instagram: only to a signed-in laptop, one DM, result recorded; STOP opts the lead out", async () => {
    const S = await import("@/lib/outreach/service");
    const IG = await import("@/lib/outreach/instagram");
    const r = await S.draftOutreach(userId, { channel: "instagram", count: 5 });
    expect(r.drafts.map((x) => x.to)).toEqual(["sweetcrumbs.blr"]);
    await S.approveOutreach(userId, { all: true, channel: "instagram" });
    expect((await IG.instagramCheckIn(userId, { loggedIn: false, needsLogin: true })).job).toBeNull();
    const { job } = await IG.instagramCheckIn(userId, { loggedIn: true, needsLogin: false });
    expect(job?.handle).toBe("sweetcrumbs.blr");
    await IG.instagramCheckIn(userId, { loggedIn: true, needsLogin: false, result: { id: job!.id, ok: true } });
    expect((await getDb().outreachMessage.findUniqueOrThrow({ where: { id: job!.id } })).status).toBe("sent");
    expect(await S.optOutByReply(userId, "Sweet Crumbs", "STOP")).toBe(true);
    expect((await getDb().prospect.findFirstOrThrow({ where: { userId, businessName: "Sweet Crumbs" } })).doNotContact).toBe(true);
  });
});
