import { describe, it, expect } from "vitest";
import { firstVideoId, googleUrl, scoreFile, youtubeSearchUrl } from "@/lib/quick/rules";

describe("instant actions (no screen reading)", () => {
  it("search and YouTube links", () => {
    expect(googleUrl("best cafés indiranagar")).toBe("https://www.google.com/search?q=best%20caf%C3%A9s%20indiranagar");
    expect(youtubeSearchUrl("lofi beats")).toContain("search_query=lofi%20beats");
    expect(firstVideoId('xx"videoRenderer":{"videoId":"dQw4w9WgXcQ","thumb"')).toBe("dQw4w9WgXcQ");
    expect(firstVideoId("nothing")).toBeNull();
  });
  it("finds files by the words in their name", () => {
    expect(scoreFile("Muscle House invoice 2026.pdf", "muscle house invoice")).toBe(1);
    expect(scoreFile("holiday.jpg", "muscle house invoice")).toBe(0);
  });
});
