import "server-only";
import type { Prisma } from "@prisma/client";
import { getDb } from "@/lib/db";
import { quietCheck, wake } from "@/lib/db-saver";
import { getVisionConfigs, getAnthropicClient, getOpenAiClient } from "@/lib/ai/client";
import { parseStep, systemPrompt, stepPrompt, MAX_STEPS, type UiElement, type Step } from "./act";

/**
 * Jobs JARVIS does on your laptop's screen. You (or JARVIS in chat) queue one;
 * JARVIS's helper on the laptop picks it up, and for every step sends a screenshot +
 * the on-screen elements here; a vision model picks the next step.
 */
const db = () => getDb();
export class DesktopError extends Error {}
const STALE_MS = 3 * 60_000;

export async function queueTask(userId: string, goal: string) {
  const g = goal.replace(/\s+/g, " ").trim().slice(0, 1000);
  if (!g) throw new DesktopError("Say what to do on the laptop.");
  const open = await db().desktopTask.count({ where: { userId, status: { in: ["queued", "running"] } } });
  if (open >= 3) throw new DesktopError("3 laptop jobs are already waiting — let those finish first.");
  const task = await db().desktopTask.create({ data: { userId, goal: g } });
  wake(quietKey(userId)); // the laptop's next check picks it up at once
  return task;
}

/** The laptop asks for the next job (and closes jobs whose laptop went quiet). */
const quietKey = (userId: string) => `desktop:${userId}`;
/** Asked every 3 s; with nothing queued on this server the database is asked every 30 s. */
export const nextTask = (userId: string, now?: Date) =>
  now ? takeTask(userId, now) : quietCheck<Awaited<ReturnType<typeof takeTask>>>(quietKey(userId), { busy: false, idle: () => null }, async () => {
    const t = await takeTask(userId, new Date());
    if (t) wake(quietKey(userId)); // more may be waiting
    return t;
  });
async function takeTask(userId: string, now: Date) {
  // the common case, nothing waiting or running, costs one query
  if (!(await db().desktopTask.findFirst({ where: { userId, status: { in: ["queued", "running"] } }, select: { id: true } }))) return null;
  await db().desktopTask.updateMany({ where: { userId, status: "running", heartbeatAt: { lt: new Date(now.getTime() - STALE_MS) } }, data: { status: "failed", result: "The laptop stopped answering in the middle of this job.", finishedAt: now } });
  if (await db().desktopTask.findFirst({ where: { userId, status: "running" } })) return null;
  const t = await db().desktopTask.findFirst({ where: { userId, status: "queued" }, orderBy: { createdAt: "asc" } });
  if (!t) return null;
  const c = await db().desktopTask.updateMany({ where: { id: t.id, status: "queued" }, data: { status: "running", startedAt: now, heartbeatAt: now } });
  return c.count ? { id: t.id, goal: t.goal, maxSteps: MAX_STEPS } : null;
}

export async function reportTask(userId: string, id: string, i: { step?: { say: string; action: string } | null; status?: "running" | "done" | "failed" | "stopped"; result?: string | null }, now = new Date()) {
  const t = await db().desktopTask.findFirst({ where: { id, userId } });
  if (!t) throw new DesktopError("That job isn't there.");
  const steps = (t.steps as unknown as { at: string; say: string; action: string }[]) ?? [];
  const final = i.status && i.status !== "running";
  await db().desktopTask.update({
    where: { id },
    data: {
      heartbeatAt: now,
      ...(i.step ? { steps: [...steps, { at: now.toISOString(), say: i.step.say.slice(0, 200), action: i.step.action.slice(0, 200) }].slice(-60) as unknown as Prisma.InputJsonValue } : {}),
      ...(final ? { status: i.status, finishedAt: now, result: (i.result ?? "").slice(0, 1000) || null } : {}),
    },
  });
  if (final) wake(quietKey(userId)); // free for the next job
  return { stop: t.status === "stopped" };
}

export async function stopTask(userId: string, id: string) {
  await db().desktopTask.updateMany({ where: { id, userId, status: { in: ["queued", "running"] } }, data: { status: "stopped", finishedAt: new Date(), result: "Stopped." } });
  wake(quietKey(userId)); // free for the next job
}

/** Is JARVIS's helper on the laptop running and connected? (it checks in every ~20 s) */
export async function laptopOnline(userId: string, now = new Date()) {
  const f = await db().mapsFinder.findUnique({ where: { userId }, select: { tokenHash: true, lastSeenAt: true } });
  return !!f?.tokenHash && !!f.lastSeenAt && now.getTime() - f.lastSeenAt.getTime() < 2 * 60_000;
}

export async function recentTasks(userId: string) {
  return db().desktopTask.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 10 });
}

export type AskVision = (system: string, text: string, dataUrl: string) => Promise<string>;

