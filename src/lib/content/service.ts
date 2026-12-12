import "server-only";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getDb } from "@/lib/db";
import { recordActivity } from "@/lib/activity/record";
import { completeWithFallback } from "@/lib/ai/complete";
import { getLiveBrain } from "@/lib/ai/brain";
import { agentConfigs } from "@/lib/ai/agent";
import { groqTranscribe } from "@/lib/voice/groq-stt";
import { resolveIgCreds, igCreateReelUpload, igUploadVideo, igWaitContainer, igPublishContainer, igNotConnectedMessage } from "@/lib/ev/instagram";
import { CAPTION_SYSTEM, isContentFile, nextSlot, titleOf } from "./rules";

/**
 * JARVIS on your laptop watches your content folder (CONTENT_DIR, default Videos\JARVIS). A new video
 * with "founder video" in its name → it listens to it (speech-to-text), writes the caption, and books it
 * for the next 5 PM (CONTENT_POST_TIME) — one a day. At that time it uploads the file straight to
 * Instagram as a Reel. You can see, edit or cancel any of them before it goes out ("Jarvis, what's
 * queued for Instagram?").
 */
export type QItem = {
  id: string; file: string; name: string; size: number; title: string; transcript: string; caption: string;
  postAt: string; status: "scheduled" | "posting" | "posted" | "failed" | "cancelled"; mediaId?: string; error?: string; addedAt: string;
  containerId?: string; containerAt?: string; startedAt?: string;
};
const PROVIDER = "content_queue";
const db = () => getDb();
const g = globalThis as unknown as { __contentBusy?: boolean };

export const contentDir = () => (process.env.CONTENT_DIR || "").trim() || path.join(os.homedir(), "Videos", "JARVIS");
const postTime = () => (/^\d{1,2}:\d{2}$/.test((process.env.CONTENT_POST_TIME || "").trim()) ? process.env.CONTENT_POST_TIME!.trim() : "17:00");

export async function contentQueue(userId: string): Promise<QItem[]> {
  const row = await db().integration.findUnique({ where: { userId_provider: { userId, provider: PROVIDER } }, select: { metadata: true } });
  return ((row?.metadata as { items?: QItem[] } | null)?.items ?? []);
}
export async function saveQueue(userId: string, items: QItem[]) {
  const metadata = JSON.parse(JSON.stringify({ items: items.slice(-100) }));
  await db().integration.upsert({ where: { userId_provider: { userId, provider: PROVIDER } }, create: { userId, provider: PROVIDER, status: "connected", metadata }, update: { metadata } });
}

