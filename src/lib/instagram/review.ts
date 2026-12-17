import "server-only";
import type { Prisma } from "@prisma/client";
import { getDb } from "@/lib/db";
import { recordActivity } from "@/lib/activity/record";
import { raise, getProactive, markRun } from "@/lib/proactive/store";
import { localDay, localMinutes, localWeekday, mayDo } from "@/lib/proactive/policy";
import { localTimeToday, median } from "./analytics";
import { overview, snapshotDue } from "./insights";
import { dailyResearch } from "./trends";
import { getSettings } from "./service";

/**
 * Instagram Manager phase 4: one experiment at a time, the Sunday weekly review, the "a post is taking off"
 * alert (at most one interruption a day outside the 5 PM window), and the schedule that runs it all.
 */
const db = () => getDb();

export async function currentExperiment(userId: string) {
  return db().igExperiment.findFirst({ where: { userId, status: "running" }, orderBy: { startedAt: "desc" } });
}
/** Start the experiment for today's bottleneck (never two at once). */
export async function startExperiment(userId: string) {
  const running = await currentExperiment(userId);
  if (running) return { experiment: running, started: false, say: `There's already an experiment running: ${running.change} — measuring ${running.measure}. Want me to end it first?` };
  const o = await overview(userId);
  const b = o.bottleneck.top;
  if (!b) return { experiment: null, started: false, say: "I don't see a clear bottleneck yet, so there's nothing to test. I'll keep watching." };
  const e = await db().igExperiment.create({ data: { userId, bottleneck: b.stage, hypothesis: `If we fix ${b.title.toLowerCase()} (${b.action}), then ${b.measure}.`, change: b.test, measure: b.measure, baseline: o.bottleneck.checks as unknown as Prisma.InputJsonValue } });
  await recordActivity(userId, { category: "marketing", agent: "INSTAGRAM", action: `Experiment started: ${b.title}`, result: e.hypothesis, status: "info", importance: 3, source: "instagram-manager" }).catch(() => {});
  return { experiment: e, started: true, say: `Experiment started. Hypothesis: ${e.hypothesis} Test: ${e.change}` };
}
export async function endExperiment(userId: string, result: string, abandoned = false) {
  const e = await currentExperiment(userId);
  if (!e) return null;
  return db().igExperiment.update({ where: { id: e.id }, data: { status: abandoned ? "abandoned" : "done", result: result.slice(0, 2000), endedAt: new Date() } });
}

/** Sunday evening: what worked, what didn't, the biggest bottleneck, three actions — from stored numbers only. */
export async function weeklyReview(userId: string, now = new Date()) {
  const s = await getSettings(userId);
  const o = await overview(userId, { days: 7, now });
  const week = o.reels.filter((r) => now.getTime() - r.postedAt.getTime() < 7 * 86_400_000);
  const ranked = week.filter((r) => r.vsMedian != null).sort((a, b) => b.vsMedian! - a.vsMedian!);
  const x = (v: number | null) => (v == null ? "not available" : `${v.toFixed(1)}× your median`);
  const worked = ranked[0] ? `"${ranked[0].hook}" — ${x(ranked[0].vsMedian)}${ranked[0].leads ? `, ${ranked[0].leads} lead(s)` : ""}` : week.length ? "no numbers yet for this week's posts" : "nothing was posted this week";
  const didnt = ranked.length > 1 ? `"${ranked[ranked.length - 1].hook}" — ${x(ranked[ranked.length - 1].vsMedian)}` : "not enough posts to compare";
  const b = o.bottleneck.top;
  const exp = await currentExperiment(userId);
  const idea = o.ideas.find((i) => i.status === "saved") ?? o.ideas.find((i) => i.status === "new");
  const actions = [
    b ? `${b.title}: ${b.action}` : "Keep posting on schedule — there isn't a clear bottleneck yet.",
    exp ? `Keep the experiment going (${exp.change}) and check ${exp.measure}.` : b ? `Run one test: ${b.test}` : "Drop at least 3 videos in the Inbox so there's data to learn from.",
    idea ? `Shoot "${idea.hook}".` : "Add 10 competitor accounts so the trend research has material.",
  ];
  const g = o.growth.current, p = o.growth.previous;
  const delta = (a: number | null, b2: number | null) => (a == null ? "not available" : b2 == null || b2 === 0 ? `${a}` : `${a} (${a >= b2 ? "+" : ""}${Math.round(((a - b2) / b2) * 100)}% vs last week)`);
  const body = [
    `Posts: ${g.posts}. Views: ${delta(g.views, p.views)}. Leads: ${delta(g.leads, p.leads)}. Calls booked: ${g.calls}.`,
    `What worked: ${worked}.`, `What didn't: ${didnt}.`,
    `Biggest bottleneck: ${b ? `${b.title} (${b.confidence}) — ${b.evidence[0]}` : "none clear yet"}.`,
    `Next week:\n1. ${actions[0]}\n2. ${actions[1]}\n3. ${actions[2]}`,
  ].join("\n");
  const day = localDay(s.profile.timezone, now);
  await raise(userId, {
    key: `ig_week:${day}`, kind: "instagram", priority: 3, title: "Instagram weekly review", body,
    spoken: `Boss, your Instagram week in short. What worked: ${worked}. The biggest thing holding growth back: ${b ? b.title.toLowerCase() : "nothing clear yet"}. My top action for next week: ${actions[0]} The full review is on the Instagram page.`,
    data: { worked, didnt, bottleneck: b, actions }, speakAfter: localTimeToday(now, s.profile.timezone, "19:00"), speakBy: localTimeToday(now, s.profile.timezone, "21:00"),
  });
  return { body, actions };
}

