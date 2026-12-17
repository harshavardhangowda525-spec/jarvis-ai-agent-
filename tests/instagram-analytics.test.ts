import { describe, it, expect } from "vitest";
import { dueSnapshot, viralScan, isViral, funnel, findBottleneck, heatmap, bestSlot, attribute, trackedLink, median } from "@/lib/instagram/analytics";

const H = 3600_000;
describe("Instagram analytics", () => {
  it("takes each snapshot once, in its window; missed windows are skipped, not faked", () => {
    const p = new Date("2026-12-01T12:00:00Z");
    expect(dueSnapshot(p, new Date(p.getTime() + 0.5 * H), new Set())).toBeNull();
    expect(dueSnapshot(p, new Date(p.getTime() + 1.2 * H), new Set())).toBe("1h");
    expect(dueSnapshot(p, new Date(p.getTime() + 1.2 * H), new Set(["1h"]))).toBeNull();
    expect(dueSnapshot(p, new Date(p.getTime() + 25 * H), new Set(["1h"]))).toBe("24h"); // 6h was missed (laptop off): skipped
    expect(dueSnapshot(p, new Date(p.getTime() + 50 * H), new Set())).toBeNull(); // between windows
    expect(dueSnapshot(p, new Date(p.getTime() + 170 * H), new Set())).toBe("7d");
  });
  it("flags viral posts against the account's OWN median, age-adjusted — not raw views", () => {
    const now = new Date("2026-12-17T12:00:00Z");
    const post = (views: number, daysAgo: number) => ({ views, likes: null, comments: null, timestamp: new Date(now.getTime() - daysAgo * 86_400_000).toISOString() });
    const posts = [post(1000, 10), post(1200, 9), post(900, 8), post(1100, 7), post(5000, 6), post(700, 0.5)];
    const s = viralScan(posts, now);
    const top = s[0];
    // the 12-hour-old post with 700 views is doing better for its age than most; the 5000 one is the clear winner
    expect(top.post.views).toBe(5000); expect(isViral(top)).toBe(true);
    expect(s.find((x) => x.post.views === 1000)!.multiple!).toBeLessThan(3);
    expect(viralScan(posts.slice(0, 4), now)).toEqual([]); // too few posts to judge
    const likesOnly = posts.map((p) => ({ ...p, views: null, likes: p.views! / 10, comments: 2 }));
    expect(viralScan(likesOnly, now)[0].basis).toBe("likes+comments");
  });
  it("builds the funnel and finds the biggest drop; missing stays null", () => {
    const f = funnel({ views: 10000, profileVisits: 200, linkTaps: null, dms: 6, leads: 3, callsBooked: 1, customers: 0 });
    expect(f.stages.map((s) => s.value)).toEqual([10000, 200, 6, 3, 1, 0]);
    expect(f.biggestDrop).toBe("customers");
    expect(funnel({ views: null, profileVisits: null, linkTaps: null, dms: null, leads: 0, callsBooked: 0, customers: 0 }).stages[2].value).toBeNull();
  });
  it("names ONE bottleneck with evidence, an action and a test; early signal under 10 posts", () => {
    const post = { views: 1000, reach: 900, shares: 20, saved: 10, profile_visits: 2, ig_reels_avg_watch_time: 9000, durationSec: 20, skip_rate: null };
    const f = { views: 5000, profileVisits: 10, linkTaps: 1, dms: 0, leads: 0, callsBooked: 0, customers: 0 };
    const r = findBottleneck([post, post, post], f, 3);
    expect(r.top!.stage).toBe("link"); // views fine, watch 45%, shares fine, but 2 profile visits per 1k
    expect(r.top!.confidence).toBe("early signal");
    expect(r.top!.evidence.join(" ")).toMatch(/not available/); // skip rate wasn't returned
    expect(r.checks.find((c) => c.stage === "hook")!.status).toBe("not available");
    const good = { ...post, profile_visits: 30 };
    expect(findBottleneck([good], { ...f, profileVisits: 150, linkTaps: 20, leads: 4, callsBooked: 2 }, 30).top).toBeNull();
  });
  it("learns the best time only from 15+ posts; heatmap leaves empty cells null", () => {
    const tz = "Asia/Kolkata";
    const at = (d: number, h: number) => new Date(Date.UTC(2026, 10, d, h - 5, -30)); // IST = UTC+5:30
    const posts = Array.from({ length: 16 }, (_, i) => ({ postedAt: at(1 + i, i % 2 ? 19 : 12), views: i % 2 ? 3000 : 1000 }));
    expect(bestSlot(posts.slice(0, 10), tz)).toBeNull();
    const b = bestSlot(posts, tz)!;
    expect(Math.floor(b.minutes / 60)).toBe(19);
    expect(b.why).toMatch(/3000 views/);
    const hm = heatmap(posts, tz);
    expect(hm.flat().filter((x) => x != null).length).toBeGreaterThan(0);
    expect(hm[0][3]).toBeNull();
    expect(median([3, null, 1, 2])).toBe(2);
  });
  it("attributes a lead to a reel only when one clearly matches; tracked links carry UTM tags", () => {
    const posts = [{ id: "a", text: "cafe-website.mp4 Your café needs a website" }, { id: "b", text: "gym.mp4 Gyms lose members" }];
    expect(attribute("from the café reel", posts)).toMatchObject({ postId: "a" });
    expect(attribute("from instagram", posts).postId).toBeNull();
    expect(attribute("", posts).evidence).toBe("source unknown");
    expect(trackedLink("https://infinitywebapps.in", "cabc12345678")).toBe("https://infinitywebapps.in/?utm_source=instagram&utm_medium=reel&utm_campaign=12345678");
    expect(trackedLink("", "x")).toBeNull();
  });
});

import { hashtagBudget, numbersGrounded, isRepeatIdea, localTimeToday } from "@/lib/instagram/analytics";
describe("Instagram research guards", () => {
  it("keeps Hashtag Search within 30 unique tags per rolling 7 days", () => {
    const now = new Date("2026-12-17T10:00:00Z");
    const log = Array.from({ length: 29 }, (_, i) => ({ tag: `t${i}`, at: "2026-12-15T10:00:00Z" }));
    const b = hashtagBudget(log, now, ["#t1", "#new1", "#new2"]);
    expect(b.allowed).toEqual(["t1", "new1"]); expect(b.left).toBe(0);
    expect(hashtagBudget([{ tag: "old", at: "2026-12-01T00:00:00Z" }], now, ["a"]).used).toBe(0);
  });
  it("never lets JARVIS say a number that isn't in the evidence", () => {
    expect(numbersGrounded("Before-and-after videos are doing about 4.2 times the normal views", ["multiple 4.2"]).ok).toBe(true);
    expect(numbersGrounded("It got 50,000 views", ["views 50000"]).ok).toBe(true);
    expect(numbersGrounded("It got 90,000 views", ["views 50000"])).toEqual({ ok: false, unknown: ["90000"] });
    expect(numbersGrounded("for ₹10,000", ["₹10,000"]).ok).toBe(true);
  });
  it("doesn't repeat an idea within 30 days", () => {
    expect(isRepeatIdea("Your Instagram page is not a website", ["your instagram page is not a website and it costs you"])).toBe(true);
    expect(isRepeatIdea("Three signs your café needs online orders", ["Your Instagram page is not a website"])).toBe(false);
  });
  it("finds 5:15 PM IST today", () => {
    expect(localTimeToday(new Date("2026-12-17T06:00:00Z"), "Asia/Kolkata", "17:15").toISOString()).toBe("2026-12-17T11:45:00.000Z");
  });
});