async function caption(userId: string, title: string, transcript: string): Promise<string> {
  const pick = agentConfigs("ev", await getLiveBrain(userId).catch(() => null));
  if (!pick.configs.length) return title;
  const out = await completeWithFallback(pick.configs, CAPTION_SYSTEM, `Title: ${title || "(none)"}\nTranscript:\n${transcript || "(no speech found — write from the title only, keep it short)"}`, { maxTokens: 700, timeoutMs: 60_000 });
  return out.trim().replace(/^["']|["']$/g, "").slice(0, 2100) || title;
}

/** Look for new videos, then post anything that's due. Runs only where the files are (your laptop). */
export async function contentTick(userId: string, now = new Date()): Promise<{ added: number; posted: number; note?: string }> {
  if (process.env.VERCEL || /^(off|0|false)$/i.test(process.env.CONTENT_AUTOPOST ?? "")) return { added: 0, posted: 0, note: "not on this server" };
  if (g.__contentBusy) return { added: 0, posted: 0, note: "busy" };
  g.__contentBusy = true;
  try {
    const dir = contentDir();
    fs.mkdirSync(dir, { recursive: true });
    let items = await contentQueue(userId);
    let added = 0, posted = 0;
    // 1. new videos (finished copying: unchanged for a minute)
    for (const name of fs.readdirSync(dir)) {
      if (!isContentFile(name, process.env.CONTENT_MATCH || "founder video")) continue;
      const file = path.join(dir, name);
      const st = fs.statSync(file);
      if (now.getTime() - st.mtimeMs < 60_000 || items.some((i) => i.file === file && i.size === st.size)) continue;
      let transcript = "";
      if (st.size <= 24 * 1024 * 1024) transcript = (await groqTranscribe(new Blob([new Uint8Array(fs.readFileSync(file))], { type: "video/mp4" })).catch((e) => { console.warn(`[content] couldn't transcribe ${name} (caption from the title only): ${(e as Error).message}`); return { text: "" }; })).text.trim();
      const title = titleOf(name);
      const booked = items.filter((i) => i.status === "scheduled" || i.status === "posting").map((i) => i.postAt);
      const item: QItem = { id: `${st.size}-${Math.round(st.mtimeMs)}`, file, name, size: st.size, title, transcript: transcript.slice(0, 4000),
        caption: await caption(userId, title, transcript).catch(() => title), postAt: nextSlot(now, postTime(), booked), status: "scheduled", addedAt: now.toISOString() };
      items = [...items, item];
      added++;
      await saveQueue(userId, items);
      void recordActivity(userId, { category: "marketing", agent: "EV", source: "instagram", action: `New founder video queued: ${title || name}`,
        result: `Posts ${new Date(item.postAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", hour: "numeric", minute: "2-digit" })} — say "what's queued for Instagram" to see or change the caption`, status: "info", importance: 3 });
    }
    // a post that was interrupted (laptop asleep / JARVIS restarted mid-upload) goes back in the queue
    const stuck = items.filter((i) => i.status === "posting" && (!i.startedAt || now.getTime() - new Date(i.startedAt).getTime() > 20 * 60_000));
    if (stuck.length) { items = items.map((i) => (stuck.includes(i) ? { ...i, status: "scheduled" as const } : i)); await saveQueue(userId, items); }
    // 2. post what's due (one at a time)
    const due = items.find((i) => i.status === "scheduled" && new Date(i.postAt).getTime() <= now.getTime());
    if (due) {
      const set = async (patch: Partial<QItem>) => { items = items.map((i) => (i.id === due.id ? { ...i, ...patch } : i)); await saveQueue(userId, items); };
      await set({ status: "posting", startedAt: now.toISOString() });
      try {
        const c = await resolveIgCreds(userId);
        if (!c) throw new Error(igNotConnectedMessage());
        // an upload Instagram is still processing (from the last check, under 20 hours old) is reused — never uploaded twice
        let id = due.containerId && due.containerAt && now.getTime() - new Date(due.containerAt).getTime() < 20 * 3600_000 ? due.containerId : "";
        if (!id) {
          if (!fs.existsSync(due.file)) throw new Error("the video file isn't in the folder any more");
          const up = await igCreateReelUpload(c, due.caption);
          await igUploadVideo(c, up.uri, fs.readFileSync(due.file));
          id = up.id;
          await set({ containerId: id, containerAt: now.toISOString() });
        }
        const st = await igWaitContainer(c, id, 5 * 60_000);
        if (st.error) await set({ containerId: undefined, containerAt: undefined });
        if (!st.ready) throw new Error(st.error ? `Instagram couldn't process the video${st.detail ? `: ${st.detail}` : ""}` : "Instagram is still processing it — I'll retry on the next check");
        if (st.status === "PUBLISHED") { await set({ status: "posted", error: undefined }); posted++; return { added, posted }; }
        const mediaId = await igPublishContainer(c, id);
        await set({ status: "posted", mediaId, error: undefined });
        posted++;
        void recordActivity(userId, { category: "marketing", agent: "EV", source: "instagram", action: `Posted to Instagram: ${due.title || due.name}`, result: due.caption.slice(0, 200), status: "success", importance: 4 });
      } catch (e) {
        const msg = String((e as Error).message ?? e).slice(0, 300);
        const retry = /still processing/i.test(msg);
        await set(retry ? { status: "scheduled", error: msg } : { status: "failed", error: msg });
        if (!retry) void recordActivity(userId, { category: "marketing", agent: "EV", source: "instagram", action: `Instagram post failed: ${due.title || due.name}`, result: msg, status: "failed", importance: 4 });
      }
    }
    return { added, posted };
  } finally { g.__contentBusy = false; }
}
