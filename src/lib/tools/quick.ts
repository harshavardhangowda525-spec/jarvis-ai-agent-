import "server-only";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { z } from "zod";
import type { ToolDefinition } from "./types";
import { ToolError } from "./types";
import { firstVideoId, googleUrl, scoreFile, youtubeSearchUrl } from "@/lib/quick/rules";

/**
 * Instant actions — no screen reading: Google search, YouTube (plays the top video), and opening a file
 * or folder on the laptop by name. Use these instead of computer_task whenever they fit.
 */
const schema = z.object({
  action: z.enum(["google", "youtube", "file"]),
  query: z.string().min(1).max(300).describe("What to search / play / which file (words from its name)."),
});
const DIRS = ["Desktop", "Documents", "Downloads", "Videos", "Pictures", "Music", "OneDrive\\Desktop", "OneDrive\\Documents"];
function findFile(query: string): string | null {
  let best: { p: string; s: number; t: number } | null = null;
  const walk = (dir: string, depth: number) => {
    let entries: fs.Dirent[] = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name.startsWith(".") || e.name === "node_modules") continue;
      const p = path.join(dir, e.name);
      const s = scoreFile(e.name, query);
      if (s > 0) { const t = (() => { try { return fs.statSync(p).mtimeMs; } catch { return 0; } })(); if (!best || s > best.s || (s === best.s && t > best.t)) best = { p, s, t }; }
      if (e.isDirectory() && depth < 3) walk(p, depth + 1);
    }
  };
  for (const d of DIRS) walk(path.join(os.homedir(), d), 0);
  const b = best as { p: string; s: number } | null;
  return b && b.s >= 0.5 ? b.p : null;
}

export const quickOpenTool: ToolDefinition<z.infer<typeof schema>> = {
  name: "quick_open",
  description:
    "INSTANT actions on the laptop, no screen reading (use these, not computer_task): google = search the web in Chrome/Edge ('search for best cafés in Indiranagar'); youtube = play the top YouTube video for it ('play lofi beats on YouTube', 'open YouTube video on Next.js'); file = open a file or folder on the laptop by name ('open the Muscle House invoice', 'open my Downloads folder'). " +
    "Music on Spotify → spotify; email → gmail; WhatsApp → whatsapp_send; CRM → crm_* / compass; apps → open_app; websites → open_link.",
  schema,
  inputSchema: { type: "object", properties: { action: { type: "string", enum: ["google", "youtube", "file"] }, query: { type: "string" } }, required: ["action", "query"] },
  agentScope: "jarvis",
  activityLabel: "Opening",
  async execute(i) {
    if (i.action === "google") return { data: { openUrl: googleUrl(i.query), label: `Google: ${i.query}` }, summary: `Searching for ${i.query}.` };
    if (i.action === "youtube") {
      let url = youtubeSearchUrl(i.query);
      try {
        const r = await fetch(url, { headers: { "Accept-Language": "en" }, signal: AbortSignal.timeout(6000) });
        const id = firstVideoId(await r.text());
        if (id) url = `https://www.youtube.com/watch?v=${id}&autoplay=1`;
      } catch { /* the results page is fine */ }
      return { data: { openUrl: url, label: `YouTube: ${i.query}` }, summary: `Playing ${i.query} on YouTube.` };
    }
    if (process.env.VERCEL) throw new ToolError("Files open only from JARVIS on your laptop.");
    const p = /^(downloads|desktop|documents|videos|pictures|music)( folder)?$/i.test(i.query.trim()) ? path.join(os.homedir(), i.query.trim().split(" ")[0].replace(/^./, (c) => c.toUpperCase())) : findFile(i.query);
    if (!p) throw new ToolError(`I couldn't find a file or folder matching "${i.query}" in Desktop, Documents, Downloads, Videos, Pictures or Music.`);
    if (process.platform === "win32") spawn("cmd.exe", ["/c", "start", "", p], { detached: true, stdio: "ignore", windowsHide: true }).unref();
    else spawn(process.platform === "darwin" ? "open" : "xdg-open", [p], { detached: true, stdio: "ignore" }).unref();
    return { data: { opened: path.basename(p), where: path.dirname(p) }, summary: `Opened ${path.basename(p)}.` };
  },
};
