import { describe, it, expect } from "vitest";
import { parseSummary, callerOf, priorityOf } from "@/lib/calls/inbound-parse";

describe("inbound call parsing", () => {
  it("reads the agent's summary block", () => {
    const f = parseSummary("CALLER_NAME: Ravi Kumar\nBUSINESS: Fit Gym\nCALLBACK_NUMBER: 98450 12345\nTYPE: new_enquiry\nPRIORITY: URGENT\nNEEDS: a website with memberships\nCALLBACK_TIME: after 6 pm\nEMAIL: n/a");
    expect(f).toMatchObject({ CALLER_NAME: "Ravi Kumar", BUSINESS: "Fit Gym", NEEDS: "a website with memberships", CALLBACK_TIME: "after 6 pm" });
    expect(f.EMAIL).toBeUndefined();
    expect(priorityOf(f)).toBe("URGENT");
  });
  it("reads fields from JSON variables too", () => {
    expect(parseSummary('{"CALLER_NAME":"Asha","NEEDS":"SEO"}')).toMatchObject({ CALLER_NAME: "Asha", NEEDS: "SEO" });
  });
  it("finds the caller number in common fields", () => {
    expect(callerOf({ from_number: "09845012345" })).toBe("+919845012345");
    expect(callerOf({ user_identifier: "+91 98450 12345" })).toBe("+919845012345");
    expect(callerOf({ caller: "9845012345" })).toBe("+919845012345");
    expect(callerOf({})).toBeNull();
  });
  it("marks spam low", () => { expect(priorityOf({ TYPE: "spam" })).toBe("low"); });
});
