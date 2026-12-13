import { describe, it, expect } from "vitest";
import { draftKey, cleanDraft, parsePlan, safeAck, awaySummary } from "@/lib/replies/rules";
import { COMPANY_BRIEF, buildBrief } from "@/lib/replies/company";

describe("reply desk rules", () => {
  it("same message → same key; different → different", () => {
    expect(draftKey("whatsapp", "Ravi", "Hi  there")).toBe(draftKey("whatsapp", "ravi", "hi there"));
    expect(draftKey("whatsapp", "Ravi", "hi")).not.toBe(draftKey("whatsapp", "Ravi", "hello"));
  });
  it("SKIP and quotes", () => {
    expect(cleanDraft("SKIP")).toBeNull();
    expect(cleanDraft('"Sure, will do!"')).toBe("Sure, will do!");
  });
  it("parses the model's plan; unreadable → waits for the owner", () => {
    expect(parsePlan('{"kind":"business","ack":"Thanks! Noted.","reply":"The starter site is ₹4,999."}')).toEqual({ kind: "business", ack: "Thanks! Noted.", reply: "The starter site is ₹4,999." });
    expect(parsePlan("Hello there, sure")).toEqual({ kind: "business", ack: null, reply: "Hello there, sure" });
    expect(parsePlan('{"kind":"skip"}').kind).toBe("skip");
  });
  it("only harmless acknowledgements go out unchecked", () => {
    expect(safeAck("Thanks for reaching out! Noted — I'll get back to you with the details shortly.")).toBe(true);
    expect(safeAck("Got it, our team is on it 👍")).toBe(true);
    for (const bad of ["It's ₹4,999 for the starter site.", "We'll deliver by Friday.", "Sure, 20% discount!", "Done by tomorrow", "Pay the advance and we start", "We can launch within 2 weeks", "Free hosting included"]) expect(safeAck(bad)).toBe(false);
    expect(safeAck(null)).toBe(false);
  });
  it("tells you who got a reply while you were away", () => {
    expect(awaySummary([{ who: "Ravi", reply: "x" }, { who: "Acme", reply: "y" }])).toBe("While you were away I replied to 2 messages — Ravi and Acme.");
    expect(awaySummary([])).toBe("");
  });
  it("the company brief has the essentials and the owner's rules", () => {
    for (const k of ["Infinity Web & Apps", "₹4,999", "No GST", "6360471652", "2 rounds of revisions"]) expect(COMPANY_BRIEF).toContain(k);
    const b = buildBrief(["we don't work on Sundays"], [{ category: "website", name: "Additional page", min: 500, max: 1500 }]);
    expect(b).toContain("we don't work on Sundays");
    expect(b).toContain("Additional page (website): ₹500–₹1500");
  });
});

import { busyText, busyNow, isAlert } from "@/lib/replies/rules";
describe("busy notes", () => {
  it("default and custom text", () => {
    expect(busyText()).toBe("Hi! Harshavardhan Gowda is a bit busy right now — he'll get back to you in about 10 minutes.");
    expect(busyText("In a meeting, back soon")).toBe("In a meeting, back soon");
  });
  it("busy when you said so, or away 5+ minutes (fresh report)", () => {
    const now = Date.parse("2026-12-13T10:00:00Z");
    expect(busyNow({ busyManual: true }, now)).toBe(true);
    expect(busyNow({ awaySince: "2026-12-13T09:54:00Z", presenceAt: "2026-12-13T09:59:30Z" }, now)).toBe(true);
    expect(busyNow({ awaySince: "2026-12-13T09:58:00Z", presenceAt: "2026-12-13T09:59:30Z" }, now)).toBe(false);
    expect(busyNow({ awaySince: "2026-12-13T09:00:00Z", presenceAt: "2026-12-13T09:30:00Z" }, now)).toBe(false); // laptop stopped reporting
    expect(busyNow({ awaySince: null, presenceAt: "2026-12-13T09:59:30Z" }, now)).toBe(false);
  });
  it("never answers alerts", () => {
    expect(isAlert("Bigbasket", "₹100 added")).toBe(true);
    expect(isAlert("AD-HDFCBK", "Your OTP is 1234")).toBe(true);
    expect(isAlert("Home Minister", "Hey, call me")).toBe(false);
    expect(isAlert("Client Man 56758", "I'd like a website")).toBe(false);
  });
});

import { realIncoming } from "@/lib/replies/rules";
describe("never answers our own words or broken rows", () => {
  it("drops echoes, busy notes, self chat, drafts and '1 unread message' rows", () => {
    const ours = [{ chat: "Home Minister", text: "Hey! Tell me, what's up?" }];
    expect(realIncoming({ chat: "Home Minister", text: "Hey! Tell me, what's up?" }, ours)).toBe(false);
    expect(realIncoming({ chat: "Client Man", text: "Hi! Harshavardhan Gowda is a bit busy right now — he'll get back" }, [])).toBe(false);
    expect(realIncoming({ chat: "+91 63604 71652", text: "(You) 11:42 am https://x" }, [])).toBe(false);
    expect(realIncoming({ chat: "1 unread message", text: "Home Minister 10:28 pm Hey" }, [])).toBe(false);
    expect(realIncoming({ chat: "Home Minister", text: "Hello" }, ours)).toBe(true);
  });
});

describe("emoji-less echo of our own reply", () => {
  it("is still recognised as ours", () => {
    expect(realIncoming({ chat: "Home Minister", text: "Hi Bolo, kya hua?" }, [{ chat: "Home Minister", text: "Hi 😊 Bolo, kya hua?" }])).toBe(false);
  });
});

import { autoOk } from "@/lib/replies/rules";
describe("auto-send without approval", () => {
  it("sends normal replies to family and clients; holds invented prices, discounts and dates", () => {
    expect(autoOk("Hey! Tell me, what's up?", true)).toBe(true);
    expect(autoOk("Thanks for reaching out! What kind of business is it, and do you need a website or an app?", false)).toBe(true);
    expect(autoOk("Our Starter website starts at ₹4,999.", false, [4999])).toBe(true);
    expect(autoOk("We can do it for ₹3,500.", false, [4999])).toBe(false);
    expect(autoOk("I'll give you 10% discount", false)).toBe(false);
    expect(autoOk("It'll be live by Friday", false)).toBe(false);
    expect(autoOk("Ready in 5 days", false)).toBe(false);
  });
});
