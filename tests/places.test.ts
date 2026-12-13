import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/activity/record", () => ({ recordActivity: vi.fn() }));
import { gridQuery, isLead, DEFAULT_CATEGORIES, DEFAULT_AREAS } from "@/lib/prospects/places";

describe("overnight Google Places leads", () => {
  it("walks the category × area grid, categories first", () => {
    expect(gridQuery([], [], 0).text).toBe(`${DEFAULT_CATEGORIES[0]} in ${DEFAULT_AREAS[0]}, Bengaluru`);
    expect(gridQuery([], [], 1).area).toBe(DEFAULT_AREAS[0]);
    expect(gridQuery([], [], DEFAULT_CATEGORIES.length).area).toBe(DEFAULT_AREAS[1]);
    expect(gridQuery(["gyms"], ["HSR Layout"], 7).text).toBe("gyms in HSR Layout, Bengaluru");
  });
  it("keeps open businesses with a phone and no real website", () => {
    expect(isLead({ id: "a", nationalPhoneNumber: "080 1234", businessStatus: "OPERATIONAL" })).toBe(true);
    expect(isLead({ id: "a", nationalPhoneNumber: "080 1234", websiteUri: "https://instagram.com/x" })).toBe(true);
    expect(isLead({ id: "a", nationalPhoneNumber: "080 1234", websiteUri: "https://mycafe.in" })).toBe(false);
    expect(isLead({ id: "a", websiteUri: undefined })).toBe(false);
    expect(isLead({ id: "a", nationalPhoneNumber: "1", businessStatus: "CLOSED_PERMANENTLY" })).toBe(false);
  });
});
