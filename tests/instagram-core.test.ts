import { describe, it, expect } from "vitest";
import { checkSpecs, pickPostTime, localMinutesOf, atLocal, isLate, nextStep, backoffMs, cleanHashtags, scoreCaption, holdReasons, parseCaptionOptions, finalCaption, DEFAULT_PROFILE, missingSetup, RETRY_LIMIT } from "@/lib/instagram/core";

const TZ = "Asia/Kolkata";
describe("Reels spec checks", () => {
  it("passes a normal 9:16 H.264 reel untouched", () => {
    const r = checkSpecs({ container: "mp4", videoCodec: "h264", audioCodec: "aac", width: 1080, height: 1920, fps: 30, durationSec: 22, sizeBytes: 30e6, audioHz: 44100 });
    expect(r).toEqual({ ok: true, convert: false, problems: [], notes: [] });
  });
  it("converts only when the specs require it, and refuses what can't be fixed", () => {
    expect(checkSpecs({ container: "mkv", videoCodec: "vp9", audioCodec: "opus", width: 1080, height: 1920, fps: 30, durationSec: 20, sizeBytes: 1e7 }).convert).toBe(true);
    const short = checkSpecs({ container: "mp4", videoCodec: "h264", width: 1080, height: 1920, durationSec: 1.5, sizeBytes: 1e6 });
    expect(short.ok).toBe(false);
    expect(short.convert).toBe(false);
  });
});

describe("posting times in Asia/Kolkata", () => {
  it("local clock maths", () => {
    const d = new Date("2026-12-17T12:00:00Z"); // 17:30 IST
    expect(localMinutesOf(d, TZ)).toBe(17 * 60 + 30);
    expect(atLocal(d, 18 * 60 + 40, TZ).toISOString()).toBe("2026-12-17T13:10:00.000Z");
    expect(atLocal(d, 9 * 60, TZ, 1).toISOString()).toBe("2026-12-18T03:30:00.000Z");
  });
  it("picks a test slot at least 10 minutes away, and never two posts within 3 hours", () => {
    const now = new Date("2026-12-17T13:05:00Z"); // 18:35 IST → 18:40 is too close
    const a = pickPostTime({ now, tz: TZ, postedCount: 0, rotation: 1, taken: [] });
    expect(a.test).toBe(true);
    expect(a.at.getTime() - now.getTime()).toBeGreaterThanOrEqual(10 * 60_000);
    const b = pickPostTime({ now, tz: TZ, postedCount: 0, rotation: 1, taken: [a.at] });
    expect(Math.abs(b.at.getTime() - a.at.getTime())).toBeGreaterThanOrEqual(3 * 3600_000);
  });
  it("uses your own best time once there are 15 posts", () => {
    const r = pickPostTime({ now: new Date("2026-12-17T04:00:00Z"), tz: TZ, postedCount: 20, rotation: 0, best: { minutes: 19 * 60, why: "your reels at 7 PM get 2.1x your median views" }, taken: [] });
    expect(r.test).toBe(false);
    expect(localMinutesOf(r.at, TZ)).toBe(19 * 60);
  });
  it("a post missed while the laptop was off is late (rescheduled, not dumped)", () => {
    expect(isLate(new Date("2026-12-17T10:00:00Z"), new Date("2026-12-17T10:45:00Z"))).toBe(true);
    expect(isLate(new Date("2026-12-17T10:00:00Z"), new Date("2026-12-17T10:10:00Z"))).toBe(false);
  });
});

describe("never posts twice", () => {
  it("a published container is only recorded, never published again", () => {
    expect(nextStep({ containerId: "c1", attempts: 2 }, "PUBLISHED")).toBe("record_published");
    expect(nextStep({ mediaId: "m1", containerId: "c1", attempts: 0 }, "FINISHED")).toBe("done");
  });
  it("walks create → wait → publish, recreates dead containers, gives up after the retry limit", () => {
    expect(nextStep({ attempts: 0 }, "none")).toBe("create_and_upload");
    expect(nextStep({ containerId: "c", attempts: 1 }, "IN_PROGRESS")).toBe("wait");
    expect(nextStep({ containerId: "c", attempts: 1 }, "FINISHED")).toBe("publish");
    expect(nextStep({ containerId: "c", attempts: 1 }, "EXPIRED")).toBe("recreate");
    expect(nextStep({ containerId: "c", attempts: RETRY_LIMIT }, "ERROR")).toBe("give_up");
    expect([1, 2, 3, 4, 5, 9].map(backoffMs)).toEqual([60e3, 120e3, 240e3, 480e3, 960e3, 960e3]);
  });
});

describe("captions", () => {
  const profile = { ...DEFAULT_PROFILE, hashtags: ["bengalurubusiness", "websitedesign", "smallbusiness"] };
  it("keeps only your hashtags and drops spam", () => {
    expect(cleanHashtags(["#WebsiteDesign", "f4f", "#random", "smallbusiness", "websitedesign"], profile.hashtags)).toEqual(["websitedesign", "smallbusiness"]);
  });
  it("scores hook, CTA and AI clichés", () => {
    expect(scoreCaption("Your Instagram page is not a website.\nDM WEBSITE to get one.", "DM WEBSITE").score).toBe(100);
    expect(scoreCaption("Unlock a game-changer for your brand 🚀🚀🚀🚀🚀🚀", "").score).toBeLessThan(50);
  });
  it("picks the best of 3 and formats the final caption", () => {
    const opts = parseCaptionOptions({ options: [
      { caption: "Elevate your brand today", cta: "", hashtags: [] },
      { caption: "Your café has 2,000 followers and no website.\nThat's customers lost every day. DM WEBSITE.", cta: "DM WEBSITE", hashtags: ["#bengalurubusiness", "#f4f"] },
    ] }, profile);
    expect(opts[0].cta).toBe("DM WEBSITE");
    expect(finalCaption(opts[0])).toMatch(/\n\n#bengalurubusiness$/);
  });
  it("holds for prices, discounts, client names, music and failed checks", () => {
    expect(holdReasons({ caption: "Websites for ₹10,000", transcript: "", profile, specOk: true })).toEqual([]);
    expect(holdReasons({ caption: "Websites for just ₹5,999!", transcript: "", profile, specOk: true })[0]).toMatch(/price/);
    expect(holdReasons({ caption: "50% off this week", transcript: "", profile, specOk: true })[0]).toMatch(/discount/);
    expect(holdReasons({ caption: "We helped Brewsome double bookings", transcript: "", profile, specOk: true })[0]).toMatch(/client/);
    expect(holdReasons({ caption: "ok", transcript: "", profile, specOk: false, musicFlag: true })).toHaveLength(2);
  });
  it("first-run setup lists what's missing", () => {
    expect(missingSetup(DEFAULT_PROFILE)).toContain("handle");
  });
});
