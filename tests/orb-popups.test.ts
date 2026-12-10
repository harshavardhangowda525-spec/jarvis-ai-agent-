import { describe, it, expect, vi } from "vitest";
import { popupFor, summaryPopup } from "../src/lib/desktop/popups";
import { popupCard } from "../operator/src/desktop/orb.mjs";

describe("orb pop-ups", () => {
  it("Meet scheduled", () => {
    const p = popupFor("google_calendar", { action: "create", title: "Ravi demo", start: "2026-12-11T10:30:00Z", attendees: ["r@x.com"] }, { title: "Ravi demo", meet: "https://meet.google.com/abc-defg-hij", invited: ["r@x.com"] });
    expect(p?.head).toBe("MEET SCHEDULED");
    expect(p?.rows?.map((r) => r.k)).toEqual(["When", "Invited", "Meet"]);
    expect(popupFor("google_calendar", { action: "list" }, {})).toBeNull();
  });
  it("WhatsApp, CRM, quotation, Gmail, payments", () => {
    expect(popupFor("whatsapp_send", { to: "98450 12345", text: "Meet at 4", name: "Ravi" }, { to: "919845012345", note: "Going out" })?.title).toBe("Ravi");
    const crm = popupFor("compass", { action: "search", query: "acme" }, { rows: [{ id: 1, name: "Acme", stage: "proposal" }] });
    expect(crm?.items).toEqual(["Acme · proposal"]);
    expect(popupFor("compass", { action: "update", values: { stage: "won" } }, { after: [{ name: "Acme", stage: "won" }] })?.title).toBe("Updated");
    expect(popupFor("robin_prepare_quotation", {}, { lead: "Acme", number: "Q-12", total: "₹40,000", status: "draft", items: ["Website ₹40,000"] })?.head).toBe("QUOTATION · DRAFT");
    expect(popupFor("gmail", { action: "send", to: "a@b.com", subject: "Hi" }, { to: "a@b.com" })?.head).toBe("GMAIL · SENT");
    expect(popupFor("razorpay_payment_link", { amount: 5000 }, { url: "https://rzp.io/x" })?.rows?.[0].v).toBe("₹5,000");
    expect(popupFor("web_search", {}, {})).toBeNull();
  });
  it("call summary from the reply", () => {
    const p = summaryPopup("Jarvis summarise that call", "You agreed a demo on Friday.\n- Send the quote\n- Book the Meet");
    expect(p?.head).toBe("CALL SUMMARY");
    expect(p?.items).toEqual(["Send the quote", "Book the Meet"]);
    expect(summaryPopup("what's the weather", "Sunny")).toBeNull();
  });
  it("the orb card", () => {
    const c = popupCard({ kind: "meet", head: "MEET SCHEDULED", accent: "#34d399", title: "Demo", rows: [{ k: "When", v: "Fri 4 pm" }, { k: "x", v: "" }], items: ["a"] }, "Done.");
    expect(c).toMatchObject({ mode: "popup", head: "MEET SCHEDULED", accent: "#34d399", rows: [{ k: "When", v: "Fri 4 pm" }], items: ["a"] });
    expect(popupCard(null)).toBeNull();
    expect(popupCard({ head: "X", accent: "red" })?.accent).toBe("");
  });
  void vi;
});
