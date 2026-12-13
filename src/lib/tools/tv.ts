import "server-only";
import { z } from "zod";
import type { ToolDefinition } from "./types";
import { ToolError } from "./types";
import { tvCommands, tvAddress, TV_APPS, type TvAction } from "@/lib/tv/rules";
import { firstVideoId, youtubeSearchUrl } from "@/lib/quick/rules";

/** The user's TV (OnePlus / Android TV), controlled from the laptop on the same Wi-Fi. */
const ACTIONS = ["setup", "status", "on", "off", "power", "volume_up", "volume_down", "mute", "play_pause", "home", "back", "open_app", "play_youtube", "open_url", "type"] as const;
const schema = z.object({
  action: z.enum(ACTIONS),
  address: z.string().max(40).optional().describe("setup: the TV's IP address, e.g. 192.168.1.7 (TV → Settings → Network)."),
  app: z.string().max(60).optional().describe(`open_app: ${Object.keys(TV_APPS).join(", ")}.`),
  query: z.string().max(200).optional().describe("play_youtube: what to play."),
  url: z.string().max(500).optional(),
  text: z.string().max(200).optional().describe("type: text to type into the box on screen."),
  steps: z.number().min(1).max(15).optional().describe("volume_up / volume_down: how many steps (default 3)."),
});
export const tvTool: ToolDefinition<z.infer<typeof schema>> = {
  name: "tv",
  agentScope: "jarvis",
  activityLabel: "Controlling the TV",
  description: "The user's TV (OnePlus Android TV): 'turn on the TV', 'TV off', 'volume up', 'mute the TV', 'pause', 'open Netflix / YouTube / Hotstar on the TV', 'play lo-fi music on the TV' (play_youtube), 'my TV's IP is 192.168.1.7' (setup), 'is the TV connected?' (status). Runs through JARVIS on the laptop (same Wi-Fi as the TV).",
  schema,
  inputSchema: { type: "object", properties: { action: { type: "string", enum: [...ACTIONS] }, address: { type: "string" }, app: { type: "string" }, query: { type: "string" }, url: { type: "string" }, text: { type: "string" }, steps: { type: "number" } }, required: ["action"] },
  async execute(i, ctx) {
    const { queueTv, setTvAddress, tvStatus } = await import("@/lib/tv/service");
    const setupHelp = "On the TV: Settings → Device Preferences → About → click 'Build' 7 times; then Developer options → turn on USB debugging (and Network debugging if it's there). Find the TV's IP in Settings → Network, and tell me it. The first time, the TV asks 'Allow debugging?' — tick 'Always allow' and press OK.";
    if (i.action === "setup") {
      const a = tvAddress(i.address ?? "");
      if (!a) throw new ToolError(`What's the TV's IP address? ${setupHelp}`);
      await setTvAddress(ctx.userId, a);
      return { data: { address: a, next: "The laptop connects within a few seconds; if the TV shows 'Allow debugging?', tick Always allow and press OK." }, summary: `Got it — connecting to the TV at ${a}.` };
    }
    const st = await tvStatus(ctx.userId);
    if (i.action === "status") return { data: st, summary: !st.address ? "The TV isn't set up yet." : !st.laptopOnline ? "The laptop isn't running JARVIS, so I can't reach the TV." : st.connected ? `TV connected (${st.address}).` : `Not connected to the TV yet${st.error ? `: ${st.error}` : ""}.` };
    if (!st.address) throw new ToolError(`The TV isn't set up yet. ${setupHelp}`);
    if (!st.laptopOnline) throw new ToolError("I control the TV through JARVIS on the laptop (same Wi-Fi), and the laptop isn't running JARVIS right now.");
    let videoId: string | undefined;
    if (i.action === "play_youtube") {
      if (!i.query) throw new ToolError("What should I play on the TV?");
      const r = await fetch(youtubeSearchUrl(i.query), { headers: { "Accept-Language": "en" }, signal: AbortSignal.timeout(6000) }).catch(() => null);
      videoId = r?.ok ? firstVideoId(await r.text()) ?? undefined : undefined;
      if (!videoId) throw new ToolError(`Couldn't find "${i.query}" on YouTube.`);
    }
    const args = tvCommands(i.action as TvAction, { app: i.app, videoId, url: i.url, text: i.text, steps: i.steps });
    if (!args) throw new ToolError(i.action === "open_app" ? `I don't know the TV app "${i.app}". I know: ${Object.keys(TV_APPS).join(", ")}.` : "I couldn't do that on the TV.");
    const label = i.action === "open_app" ? `Opening ${i.app}` : i.action === "play_youtube" ? `Playing "${i.query}" on YouTube` : i.action.replace(/_/g, " ");
    await queueTv(ctx.userId, args, label);
    return { data: { queued: true, connected: st.connected, note: st.connected ? "Happens on the TV within ~2 seconds." : `The laptop isn't connected to the TV yet${st.error ? ` (${st.error})` : ""} — it runs as soon as it is.` }, summary: `${label} on the TV.` };
  },
};
