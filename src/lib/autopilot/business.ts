import "server-only";
import { getDb } from "@/lib/db";
import { igMedia, igProfile, resolveIgCreds } from "@/lib/ev/instagram";
import { paymentsOverview } from "@/lib/razorpay/client";
import { getRules, userTimezone } from "./service";

/** Everything the Business command page shows — all from real records; missing sources say so. */

const db = () => getDb();

export async function businessOverview(userId: string) {
  const tz = await userTimezone(userId);
  const since24 = new Date(Date.now() - 86_400_000), since30 = new Date(Date.now() - 30 * 86_400_000);
  const [rules, leads, quotes, openQuotes, accepted, robinPaid, astons, items, handledToday, totalToday, waiting, google, pay, ig] = await Promise.all([
    getRules(userId),
    db().robinLead.count({ where: { userId, createdAt: { gte: since30 } } }).catch(() => 0),
    db().robinQuotation.findMany({ where: { userId }, orderBy: { updatedAt: "desc" }, take: 5, include: { lead: { select: { businessName: true } } } }).catch(() => []),
    db().robinQuotation.findMany({ where: { userId, status: { in: ["draft", "sent"] } }, select: { total: true, status: true } }).catch(() => []),
    db().robinQuotation.count({ where: { userId, status: "accepted", acceptedAt: { gte: since30 } } }).catch(() => 0),
    db().robinPayment.count({ where: { userId, paidAt: { gte: since30 } } }).catch(() => 0),
    db().astonProject.findMany({ where: { userId }, orderBy: { updatedAt: "desc" }, take: 3, select: { id: true, name: true, client: true, state: true, stateNote: true, tasks: true, updatedAt: true } }).catch(() => []),
    db().autopilotItem.findMany({ where: { userId, status: { not: "ignored" } }, orderBy: { createdAt: "desc" }, take: 10 }),
    db().autopilotItem.count({ where: { userId, createdAt: { gte: since24 }, status: "auto_sent" } }),
    db().autopilotItem.count({ where: { userId, createdAt: { gte: since24 }, status: { not: "ignored" } } }),
    db().autopilotItem.count({ where: { userId, status: "pending" } }),
    db().integration.findUnique({ where: { userId_provider: { userId, provider: "google" } }, select: { status: true } }).catch(() => null),
    paymentsOverview(tz),
    (async () => {
      const c = await resolveIgCreds(userId).catch(() => null);
      if (!c) return null;
      try {
        const [p, media] = await Promise.all([igProfile(c) as Promise<{ username?: string; followers_count?: number; media_count?: number }>, igMedia(c, 9) as Promise<{ id: string; caption?: string; like_count?: number; comments_count?: number; permalink?: string; timestamp?: string }[]>]);
        const top = [...media].sort((a, b) => (b.like_count ?? 0) + (b.comments_count ?? 0) - (a.like_count ?? 0) - (a.comments_count ?? 0))[0];
        const eng = media.length && p.followers_count ? media.reduce((s, m) => s + (m.like_count ?? 0) + (m.comments_count ?? 0), 0) / media.length / p.followers_count * 100 : null;
        return { username: p.username ?? null, followers: p.followers_count ?? 0, posts: p.media_count ?? 0, engagement: eng, top: top ? { caption: (top.caption ?? "").slice(0, 80), likes: top.like_count ?? 0, comments: top.comments_count ?? 0, url: top.permalink ?? null } : null };
      } catch (e) { return { error: (e as Error).message } as const; }
    })(),
  ]);
  return {
    autopilot: rules,
    kpis: {
      revenueToday: pay.summary?.today ?? null, revenueYesterday: pay.summary?.yesterday ?? null,
      pipelineValue: openQuotes.reduce((s, q) => s + q.total, 0), openQuotes: openQuotes.length,
      handledToday, totalToday, waiting,
    },
    pipeline: { leads, quoted: openQuotes.filter((q) => q.status === "sent").length + accepted, accepted, paid: robinPaid },
    quotations: quotes.map((q) => ({ id: q.id, number: q.number, client: q.clientName ?? q.lead?.businessName ?? "—", total: q.total, status: q.status, sentAt: q.sentAt, updatedAt: q.updatedAt })),
    websites: astons.map((a) => {
      const tasks = Array.isArray(a.tasks) ? (a.tasks as { title?: string; status?: string }[]) : [];
      const done = tasks.filter((t) => t.status === "done").length;
      return { id: a.id, name: a.name, client: a.client, state: a.state, note: a.stateNote, progress: tasks.length ? done / tasks.length : null, tasks: tasks.slice(0, 4).map((t) => ({ title: t.title ?? "", status: t.status ?? "" })), updatedAt: a.updatedAt };
    }),
    feed: items.map((i) => ({ id: i.id, channel: i.channel, status: i.status, who: i.counterpart, text: (i.subject || i.incoming).slice(0, 90), at: i.createdAt })),
    gmailConnected: google?.status === "connected",
    payments: { connected: pay.connected, error: pay.error ?? null, mode: pay.mode, today: pay.summary?.today ?? null, series: pay.summary?.series.slice(-14) ?? [], owed: pay.owed ?? null, count30: pay.summary?.count30 ?? null },
    instagram: ig,
  };
}