/** Other Gemini models that can see images (GEMINI_VISION_MODELS=a,b to choose your own). */
export function geminiBackups(env: NodeJS.ProcessEnv = process.env): string[] {
  const own = (env.GEMINI_VISION_MODELS || "").split(/[\s,]+/).filter(Boolean);
  return own.length ? own : ["gemini-flash-latest", "gemini-flash-lite-latest"];
}
/** The Gemini model that answered last — tried first next time (busy / out-of-quota ones are skipped for 15 minutes). */
const geminiState = { good: null as string | null, bad: new Map<string, number>() };

export async function askVision(system: string, text: string, dataUrl: string): Promise<string> {
  let configs;
  try { configs = getVisionConfigs(); } catch { throw new DesktopError("Controlling the screen needs an AI that can see images — add GEMINI_API_KEY (free) in .env.local."); }
  const raw = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const mime = dataUrl.slice(5, dataUrl.indexOf(";")) || "image/jpeg";
  const failed: string[] = [];
  // Gemini models get overloaded at Google now and then ("503 high demand"): try its other Flash models too
  const now = Date.now();
  const expanded = configs.flatMap((cfg) => {
    if (cfg.provider !== "gemini") return [cfg];
    const all = [...new Set([...(geminiState.good ? [geminiState.good] : []), cfg.model, ...geminiBackups()])];
    const fresh = all.filter((m) => (geminiState.bad.get(m) ?? 0) < now);
    return (fresh.length ? fresh : all).map((model) => ({ ...cfg, model }));
  });
  for (const cfg of expanded) {
    try {
      if (cfg.kind === "anthropic") {
        const m = await getAnthropicClient(cfg).messages.create({ model: cfg.model, max_tokens: 400, system, messages: [{ role: "user", content: [{ type: "image", source: { type: "base64", media_type: mime as "image/jpeg", data: raw } }, { type: "text", text }] }] }, { timeout: 30_000, maxRetries: 0 });
        return m.content.map((b) => (b.type === "text" ? b.text : "")).join("");
      }
      // Gemini "thinks" a long time by default — finding a button on a screenshot needs little of that
      const gemini = cfg.provider === "gemini";
      const r = await getOpenAiClient(cfg).chat.completions.create({
        model: cfg.model, max_tokens: gemini ? 2048 : 600,
        ...(gemini ? { reasoning_effort: "low" as const } : {}),
        messages: [{ role: "system", content: system }, { role: "user", content: [{ type: "text", text }, { type: "image_url", image_url: { url: dataUrl } }] }],
      }, { timeout: gemini || cfg.provider === "claude" ? 60_000 : 40_000, maxRetries: 0 });
      const out = r.choices[0]?.message?.content ?? "";
      if (out.trim()) { if (gemini) { geminiState.good = cfg.model; geminiState.bad.delete(cfg.model); } return out; }
      throw new Error("empty answer");
    } catch (e) {
      const m = String((e as Error)?.message ?? e).replace(/\s+/g, " ").slice(0, 140);
      failed.push(`${cfg.provider}${cfg.provider === "gemini" ? ` ${cfg.model}` : ""}: ${m}`);
      // busy (503), out of quota (429) or gone (404): skip that Gemini model for a while
      if (cfg.provider === "gemini" && /\b(429|503|404)\b|quota|high demand|no longer available|timed out/i.test(m)) { geminiState.bad.set(cfg.model, now + 15 * 60_000); if (geminiState.good === cfg.model) geminiState.good = null; }
      console.error(`[desktop] ${cfg.provider} vision failed:`, m);
    }
  }
  throw new DesktopError(`JARVIS couldn't read the screen — every vision AI failed (${failed.join("; ")}). Check GEMINI_API_KEY in .env.local.`);
}

/** One step: what to do next on this screen. */
export async function nextStep(userId: string, id: string, i: { image: string; elements: UiElement[]; history: string[]; screen: { w: number; h: number } }, ask: AskVision = askVision): Promise<Step> {
  const t = await db().desktopTask.findFirst({ where: { id, userId } });
  if (!t) throw new DesktopError("That job isn't there.");
  if (t.status !== "running") return { action: { type: "fail", reason: t.status === "stopped" ? "Stopped." : "This job has ended." }, say: "Stopped.", confirm: null, blocked: null };
  if (i.history.length >= MAX_STEPS) return { action: { type: "fail", reason: `Stopped after ${MAX_STEPS} steps without finishing.` }, say: "Too many steps.", confirm: null, blocked: null };
  await db().desktopTask.update({ where: { id }, data: { heartbeatAt: new Date() } });
  const raw = await ask(systemPrompt(), stepPrompt(t.goal, i.elements, i.history, i.screen), i.image);
  return parseStep(raw, i.elements, i.screen);
}
