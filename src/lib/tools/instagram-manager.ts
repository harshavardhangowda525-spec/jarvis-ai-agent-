import "server-only";
import { z } from "zod";
import type { ToolDefinition } from "./types";
import { ToolError } from "./types";
import { missingSetup } from "@/lib/instagram/core";
import { approve, cancelNext, changeCaption, getSettings, queue, requestIntake, retry, setMode } from "@/lib/instagram/service";

/**
 * JARVIS's Instagram Manager by voice: the reel queue, cancel / change / approve / retry, review mode,
 * the kill switch and dry run. Videos come in from the laptop's Instagram inbox folder; posting uses
 * only the official Instagram API.
 */
const schema = z.object({
  action: z.enum(["queue", "cancel_next", "change_caption", "approve", "retry", "review_mode", "autopilot", "stop_all", "resume", "dry_run", "post_file", "setup"]),
  id: z.string().max(40).optional().describe("A post id from queue, when the user means a specific one; omit for the next one."),
  text: z.string().max(2200).optional().describe("change_caption: the full new caption."),
  when: z.string().max(40).optional().describe("approve: ISO time the user asked for, if any."),
  on: z.boolean().optional().describe("dry_run: true / false."),
  path: z.string().max(500).optional().describe("post_file: the video's full path on the laptop."),
  profile: z.object({ price: z.string().max(80).optional(), offer: z.string().max(200).optional(), customers: z.string().max(200).optional(), whatsapp: z.string().max(30).optional(), bookingLink: z.string().max(200).optional(), hashtags: z.array(z.string().max(40)).max(30).optional(), knownClients: z.array(z.string().max(80)).max(50).optional() }).optional().describe("setup: only the facts the user actually said."),
});
const run = async <T>(f: () => Promise<T>) => { try { return await f(); } catch (e) { throw new ToolError((e as Error).message); } };

export const instagramManagerTool: ToolDefinition<z.infer<typeof schema>> = {
  name: "instagram_manager",
  agentScope: "jarvis",
  activityLabel: "Instagram Manager",
  description: "The user's Instagram Reels manager. queue: what's scheduled/held/posted. cancel_next ('cancel it'), change_caption (full new text), approve ('approve / post it at 7'), retry (a failed post), review_mode (every reel waits for approval), autopilot (posts by itself again), stop_all (KILL SWITCH: nothing is published), resume, dry_run on/off, post_file (a video path on the laptop), setup (business facts the user stated). Videos dropped into Jarvis\\Instagram\\Inbox are picked up automatically. Never invent prices, clients or results.",
  schema,
  inputSchema: { type: "object", properties: { action: { type: "string", enum: ["queue", "cancel_next", "change_caption", "approve", "retry", "review_mode", "autopilot", "stop_all", "resume", "dry_run", "post_file", "setup"] }, id: { type: "string" }, text: { type: "string" }, when: { type: "string" }, on: { type: "boolean" }, path: { type: "string" }, profile: { type: "object" } }, required: ["action"] },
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
    }
    void (await getSettings(u));
    throw new ToolError("Unknown action.");
  },
};
