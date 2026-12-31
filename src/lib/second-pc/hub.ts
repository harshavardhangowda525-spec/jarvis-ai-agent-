import "server-only";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { open, seal } from "../../../operator/src/second/link.mjs";
import { knownPlace, secondPcCommand } from "../../../operator/src/second/words.mjs";
import { resolveSite } from "@/lib/open-site";
import { MAX_STEPS, parseStep, stepPrompt, systemPrompt, type Step, type UiElement } from "@/lib/desktop/act";
import type { AskVision } from "@/lib/desktop/service";

/**
 * The main PC's end of the second PC's line. The second PC always has one request waiting here, so an order
 * reaches it the moment it's given (no database, no cloud). It lives in this process: orders work only from the
 * JARVIS running on the main PC. An order is never kept for later: if the second PC is off, you're told so.
 */
interface Item { label: string; url?: string; app?: string }
type Job = { id: string } & ({ kind: "open"; items: Item[] } | { kind: "job"; goal: string; maxSteps: number } | { kind: "stop" });
interface Result { ok: boolean; note: string }
interface Hub {
  waiting: ((jobs: Job[]) => void) | null; seenAt: number; device: string | null; ids: Map<string, number>;
  results: Map<string, (r: Result) => void>; screen: { id: string; goal: string; startedAt: number } | null; last: (Result & { goal: string }) | null;
}
const g = globalThis as unknown as { __secondPc?: Hub };
const hub = (): Hub => (g.__secondPc ??= { waiting: null, seenAt: 0, device: null, ids: new Map(), results: new Map(), screen: null, last: null });
/** Tests only. */
export const resetHub = () => { delete g.__secondPc; };

export const HOLD_MS = 20_000;
const SCREEN_MAX_MS = 15 * 60_000;
const KEY_FILE = () => process.env.SECOND_PC_FILE || path.join(process.cwd(), ".second-pc.json");
export function secondPcKey(): string | null {
  try { const k = JSON.parse(fs.readFileSync(KEY_FILE(), "utf8")).key; return typeof k === "string" && k.length >= 40 ? k : null; } catch { return null; }
}
const online = () => !!hub().waiting;
const nap = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Between two requests there's a gap of a few milliseconds: allow for it. */
async function ready() { for (let i = 0; i < 20 && !online() && Date.now() - hub().seenAt < 3000; i++) await nap(50); return online(); }

// ───────── the second PC's side ─────────

type Up = { kind: string; rid: string; at: number; device?: string; id?: string; ok?: boolean; note?: string; image?: string; elements?: UiElement[]; history?: string[]; screen?: { w: number; h: number } };

/** One sealed request from the second PC → the sealed answer (null: not ours). */
export async function secondPcRequest(body: string, signal: AbortSignal, ask?: AskVision, holdMs = HOLD_MS): Promise<string | null> {
  const key = secondPcKey();
  const m = key ? (open(key, "up", body) as Up | null) : null;
  if (!key || !m || typeof m.rid !== "string") return null;
  const answer = (v: object) => seal(key, "down", { rid: m.rid, ...v });
  const h = hub(), now = Date.now();
  if (Math.abs(now - Number(m.at)) > 5 * 60_000) return answer({ error: "the clocks of the two PCs differ by more than 5 minutes — set the time on both to automatic" });
  for (const [id, at] of h.ids) if (now - at > 11 * 60_000) h.ids.delete(id);
  if (h.ids.has(m.rid)) return null; // a copy of an earlier message
  h.ids.set(m.rid, now);
  h.device = String(m.device ?? "").slice(0, 60) || h.device;

  if (m.kind === "next") {
    h.seenAt = now;
    h.waiting?.([]); // an older line from the same PC: the new one takes over
    const jobs = await new Promise<Job[]>((resolve) => {
      const end = (j: Job[]) => { clearTimeout(t); signal.removeEventListener("abort", gone); if (h.waiting === end) { h.waiting = null; if (!signal.aborted) h.seenAt = Date.now(); } resolve(j); };
      const gone = () => { if (h.waiting === end) h.seenAt = 0; end([]); };
      const t = setTimeout(() => end([]), holdMs);
      h.waiting = end;
      signal.addEventListener("abort", gone, { once: true });
      if (signal.aborted) gone();
    });
    return answer({ jobs });
  }
  if (m.kind === "result" && m.id) {
    const r = { ok: m.ok === true, note: String(m.note ?? "").slice(0, 400) };
    if (h.screen?.id === m.id) { h.last = { ...r, goal: h.screen.goal }; h.screen = null; }
    h.results.get(m.id)?.(r);
    return answer({});
  }
  if (m.kind === "step") {
    if (!h.screen || h.screen.id !== m.id) return answer(fail("Stopped."));
    try { return answer(await decide(h.screen.goal, m, ask)); }
    catch (e) { return answer({ error: String((e as Error).message).slice(0, 300) }); }
  }
  return answer({});
}
const fail = (reason: string): Step => ({ action: { type: "fail", reason }, say: reason, confirm: null, blocked: null });

