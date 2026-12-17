import "server-only";
import type { Prisma } from "@prisma/client";
import { getDb } from "@/lib/db";
import { recordActivity } from "@/lib/activity/record";
import { resolveIgCreds } from "@/lib/ev/instagram";
import { type Creds, type Metrics, accountInsights, mediaInsights } from "./graph";
import { SNAP_AGES, attribute, bestSlot, dueSnapshot, findBottleneck, funnel, heatmap, median, trackedLink, type PostNumbers } from "./analytics";
import { fmtLocal, missingSetup } from "./core";
import { getSettings } from "./service";

/**
 * Instagram Manager phase 2: insights snapshots (1h … 30d after posting), the daily account snapshot, the
 * lead log with reel attribution, and the overview the analytics view shows. Only numbers Instagram
 * returned are stored; what it doesn't return stays "not available".
 */
const db = () => getDb();
const accountKey = (userId: string) => `account:${userId}`;

/** Take every snapshot that's due (called every few minutes). One failing post never stops the rest. */
export async function snapshotDue(userId: string, now = new Date(), deps: { creds?: Creds | null; fetchImpl?: typeof fetch } = {}) {
  const ig = deps.creds !== undefined ? deps.creds : await resolveIgCreds(userId).catch(() => null);
  if (!ig) return { taken: 0, skipped: "Instagram isn't connected" };
  const c: Creds = { accessToken: ig.accessToken, businessId: ig.businessId };
  const posts = await db().igPost.findMany({ where: { userId, status: "posted", dryRun: false, mediaId: { not: null }, postedAt: { gte: new Date(now.getTime() - 46 * 86_400_000) } }, select: { id: true, mediaId: true, postedAt: true } });
  const snaps = await db().igSnapshot.findMany({ where: { userId, postId: { in: posts.map((p) => p.id) } }, select: { postId: true, age: true } });
  let taken = 0;
  for (const p of posts) {
    if (!p.mediaId || p.mediaId.startsWith("dry-run") || p.mediaId.startsWith("published-")) continue;
    const age = dueSnapshot(p.postedAt!, now, new Set(snaps.filter((s) => s.postId === p.id).map((s) => s.age)));
    if (!age) continue;
    try {
      const metrics = await mediaInsights(c, p.mediaId, deps.fetchImpl);
      await db().igSnapshot.create({ data: { userId, postId: p.id, mediaId: p.mediaId, age, takenAt: now, metrics: metrics as Prisma.InputJsonValue } }).catch(() => {}); // unique: never twice
      taken++;
    } catch { /* next time */ }
  }
  // the account, once a day
  const day = now.toISOString().slice(0, 10);
  const have = await db().igSnapshot.findUnique({ where: { postId_age: { postId: accountKey(userId), age: `day:${day}` } } });
  if (!have) {
    const m = await accountInsights(c, deps.fetchImpl).catch(() => null);
    if (m) await db().igSnapshot.create({ data: { userId, postId: accountKey(userId), mediaId: c.businessId, age: `day:${day}`, takenAt: now, metrics: m as unknown as Prisma.InputJsonValue } }).catch(() => {});
  }
  return { taken };
}

// ---- leads ------------------------------------------------------------------------------------------------
export async function logLead(userId: string, i: { name: string; phone?: string; need?: string; reel?: string; source?: string; note?: string }) {
  const posts = await db().igPost.findMany({ where: { userId, status: "posted" }, select: { id: true, fileName: true, caption: true, analysis: true }, orderBy: { postedAt: "desc" }, take: 60 });
  const a = i.reel ? attribute(i.reel, posts.map((p) => ({ id: p.id, text: `${p.fileName} ${p.caption ?? ""} ${(p.analysis as { topic?: string; summary?: string } | null)?.topic ?? ""} ${(p.analysis as { summary?: string } | null)?.summary ?? ""}` }))) : { postId: null, evidence: "source unknown" };
  const lead = await db().igLead.create({ data: { userId, name: i.name.slice(0, 120), phone: i.phone?.slice(0, 30) ?? null, need: i.need?.slice(0, 300) ?? null, source: a.postId ? "reel" : i.source ?? "unknown", postId: a.postId, evidence: a.evidence, note: i.note?.slice(0, 2000) ?? null } });
  const post = a.postId ? posts.find((p) => p.id === a.postId) : null;
  await recordActivity(userId, { category: "marketing", agent: "INSTAGRAM", action: `New lead: ${lead.name}`, result: post ? `from ${post.fileName}` : "source unknown", status: "success", importance: 3, source: "instagram-manager" }).catch(() => {});
  return { lead, reel: post?.fileName ?? null };
}
export async function updateLead(userId: string, name: string, stage: "lead" | "call_booked" | "customer" | "lost", note?: string) {
  const l = await db().igLead.findFirst({ where: { userId, name: { contains: name, mode: "insensitive" } }, orderBy: { createdAt: "desc" } });
  if (!l) return null;
  return db().igLead.update({ where: { id: l.id }, data: { stage, ...(note ? { note: `${l.note ? `${l.note}\n` : ""}${note}`.slice(0, 2000) } : {}) } });
}

