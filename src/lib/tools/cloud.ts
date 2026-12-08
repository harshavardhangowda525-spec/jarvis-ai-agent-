import { z } from "zod";
import type { ToolDefinition } from "./types";
import { ToolError } from "./types";

const schema = z.object({
  goal: z.string().trim().min(3).max(2000).describe("The whole task in plain words, with every detail the browser needs (sites, names, what to collect or fill in, what to report back)."),
});

/**
 * JARVIS's own cloud PC (a browser in the cloud, driven by an AI agent).
 * JARVIS stays the chief: it decides whether a job goes to the cloud PC,
 * the user's laptop (computer_task) or one of the agents (delegate_task).
 */
export const cloudBrowserTool: ToolDefinition<z.infer<typeof schema>> = {
  name: "cloud_browser_task",
  description:
    "Do a web task on JARVIS's OWN CLOUD PC (a browser in the cloud, always on — works even when the laptop is off, and the user's laptop stays free). " +
    "Use for public-web work: research and compare, look things up on websites, collect details from listings, fill public forms, check a site, read pages. " +
    "Prefer computer_task (the user's laptop) instead when the task needs the user's own logins, saved passwords, Chrome extensions or desktop apps. " +
    "It starts at once and keeps running; the user can watch it live from the phone. It never pays, never types passwords or OTPs, and never sends or posts on the user's behalf.",
  schema,
  inputSchema: { type: "object", properties: { goal: { type: "string", description: "The full task, with all the details the browser needs." } }, required: ["goal"] },
  agentScope: "jarvis",
  activityLabel: "Working on the cloud PC",
  async execute({ goal }) {
    const { startCloudTask, cloudBrowserAvailable, CloudBrowserError } = await import("@/lib/cloud/hyperbrowser");
    if (!cloudBrowserAvailable()) throw new ToolError("The cloud PC isn't set up yet (HYPERBROWSER_API_KEY is missing). I can do it on your laptop instead.");
    const safeGoal = `${goal}\n\nRules: never pay or buy, never enter passwords or one-time codes, never send messages or post anything; if a step needs that, stop and say so. Finish with a short plain-English summary of what you found or did.`;
    try {
      const t = await startCloudTask(safeGoal);
      return {
        data: { cloudTaskId: t.id, liveUrl: t.liveUrl, status: t.status, note: "Started on JARVIS's cloud PC. It keeps working in the background; the user can watch it live in the phone app (Computers → Cloud PC). Tell the user it has started — don't wait for the result." },
        summary: "Working on the cloud PC.",
      };
    } catch (e) {
      if (e instanceof CloudBrowserError) throw new ToolError(e.message);
      throw e;
    }
  },
};