async function decide(goal: string, m: Up, ask?: AskVision): Promise<Step> {
  const history = (m.history ?? []).slice(0, 60).map((x) => String(x).slice(0, 300)), elements = Array.isArray(m.elements) ? m.elements.slice(0, 300) : [];
  if (!/^data:image\//.test(m.image ?? "") || !m.screen) return fail("I couldn't see the screen there.");
  if (history.length >= MAX_STEPS) return fail(`Stopped after ${MAX_STEPS} steps without finishing.`);
  const see = ask ?? (await import("@/lib/desktop/service")).askVision;
  const step = parseStep(await see(systemPrompt(), stepPrompt(goal, elements, history, m.screen), m.image!), elements, m.screen);
  // sending, paying, deleting… needs a yes, and nobody is asked on that PC: stop there and leave that click to you
  return step.confirm ? fail(`I stopped before the last part, that click is yours: ${step.confirm}`) : step;
}

// ───────── your side ─────────

async function give(job: Job, waitMs: number): Promise<Result | "off" | "silent"> {
  if (!(await ready())) return "off";
  const h = hub();
  return new Promise((resolve) => {
    const finish = (r: Result | "silent") => { clearTimeout(t); h.results.delete(job.id); resolve(r); };
    const t = setTimeout(() => finish("silent"), waitMs);
    h.results.set(job.id, finish);
    h.waiting!([job]);
  });
}

const APPS = /^(whats ?app|spotify|telegram|notion|discord|slack|outlook|figma|canva|chatgpt|claude|zoom|chrome|google chrome|edge|microsoft edge|firefox|brave)$/i;
/** A name → what to open there: the web address, the installed app, or the app with the site as a fallback. */
export function placeFor(name: string): Item {
  const known = knownPlace(name);
  if (known) return known;
  const site = resolveSite(name, null, { india: true });
  if (site && !APPS.test(name)) return { url: site.url, label: site.label };
  return { app: name.slice(0, 80), label: site && !/browser/.test(site.label) ? site.label : name, ...(site ? { url: site.url } : {}) };
}

const NOT_SET_UP = "Your second PC isn't connected yet, boss. Run connect-second-pc.cmd on this PC to set it up.";
const list = (a: string[]) => (a.length > 1 ? `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}` : a[0]);
const live = (h: Hub) => (h.screen && Date.now() - h.screen.startedAt > SCREEN_MAX_MS ? (h.screen = null) : h.screen);

/** Something you said → what JARVIS answers, or null when it isn't an order for the second PC. */
export async function sayToSecondPc(text: string): Promise<string | null> {
  const c = secondPcCommand(text);
  if (!c) return null;
  if (c.kind === "refuse") return c.why === "money"
    ? "I can open it on your second PC, boss, but buying, selling and paying stay in your hands."
    : "I don't shut down or restart your second PC, boss. That one is yours to do.";
  if (!secondPcKey()) return process.env.VERCEL ? "The second PC takes orders only from JARVIS on your main PC, boss." : NOT_SET_UP;
  const h = hub(), id = randomUUID();
  const off = "Your second PC isn't answering, boss. It's switched off, asleep or on another Wi-Fi, so nothing was done there.";
  if (c.kind === "status") {
    if (!(await ready())) return off;
    const s = live(h);
    return `Your second PC is on and connected.${s ? ` It's working on: ${s.goal}.` : h.last ? ` Last job: ${h.last.ok ? "done" : "not finished"}. ${h.last.note}` : ""}`;
  }
  if (c.kind === "stop") {
    const r = await give({ id, kind: "stop" }, 5000);
    if (r === "off") return off;
    h.screen = null; // no more steps are handed out, whatever it answers
    return r === "silent" ? "I told your second PC to stop, but it didn't confirm." : "Stopped, boss.";
  }
  if (c.kind === "open") {
    const items: Item[] = c.names.map(placeFor);
    const names = list(items.map((x) => x.label));
    const r = await give({ id, kind: "open", items }, 12_000 + 4000 * Math.min(2, items.length - 1));
    if (r === "off") return off;
    if (r === "silent") return `I sent ${names} to your second PC, but it didn't confirm, so I can't say it opened.`;
    return r.ok ? `${names} ${items.length > 1 ? "are" : "is"} open on your second PC, boss.` : `That didn't fully work on your second PC. ${r.note}`;
  }
  if (live(h)) return `Your second PC is still busy with: ${h.screen!.goal}. Say "stop on my second PC" to end that first.`;
  if (!(await ready())) return off;
  h.screen = { id, goal: c.goal, startedAt: Date.now() };
  h.last = null;
  h.waiting!([{ id, kind: "job", goal: c.goal, maxSteps: MAX_STEPS }]);
  return "On it, boss. I'm doing that on your second PC now. Ask me how the second PC is doing to hear the result.";
}
