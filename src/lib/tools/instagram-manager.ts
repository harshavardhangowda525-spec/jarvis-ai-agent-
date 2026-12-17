import "server-only";
import { z } from "zod";
import type { ToolDefinition } from "./types";
import { ToolError } from "./types";
import { missingSetup } from "@/lib/instagram/core";
import { approve, cancelNext, changeCaption, queue, requestIntake, retry, setMode } from "@/lib/instagram/service";
import { logLead, overview, updateLead } from "@/lib/instagram/insights";
import { breakdown, generateIdeas, ideaAction } from "@/lib/instagram/trends";
import { endExperiment, startExperiment, weeklyReview } from "@/lib/instagram/review";

/**
 * JARVIS's Instagram Manager by voice: the reel queue and posting controls, how Instagram is doing, the
 * bottleneck, trends and ideas (and your replies to them), the swipe file, the lead log, experiments.
 * Posting uses only the official Instagram API. Never invents numbers.
 */
const ACTIONS = ["queue", "cancel_next", "change_caption", "approve", "retry", "review_mode", "autopilot", "stop_all", "resume", "dry_run", "post_file", "setup",
  "stats", "bottleneck", "trending", "idea", "idea_reply", "breakdown", "log_lead", "update_lead", "start_experiment", "end_experiment", "weekly_review"] as const;
const schema = z.object({
  action: z.enum(ACTIONS),
  id: z.string().max(40).optional().describe("A post or idea id, when the user means a specific one; omit for the latest."),
  text: z.string().max(2200).optional().describe("change_caption: the full new caption. end_experiment: the result."),
  when: z.string().max(40).optional().describe("approve / post_file: ISO time the user asked for, if any ('tomorrow evening' → a concrete time)."),
  on: z.boolean().optional().describe("dry_run: true / false."),
  path: z.string().max(500).optional().describe("post_file: the video's full path on the laptop."),
  reply: z.enum(["save", "skip", "another", "shorter", "why", "remind", "production", "posted"]).optional().describe("idea_reply: what the user said about the idea."),
  url: z.string().max(500).optional().describe("breakdown: the reel link."),
  note: z.string().max(1000).optional().describe("breakdown: what the user liked about it."),
  lead: z.object({ name: z.string().min(1).max(120), phone: z.string().max(30).optional(), need: z.string().max(300).optional(), reel: z.string().max(200).optional().describe("which reel they came from, in the user's words"), stage: z.enum(["lead", "call_booked", "customer", "lost"]).optional() }).optional(),
  profile: z.object({ handle: z.string().max(60).optional(), website: z.string().max(200).optional(), whatsapp: z.string().max(30).optional(), bookingLink: z.string().max(200).optional(), price: z.string().max(80).optional(), offer: z.string().max(200).optional(), customers: z.string().max(200).optional(), languages: z.array(z.string().max(30)).max(5).optional(), brandColours: z.array(z.string().max(20)).max(6).optional(), competitors: z.array(z.string().max(40)).max(20).optional(), hashtags: z.array(z.string().max(40)).max(30).optional() }).optional().describe("setup: only the facts the user actually said."),
});
const run = async <T>(f: () => Promise<T>) => { try { return await f(); } catch (e) { throw new ToolError((e as Error).message); } };

