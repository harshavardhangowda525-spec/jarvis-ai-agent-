import "server-only";
import { z } from "zod";
import type { ToolDefinition } from "./types";
import { ToolError } from "./types";
import { contentDir, contentQueue, saveQueue } from "@/lib/content/service";

/** The founder-video queue: what's going to Instagram when, with which caption — and changing it. */
const schema = z.object({
  action: z.enum(["list", "caption", "time", "cancel", "now"]),
  which: z.string().max(120).optional().describe("Which video: its number in the list, or words from its title. Default: the next one."),
  caption: z.string().max(2200).optional().describe("action=caption: the new caption (the user's words)."),
  at: z.string().max(40).optional().describe("action=time: new date/time in ISO 8601 with +05:30."),
});
export const instagramQueueTool: ToolDefinition<z.infer<typeof schema>> = {
  name: "instagram_queue",
  description:
    "The founder videos JARVIS posts to Instagram by itself (videos named '… founder video …' in the content folder → transcribed → caption written → posted as a Reel at 5 PM, one a day). " +
    "list = what's queued / posted (read the next one's time and caption); caption = replace a caption; time = move it; cancel = don't post it; now = post it at the next check. Change only what the user asked.",
  schema,
  inputSchema: { type: "object", properties: { action: { type: "string", enum: ["list", "caption", "time", "cancel", "now"] }, which: { type: "string" }, caption: { type: "string" }, at: { type: "string" } }, required: ["action"] },
  agentScope: "jarvis",
  activityLabel: "Checking the Instagram queue",
  async execute(i, ctx) {
    let items = await contentQueue(ctx.userId);
    const open = items.filter((x) => x.status === "scheduled" || x.status === "failed").sort((a, b) => a.postAt.localeCompare(b.postAt));
    const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
    if (i.action === "list") {
      return { data: { folder: contentDir(), queued: open.map((x, n) => ({ n: n + 1, title: x.title || x.name, posts: when(x.postAt), status: x.status, error: x.error ?? null, caption: x.caption })),
        recent: items.filter((x) => x.status === "posted").slice(-3).map((x) => ({ title: x.title || x.name, posted: when(x.postAt) })) },
        summary: open.length ? `${open.length} queued — next ${when(open[0].postAt)}.` : "Nothing queued." };
    }
    const w = (i.which ?? "").trim().toLowerCase();
    const t = !w ? open[0] : /^\d+$/.test(w) ? open[Number(w) - 1] : open.find((x) => (x.title || x.name).toLowerCase().includes(w));
    if (!t) throw new ToolError(open.length ? `Which one? ${open.map((x, n) => `${n + 1}. ${x.title || x.name}`).join(", ")}` : "Nothing is queued for Instagram.");
    const patch: Record<string, unknown> =
      i.action === "caption" ? (i.caption ? { caption: i.caption } : (() => { throw new ToolError("What should the new caption say?"); })())
      : i.action === "time" ? (i.at && !Number.isNaN(Date.parse(i.at)) ? { postAt: new Date(i.at).toISOString(), status: "scheduled" } : (() => { throw new ToolError("When should it go out?"); })())
      : i.action === "cancel" ? { status: "cancelled" } : { postAt: new Date().toISOString(), status: "scheduled" };
    items = items.map((x) => (x.id === t.id ? { ...x, ...patch, error: undefined } : x));
    await saveQueue(ctx.userId, items);
    return { data: { title: t.title || t.name, ...patch }, summary: i.action === "cancel" ? `Won't post ${t.title || t.name}.` : i.action === "now" ? `Posting ${t.title || t.name} within a minute.` : "Updated." };
  },
};