// ---- the overview -----------------------------------------------------------------------------------------
const latestOf = (snaps: { age: string; metrics: unknown }[]) => {
  const order = SNAP_AGES.map(([a]) => a);
  const s = [...snaps].sort((a, b) => order.indexOf(b.age) - order.indexOf(a.age))[0];
  return s ? { age: s.age, m: s.metrics as Metrics } : null;
};
const sumNullable = (xs: (number | null | undefined)[]) => { const v = xs.filter((x): x is number => typeof x === "number"); return v.length ? v.reduce((a, b) => a + b, 0) : null; };

export async function overview(userId: string, o: { days?: number; now?: Date } = {}) {
  const now = o.now ?? new Date(), days = o.days ?? 30;
  const s = await getSettings(userId);
  const tz = s.profile.timezone;
  const since = new Date(now.getTime() - days * 86_400_000), prevSince = new Date(since.getTime() - days * 86_400_000);
  const [posts, snaps, leads, acct, queue, ideas, patterns, experiments] = await Promise.all([
    db().igPost.findMany({ where: { userId, status: "posted", dryRun: false }, orderBy: { postedAt: "desc" }, take: 200 }),
    db().igSnapshot.findMany({ where: { userId, postId: { not: accountKey(userId) } }, select: { postId: true, age: true, metrics: true, takenAt: true } }),
    db().igLead.findMany({ where: { userId, createdAt: { gte: prevSince } }, orderBy: { createdAt: "desc" } }),
    db().igSnapshot.findMany({ where: { userId, postId: accountKey(userId), takenAt: { gte: prevSince } }, orderBy: { takenAt: "asc" } }),
    db().igPost.findMany({ where: { userId, status: { in: ["inbox", "analysing", "ready", "held", "scheduled", "publishing"] } }, orderBy: [{ scheduledFor: "asc" }, { createdAt: "asc" }], take: 30 }),
    db().igIdea.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 30 }),
    db().igPattern.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 40 }),
    db().igExperiment.findMany({ where: { userId }, orderBy: { startedAt: "desc" }, take: 10 }),
  ]);
  const byPost = new Map<string, { age: string; metrics: unknown; takenAt: Date }[]>();
  for (const x of snaps) byPost.set(x.postId, [...(byPost.get(x.postId) ?? []), x]);
  const rows = posts.map((p) => {
    const list = byPost.get(p.id) ?? [];
    const latest = latestOf(list);
    const at24 = list.find((x) => x.age === "24h")?.metrics as Metrics | undefined;
    const curve = SNAP_AGES.map(([a]) => ({ age: a, views: ((list.find((x) => x.age === a)?.metrics as Metrics | undefined)?.views ?? null) as number | null }));
    const a = (p.analysis ?? {}) as { hook?: string; topic?: string; hookType?: string };
    return { id: p.id, file: p.fileName, hook: a.hook ?? (p.caption ?? "").split("\n")[0], topic: a.topic ?? null, hookType: a.hookType ?? null, postedAt: p.postedAt!, permalink: p.permalink, durationSec: p.durationSec, coverOffsetMs: p.coverOffsetMs, latest: latest?.m ?? null, latestAge: latest?.age ?? null, views24: (at24?.views ?? null) as number | null, curve, leads: leads.filter((l) => l.postId === p.id).length };
  });
  const med = median(rows.map((r) => r.latest?.views ?? null));
  const reels = rows.map((r) => ({ ...r, vsMedian: med && r.latest?.views != null ? r.latest.views / med : null }));
  const inRange = (d: Date, from: Date, to: Date) => d >= from && d < to;
  const period = (from: Date, to: Date) => {
    const ps = reels.filter((r) => inRange(r.postedAt, from, to));
    const accts = acct.filter((x) => inRange(x.takenAt, from, to)).map((x) => x.metrics as Metrics & { followers?: number | null });
    const ls = leads.filter((l) => inRange(l.createdAt, from, to));
    return {
      posts: ps.length,
      views: sumNullable(ps.map((r) => r.latest?.views ?? null)),
      reach: sumNullable(accts.map((m) => m.reach ?? null)),
      followers: accts.length ? (accts[accts.length - 1].followers ?? null) : null,
      profileVisits: sumNullable(accts.map((m) => m.profile_views ?? null)) ?? sumNullable(ps.map((r) => r.latest?.profile_visits ?? null)),
      linkTaps: sumNullable(accts.map((m) => m.profile_links_taps ?? m.website_clicks ?? null)),
      leads: ls.length, calls: ls.filter((l) => l.stage === "call_booked" || l.stage === "customer").length, customers: ls.filter((l) => l.stage === "customer").length,
    };
  };
  const cur = period(since, now), prev = period(prevSince, since);
  const dms = await db().autopilotItem.count({ where: { userId, channel: "instagram", createdAt: { gte: since } } }).catch(() => null);
  const fIn = { views: cur.views, profileVisits: cur.profileVisits, linkTaps: cur.linkTaps, dms, leads: cur.leads, callsBooked: cur.calls, customers: cur.customers };
  const nums: PostNumbers[] = reels.map((r) => ({ views: r.latest?.views ?? null, reach: r.latest?.reach ?? null, shares: r.latest?.shares ?? null, saved: r.latest?.saved ?? null, profile_visits: r.latest?.profile_visits ?? null, ig_reels_avg_watch_time: r.latest?.ig_reels_avg_watch_time ?? null, skip_rate: (r.latest as Metrics | null)?.reels_skip_rate ?? null, durationSec: r.durationSec }));
  const bn = findBottleneck(nums, fIn, posts.length);
  const next = queue.find((q) => q.status === "scheduled" && q.scheduledFor);
  const slot = bestSlot(reels.map((r) => ({ postedAt: r.postedAt, views: r.views24 })), tz);
  return {
    generatedAt: now.toISOString(), days, tz,
    settings: { mode: s.mode, dryRun: s.dryRun, stopped: s.stopped, setupMissing: missingSetup(s.profile), handle: s.profile.handle },
    nextPost: next ? { id: next.id, file: next.fileName, at: next.scheduledFor!.toISOString(), when: fmtLocal(next.scheduledFor!, tz), note: next.scheduleNote } : null,
    growth: { current: cur, previous: prev },
    funnel: funnel(fIn),
    bottleneck: bn,
    reels: reels.slice(0, 60), median: med,
    heatmap: heatmap(reels.map((r) => ({ postedAt: r.postedAt, views: r.views24 })), tz), bestSlot: slot,
    pipeline: ["inbox", "analysing", "ready", "held", "scheduled", "publishing"].map((st) => ({ status: st, items: queue.filter((q) => q.status === st).map((q) => ({ id: q.id, file: q.fileName, when: q.scheduledFor ? fmtLocal(q.scheduledFor, tz) : null, hold: q.holdReason, link: trackedLink(s.profile.website, q.id) })) })),
    leads: leads.filter((l) => l.createdAt >= since).map((l) => ({ id: l.id, name: l.name, need: l.need, stage: l.stage, reel: reels.find((r) => r.id === l.postId)?.file ?? null, evidence: l.evidence, at: l.createdAt.toISOString() })),
    ideas: ideas.map((i) => ({ id: i.id, day: i.day, hook: i.hook, script: i.script, shots: i.shots, onScreen: i.onScreen, caption: i.caption, cta: i.cta, evidence: i.evidence, effort: i.effort, leadPotential: i.leadPotential, confidence: i.confidence, status: i.status })),
    trends: patterns.map((p) => ({ id: p.id, source: p.sourceKind, account: p.account, url: p.sourceUrl, hookType: p.hookType, structure: p.hookStructure, topic: p.topic, label: p.label, multiple: p.multiple, why: p.why, basis: p.basis, at: p.createdAt.toISOString() })),
    experiments: experiments.map((e) => ({ id: e.id, bottleneck: e.bottleneck, hypothesis: e.hypothesis, change: e.change, measure: e.measure, status: e.status, result: e.result, startedAt: e.startedAt.toISOString() })),
    sample: false,
  };
}
export type Overview = Awaited<ReturnType<typeof overview>>;