export const instagramManagerTool: ToolDefinition<z.infer<typeof schema>> = {
  name: "instagram_manager",
  agentScope: "jarvis",
  activityLabel: "Instagram Manager",
  description: "The user's Instagram Reels manager. POSTING: queue ('what's in the queue'), cancel_next, change_caption, approve ('post it at 7'), retry, review_mode, autopilot, stop_all (KILL SWITCH), resume, dry_run, post_file ('post this' + path; 'post this tomorrow evening' + when), setup (business facts the user said). RESULTS: stats ('how is Instagram doing'), bottleneck ('what's my bottleneck'), weekly_review. IDEAS: trending ('what's trending'), idea ('give me an idea'), idea_reply (save / skip / another / shorter / why / remind tomorrow), breakdown ('break down this reel' + url + note). LEADS: log_lead ('new lead from the café reel, Ravi, wants a website'), update_lead (stage). TESTS: start_experiment, end_experiment. Videos dropped in Jarvis\\Instagram\\Inbox are picked up automatically. Never invent numbers, clients or results; missing data is 'not available'. Ask before deleting anything live.",
  schema,
  inputSchema: { type: "object", properties: { action: { type: "string", enum: [...ACTIONS] }, id: { type: "string" }, text: { type: "string" }, when: { type: "string" }, on: { type: "boolean" }, path: { type: "string" }, reply: { type: "string", enum: ["save", "skip", "another", "shorter", "why", "remind", "production", "posted"] }, url: { type: "string" }, note: { type: "string" }, lead: { type: "object", properties: { name: { type: "string" }, phone: { type: "string" }, need: { type: "string" }, reel: { type: "string" }, stage: { type: "string", enum: ["lead", "call_booked", "customer", "lost"] } }, required: ["name"] }, profile: { type: "object" } }, required: ["action"] },
  async execute(i, ctx) {
    const u = ctx.userId;
    switch (i.action) {
      case "queue": { const q = await queue(u); return { data: q, summary: `${q.posts.length} reel(s) in the queue` }; }
      case "cancel_next": { const p = await run(() => cancelNext(u, i.id)); return { data: p ? { cancelled: p.fileName } : { cancelled: null, note: "nothing waiting" } }; }
      case "change_caption": { if (!i.text) throw new ToolError("Give me the full new caption."); const p = await run(() => changeCaption(u, i.text!, i.id)); return { data: p ? { updated: p.fileName, caption: p.caption } : { updated: null } }; }
      case "approve": { const r = await run(() => approve(u, i.id, i.when)); return { data: r ? { scheduled: r.post.fileName, when: r.when } : { scheduled: null, note: "nothing waiting for approval" } }; }
      case "retry": { const p = await run(() => retry(u, i.id)); return { data: p ? { retrying: p.fileName, in: "10 minutes" } : { retrying: null } }; }
      case "review_mode": await setMode(u, { mode: "review" }); return { data: { mode: "review — every reel waits for your approval" } };
      case "autopilot": await setMode(u, { mode: "autopilot", stopped: false }); return { data: { mode: "autopilot — reels post by themselves at the chosen time" } };
      case "stop_all": await setMode(u, { stopped: true }); return { data: { stopped: true, note: "Nothing will be published until you say resume." } };
      case "resume": await setMode(u, { stopped: false }); return { data: { stopped: false } };
      case "dry_run": await setMode(u, { dryRun: i.on ?? true }); return { data: { dryRun: i.on ?? true } };
      case "post_file": { if (!i.path) throw new ToolError("Which video? Give me its path, or drop it in Jarvis\\Instagram\\Inbox."); await requestIntake(u, i.path); return { data: { queued: i.path, note: "The laptop picks it up within a minute and I'll tell you the time." } }; }
      case "setup": { const s = await setMode(u, { profile: i.profile ?? {} }); return { data: { profile: s.profile, stillMissing: missingSetup(s.profile) } }; }
      case "stats": {
        const o = await overview(u, { days: 7 });
        const c = o.growth.current, p = o.growth.previous;
        const na = (v: number | null) => (v == null ? "not available" : v);
        return { data: { lastSevenDays: { posts: c.posts, views: na(c.views), reach: na(c.reach), followers: na(c.followers), profileVisits: na(c.profileVisits), leads: c.leads, callsBooked: c.calls }, previousSevenDays: { posts: p.posts, views: na(p.views), leads: p.leads }, best: o.reels.filter((r) => r.vsMedian != null).sort((a, b) => b.vsMedian! - a.vsMedian!)[0] ?? null, nextPost: o.nextPost, mode: o.settings } };
      }
      case "bottleneck": { const o = await overview(u); return { data: { bottleneck: o.bottleneck.top ?? "no clear bottleneck yet", checks: o.bottleneck.checks, funnel: o.funnel } }; }
      case "weekly_review": { const r = await weeklyReview(u); return { data: { review: r.body } }; }
      case "trending": { const o = await overview(u); return { data: { patterns: o.trends.slice(0, 8), note: "Labels: Confirmed = measured, Likely = several posts share it, Guess = inference." } }; }
      case "idea": {
        const o = await overview(u);
        const fresh = o.ideas.find((x) => x.status === "new");
        if (fresh) return { data: { idea: fresh } };
        const r = await generateIdeas(u);
        return { data: r.ideas.length ? { idea: r.ideas[0], spoken: r.spoken } : { idea: null, note: r.spoken } };
      }
      case "idea_reply": { if (!i.reply) throw new ToolError("Save, skip, another, shorter, why, or remind?"); return { data: await ideaAction(u, i.reply, i.id) }; }
      case "breakdown": { if (!i.url && !i.note) throw new ToolError("Give me the reel link and what you liked about it."); const p = await breakdown(u, { url: i.url, note: i.note }); return { data: { pattern: p, note: "I can't open Instagram links, so this is from your note only." } }; }
      case "log_lead": { if (!i.lead) throw new ToolError("Who's the lead?"); const r = await logLead(u, i.lead); return { data: { logged: r.lead.name, fromReel: r.reel ?? "source unknown" } }; }
      case "update_lead": { if (!i.lead?.stage) throw new ToolError("What stage? lead, call booked, customer or lost."); const l = await updateLead(u, i.lead.name, i.lead.stage, i.note); return { data: l ? { updated: l.name, stage: l.stage } : { updated: null, note: "No Instagram lead by that name." } }; }
      case "start_experiment": return { data: await startExperiment(u) };
      case "end_experiment": { const e = await endExperiment(u, i.text ?? "ended by you"); return { data: e ? { ended: e.hypothesis } : { ended: null, note: "No experiment is running." } }; }
    }
  },
};
