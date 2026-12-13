import { describe, it, expect } from "vitest";
import { repliesCard, dueJobs, ist, addDays, weekKey, paymentReminderText, renewalText, milestoneText, reviewText, checkinText, indianMobile, briefCard, healthCard, reportCard } from "@/lib/ops/rules";
import { safeAck } from "@/lib/replies/rules";

const at = (isoIst: string) => new Date(`${isoIst}+05:30`);
describe("autopilot schedule", () => {
  it("IST date / time / weekday", () => { expect(ist(at("2026-12-14T09:05:00"))).toEqual({ date: "2026-12-14", hm: 905, dow: 1 }); });
  it("health 08:55, brief 09:00, report Monday 09:30, hourly 10–19", () => {
    expect(dueJobs({ done: [] }, at("2026-12-14T08:50:00"))).toEqual({ health: false, brief: false, report: false, hourly: false, evening: false });
    expect(dueJobs({ done: [] }, at("2026-12-14T09:31:00"))).toEqual({ health: true, brief: true, report: true, hourly: false, evening: false });
    expect(dueJobs({ done: [], health: "2026-12-14", brief: "2026-12-14", report: "2026-12-14" }, at("2026-12-14T10:10:00"))).toEqual({ health: false, brief: false, report: false, hourly: true, evening: false });
    expect(dueJobs({ done: [], hourly: at("2026-12-14T10:10:00").getTime() }, at("2026-12-14T10:40:00")).hourly).toBe(false);
    expect(dueJobs({ done: [] }, at("2026-12-15T09:31:00")).report).toBe(false); // Tuesday
    expect(dueJobs({ done: [] }, at("2026-12-14T20:00:00")).hourly).toBe(false);
  });
  it("dates", () => { expect(addDays("2026-12-31", 1)).toBe("2027-01-01"); expect(weekKey("2026-12-17")).toBe("2026-12-14"); });
});
describe("autopilot messages", () => {
  it("payment reminder (asks first)", () => {
    expect(paymentReminderText({ owner: "Ravi Kumar", number: "IWA-INV-2026-0009", balance: 4470, due: "2026-12-13", today: "2026-12-12" }))
      .toBe("Hi Ravi! A gentle reminder that invoice IWA-INV-2026-0009 (₹4,470) is due on 13 Dec. You can pay from your Client Portal. Thank you! — Infinity Web & Apps");
    expect(paymentReminderText({ owner: null, number: "X", balance: 10, due: "2026-12-09", today: "2026-12-12" })).toContain("was due on 9 Dec");
  });
  it("renewal (asks first) uses ₹300 / the project's fee", () => { expect(renewalText({ owner: "Sid", ends: "2026-12-20", fee: 300 })).toContain("₹300/month"); });
  it("messages that go by themselves pass the safety check (no money / dates)", () => {
    expect(safeAck(milestoneText({ owner: "A", milestone: "Design approval", project: "Gym website" }))).toBe(true);
    expect(safeAck(checkinText({ name: "Kink coffee", note: "wants a menu page" }))).toBe(true);
    expect(reviewText({ owner: "A", link: "https://g.page/r/x" })).toContain("https://g.page/r/x");
  });
  it("Indian mobiles only", () => {
    expect(indianMobile("06364139841")).toBe("916364139841"); expect(indianMobile("+91 98765 43210")).toBe("919876543210");
    expect(indianMobile("12345")).toBeNull(); expect(indianMobile("")).toBeNull();
  });
  it("cards", () => {
    expect(briefCard({ meetings: ["10:00 · Call"], followups: 6, dueAmount: 12500, dueClients: 2, replied: 4 }).say).toBe("Good morning, boss. Today: 1 meeting, 6 follow-ups, ₹12,500 due from 2 clients, and I answered 4 messages overnight.");
    expect(healthCard([{ name: "Brain", ok: true, note: "OK" }, { name: "WhatsApp Web", ok: false, note: "needs a QR scan on the laptop" }]).say).toBe("1 of 2 are fine. WhatsApp Web: needs a QR scan on the laptop.");
    expect(reportCard({ leads: 64, quotations: 7, won: 3, wonValue: 18997, collected: 9500, owed: 12500 }).say).toContain("64 new leads");
  });
});

describe("end-of-day replies", () => {
  it("runs once at 21:00 and counts the day's replies", () => {
    expect(dueJobs({ done: [] }, at("2026-12-14T21:05:00")).evening).toBe(true);
    expect(dueJobs({ done: [], evening: "2026-12-14" }, at("2026-12-14T22:00:00")).evening).toBe(false);
    expect(dueJobs({ done: [] }, at("2026-12-14T20:59:00")).evening).toBe(false);
    expect(repliesCard({ replied: [{ who: "Papa" }, { who: "Papa" }, { who: "Ravi" }], failed: [] }).say).toBe("Today I replied to 3 messages from 2 people — Papa, Ravi.");
    expect(repliesCard({ replied: [], failed: [{ who: "X" }] }).say).toBe("No messages needed a reply from me today. 1 didn't go through.");
  });
});
