import "server-only";
import { z } from "zod";
import type { ToolDefinition } from "./types";
import { ToolError } from "./types";
import { getDb } from "@/lib/db";
import { completeWithFallback } from "@/lib/ai/complete";
import { getLiveBrain } from "@/lib/ai/brain";
import { agentConfigs } from "@/lib/ai/agent";
import { SCRIPT_SYSTEM, parseScript, toNote } from "@/lib/scripts/rules";

/** Write a Reel or calling script and open it in the teleprompter (saved in Notes, tagged "script"). */
const schema = z.object({
  kind: z.enum(["reel", "call"]).describe("reel = video to camera; call = phone-call script."),
  topic: z.string().min(2).max(400).describe("What it's about — for a call: who you're calling (business type, name, what you offer them)."),
  length: z.string().max(40).optional().describe("e.g. '30 seconds', '60 seconds' (reels)."),
  open: z.boolean().optional().describe("Open it in the teleprompter (default true)."),
});
export const scriptWriteTool: ToolDefinition<z.infer<typeof schema>> = {
  name: "script_write",
  description:
    "Write a script and open it in the teleprompter: 'write me a reel script about why cafés need websites', 'give me a 30-second founder video script', 'prepare a calling script for gyms', 'calling script for Brew Bros café'. " +
    "Reel scripts come with a caption; calling scripts have opener, discovery questions, pitch, objections and the close. Saved in Notes (tagged script). Tell the user the title and that it's on the teleprompter.",
  schema,
  inputSchema: { type: "object", properties: { kind: { type: "string", enum: ["reel", "call"] }, topic: { type: "string" }, length: { type: "string" }, open: { type: "boolean" } }, required: ["kind", "topic"] },
  agentScope: "jarvis",
  activityLabel: "Writing a script",
  async execute(i, ctx) {
    const pick = agentConfigs("ev", await getLiveBrain(ctx.userId).catch(() => null));
    if (!pick.configs.length) throw new ToolError(pick.missing ?? "No AI brain is available to write the script.");
    const raw = await completeWithFallback(pick.configs, SCRIPT_SYSTEM[i.kind], `${i.kind === "call" ? "Calling" : "Topic"}: ${i.topic}${i.length ? `\nLength: ${i.length}` : ""}`, { maxTokens: 2500, timeoutMs: 90_000 });
    const s = parseScript(raw, i.kind);
    const note = await getDb().note.create({ data: { userId: ctx.userId, title: `${i.kind === "call" ? "Calling script" : "Reel script"}: ${s.title}`.slice(0, 200), content: toNote(s.sections), tags: ["script", i.kind] } });
    return {
      data: { title: s.title, sections: s.sections.map((x) => x.title), ...(i.open === false ? {} : { navigate: `/dashboard/teleprompter?script=${note.id}` }) },
      summary: `${i.kind === "call" ? "Calling" : "Reel"} script ready: ${s.title}.`,
    };
  },
};

const openSchema = z.object({ kind: z.enum(["reel", "call", "any"]).optional(), which: z.string().max(120).optional().describe("Words from its title; default the latest.") });
export const scriptOpenTool: ToolDefinition<z.infer<typeof openSchema>> = {
  name: "script_open",
  description: "Open a script you saved in the teleprompter: 'open my calling script', 'pull up the gym calling script', 'open the last reel script on the teleprompter'.",
  schema: openSchema,
  inputSchema: { type: "object", properties: { kind: { type: "string", enum: ["reel", "call", "any"] }, which: { type: "string" } } },
  agentScope: "jarvis",
  activityLabel: "Opening a script",
  async execute(i, ctx) {
    const tags = i.kind && i.kind !== "any" ? [i.kind] : ["script"];
    const want = ["script", ...tags.filter((t) => t !== "script")];
    // tags are a JSON list on D1: match every tag here
    const notes = (await getDb().note.findMany({ where: { userId: ctx.userId }, orderBy: { updatedAt: "desc" }, take: 300, select: { id: true, title: true, tags: true } })).filter((n) => want.every((t) => n.tags.includes(t))).slice(0, 20);
    const w = (i.which ?? "").toLowerCase();
    const n = w ? notes.find((x) => x.title.toLowerCase().includes(w)) : notes[0];
    if (!n) throw new ToolError(notes.length ? `Which one? ${notes.slice(0, 6).map((x) => x.title).join("; ")}` : "No saved scripts yet — ask me to write one.");
    return { data: { title: n.title, navigate: `/dashboard/teleprompter?script=${n.id}` }, summary: `Opening ${n.title}.` };
  },
};