/** A new post doing ≥3× your median at the same age → one heads-up (max one such interruption a day). */
async function takingOff(userId: string, now: Date) {
  const s = await getSettings(userId);
  const fresh = await db().igSnapshot.findMany({ where: { userId, age: { in: ["1h", "6h"] }, takenAt: { gte: new Date(now.getTime() - 20 * 60_000) } } });
  for (const snap of fresh) {
    const same = await db().igSnapshot.findMany({ where: { userId, age: snap.age, postId: { not: snap.postId } }, select: { metrics: true }, take: 60 });
    const med = median(same.map((x) => ((x.metrics ?? {}) as { views?: number | null }).views ?? null));
    const v = ((snap.metrics ?? {}) as { views?: number | null }).views ?? null;
    if (med && v != null && same.length >= 5 && v >= 3 * med) {
      const post = await db().igPost.findUnique({ where: { id: snap.postId }, select: { fileName: true, permalink: true } });
      await raise(userId, { key: `ig_urgent:${localDay(s.profile.timezone, now)}`, kind: "instagram", priority: 4, title: `${post?.fileName ?? "A reel"} is taking off`, body: `${v} views at ${snap.age} — ${(v / med).toFixed(1)}× your usual ${Math.round(med)} at that age. ${post?.permalink ?? ""}`, spoken: `Boss, your reel ${post?.fileName ?? ""} is taking off: ${v} views in ${snap.age === "1h" ? "the first hour" : "six hours"}, about ${Math.round(v / med)} times your usual. Good moment to reply to comments and DMs.`, speakBy: new Date(now.getTime() + 3 * 3600_000) });
    }
  }
}

/** The Instagram schedule (called every few minutes by the background cycle). Checkpointed: each step once per day. */
export async function instagramCycle(userId: string, now = new Date()) {
  const ps = await getProactive(userId);
  const s = await getSettings(userId);
  const tz = s.profile.timezone, day = localDay(tz, now), mins = localMinutes(tz, now);
  const done: string[] = [];
  const snaps = await snapshotDue(userId, now).catch(() => ({ taken: 0 }));
  if (snaps.taken) { done.push(`snapshots ${snaps.taken}`); await takingOff(userId, now).catch(() => {}); }
  if (!mayDo(ps, "instagram", 2).ok) return { done, skipped: "paused or set to observe" };
  if (mins >= 16 * 60 && mins < 17 * 60 + 45 && !ps.lastRuns[`ig_research:${day}`]) {
    await markRun(userId, `ig_research:${day}`, now); // checkpoint first: a crash never runs it twice
    const r = await dailyResearch(userId, now).catch((e) => ({ error: (e as Error).message }));
    done.push(`research ${JSON.stringify(r).slice(0, 120)}`);
  }
  if (localWeekday(tz, now) === "Sun" && mins >= 18 * 60 + 30 && !ps.lastRuns[`ig_week:${day}`]) {
    await markRun(userId, `ig_week:${day}`, now);
    await weeklyReview(userId, now).catch(() => null);
    done.push("weekly review");
  }
  return { done };
}
