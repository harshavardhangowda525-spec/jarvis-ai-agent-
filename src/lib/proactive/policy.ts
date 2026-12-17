/**
 * Proactive JARVIS: the rules. Autonomy levels, approval cards, and when a notice may interrupt you.
 * Pure (no database, no clock of its own) so every rule is tested.
 *
 * Level 1 Observe · Level 2 Prepare · Level 3 Approved execution · Level 4 Pre-authorised automation.
 * A domain's level is the most JARVIS may do there by itself. Level 3 actions always need your yes,
 * unless the domain is at level 4 AND you approved that exact recurring workflow (with its limits).
 * JARVIS can lower levels or pause itself; only you, signed in on the dashboard, can raise them.
 */
export const DOMAINS = ["crm", "comms", "market", "projects", "instagram", "memory"] as const;
export type Domain = (typeof DOMAINS)[number];
export type Level = 1 | 2 | 3 | 4;
export const LEVEL_NAMES: Record<Level, string> = { 1: "Observe", 2: "Prepare", 3: "Approved execution", 4: "Pre-authorised automation" };

/** A recurring workflow you approved for level 4: exactly this action, at most this often. */
export interface Workflow { id: string; domain: Domain; action: string; limitPerDay: number; conditions: string; approvedAt: string }

export interface ProactiveSettings {
  /** the global emergency stop: no background work, no preparing, no executing */
  paused: boolean;
  levels: Record<Domain, Level>;
  workflows: Workflow[];
  /** "22-8": no spoken interruptions (critical ones excepted) */
  quietHours: string;
  /** focus mode until this time: only critical things interrupt */
  focusUntil: string | null;
  /** lowest priority (1–5) that may interrupt you by voice; lower ones are silent notifications */
  speakThreshold: number;
  maxInterruptionsPerDay: number;
  morningBriefing: string;
  eveningReport: string;
  dailyAiBudgetUsd: number;
  monthlyAiCapUsd: number;
  /** activity / notices / AI-made memories older than this are deleted */
  retentionDays: number;
  /** checkpoints: when each background check last ran */
  lastRuns: Record<string, string>;
  interruptions: { day: string; count: number };
  /** your monthly sales target (₹), for "sales vs target" — null until you set it */
  monthlySalesTarget: number | null;
}
export const DEFAULT_SETTINGS: ProactiveSettings = {
  paused: false,
  levels: { crm: 2, comms: 2, market: 2, projects: 2, instagram: 3, memory: 2 },
  workflows: [],
  quietHours: "22-8",
  focusUntil: null,
  speakThreshold: 3,
  maxInterruptionsPerDay: 8,
  morningBriefing: "08:30",
  eveningReport: "19:30",
  dailyAiBudgetUsd: 1,
  monthlyAiCapUsd: 20,
  retentionDays: 90,
  lastRuns: {},
  interruptions: { day: "", count: 0 },
  monthlySalesTarget: null,
};

/** Settings read from storage: anything missing or malformed falls back to the safe default. Pure. */
export function normalizeSettings(raw: unknown): ProactiveSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<ProactiveSettings>;
  const levels = { ...DEFAULT_SETTINGS.levels };
  for (const d of DOMAINS) { const v = Number(r.levels?.[d]); if ([1, 2, 3, 4].includes(v)) levels[d] = v as Level; }
  const num = (v: unknown, d: number, lo: number, hi: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(Math.max(n, lo), hi) : d; };
  const hhmm = (v: unknown, d: string) => (typeof v === "string" && /^\d{1,2}:\d{2}$/.test(v) ? v : d);
  return {
    paused: r.paused === true,
    levels,
    workflows: Array.isArray(r.workflows) ? r.workflows.filter((w) => w && DOMAINS.includes(w.domain) && typeof w.action === "string") : [],
    quietHours: typeof r.quietHours === "string" ? r.quietHours : DEFAULT_SETTINGS.quietHours,
    focusUntil: typeof r.focusUntil === "string" ? r.focusUntil : null,
    speakThreshold: num(r.speakThreshold, 3, 1, 5),
    maxInterruptionsPerDay: num(r.maxInterruptionsPerDay, 8, 0, 50),
    morningBriefing: hhmm(r.morningBriefing, DEFAULT_SETTINGS.morningBriefing),
    eveningReport: hhmm(r.eveningReport, DEFAULT_SETTINGS.eveningReport),
    dailyAiBudgetUsd: num(r.dailyAiBudgetUsd, 1, 0, 1000),
    monthlyAiCapUsd: num(r.monthlyAiCapUsd, 20, 0, 10000),
    retentionDays: num(r.retentionDays, 90, 7, 3650),
    lastRuns: r.lastRuns && typeof r.lastRuns === "object" ? r.lastRuns : {},
    interruptions: r.interruptions && typeof r.interruptions === "object" ? { day: String(r.interruptions.day ?? ""), count: Number(r.interruptions.count) || 0 } : { day: "", count: 0 },
    monthlySalesTarget: Number(r.monthlySalesTarget) > 0 ? Number(r.monthlySalesTarget) : null,
  };
}

/**
 * May JARVIS do this by itself? need: 1 read, 2 prepare (drafts, research), 3 execute (send, change records).
 * Level-3 needs `approved` (your yes for this one action) unless a level-4 workflow covers it. Pure.
 */
export function mayDo(s: ProactiveSettings, domain: Domain, need: Level, o: { approved?: boolean; action?: string; doneToday?: number } = {}): { ok: boolean; why: string } {
  if (s.paused && need >= 2) return { ok: false, why: "JARVIS is paused (emergency stop)." };
  const lvl = s.levels[domain] ?? 1;
  if (need <= 2) return lvl >= need ? { ok: true, why: "" } : { ok: false, why: `${domain} is set to ${LEVEL_NAMES[lvl]}.` };
  if (o.approved) return lvl >= 2 ? { ok: true, why: "approved by you" } : { ok: false, why: `${domain} is set to Observe only.` };
  if (lvl === 4 && o.action) {
    const w = s.workflows.find((x) => x.domain === domain && x.action === o.action);
    if (w && (o.doneToday ?? 0) < w.limitPerDay) return { ok: true, why: `pre-authorised workflow "${w.action}" (${(o.doneToday ?? 0) + 1}/${w.limitPerDay} today)` };
    if (w) return { ok: false, why: `the "${w.action}" workflow already used its ${w.limitPerDay} for today.` };
  }
  return { ok: false, why: "needs your approval." };
}

/**
 * A change to settings that came from JARVIS itself (voice / chat tool) — it may only make things SAFER:
 * pause, lower a level, tighten budgets, remove a workflow. Raising anything needs you on the dashboard. Pure.
 */
export function onlySafer(cur: ProactiveSettings, next: ProactiveSettings): { ok: boolean; why: string } {
  for (const d of DOMAINS) if (next.levels[d] > cur.levels[d]) return { ok: false, why: `Raising ${d} to ${LEVEL_NAMES[next.levels[d]]} has to be done by you in Intelligence → Autonomy.` };
  if (cur.paused && !next.paused) return { ok: false, why: "Resuming after an emergency stop has to be done by you on the dashboard." };
  if (next.dailyAiBudgetUsd > cur.dailyAiBudgetUsd || next.monthlyAiCapUsd > cur.monthlyAiCapUsd) return { ok: false, why: "Raising the AI budget has to be done by you on the dashboard." };
  if (next.workflows.some((w) => !cur.workflows.find((c) => c.id === w.id))) return { ok: false, why: "New automated workflows have to be approved by you on the dashboard." };
  if (next.maxInterruptionsPerDay > cur.maxInterruptionsPerDay) return { ok: false, why: "That has to be changed by you on the dashboard." };
  return { ok: true, why: "" };
}

/** Every approval request says the same six things. Pure. */
export interface ApprovalCard { action: string; reason: string; outcome: string; systems: string[]; risks: string; reversible: boolean }
export function approvalText(c: ApprovalCard): string {
  return [`Proposed: ${c.action}`, `Why: ${c.reason}`, `Expected outcome: ${c.outcome}`, `Affects: ${c.systems.join(", ") || "nothing outside JARVIS"}`, `Cost / risk: ${c.risks || "none known"}`, `Reversible: ${c.reversible ? "yes" : "NO"}`].join("\n");
}

// ---- time ------------------------------------------------------------------------------------------------
const parts = (tz: string, d: Date) => {
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hour12: false }).formatToParts(d);
  const g = (t: string) => f.find((p) => p.type === t)?.value ?? "";
  return { day: `${g("year")}-${g("month")}-${g("day")}`, h: Number(g("hour")) % 24, m: Number(g("minute")), wd: g("weekday") };
};
export const localDay = (tz: string, d: Date) => parts(tz, d).day;
export const localMinutes = (tz: string, d: Date) => { const p = parts(tz, d); return p.h * 60 + p.m; };
export const localWeekday = (tz: string, d: Date) => parts(tz, d).wd;
export const hhmmToMin = (s: string) => { const [h, m] = s.split(":").map(Number); return (h % 24) * 60 + (m || 0); };

/** Is it quiet hours ("22-8"; "off")? Pure. */
export function inQuiet(spec: string, tz: string, now: Date): boolean {
  if (/^(off|none|0|no)?$/i.test(spec.trim())) return false;
  const m = /^(\d{1,2})\s*-\s*(\d{1,2})$/.exec(spec.trim());
  if (!m) return false;
  const [from, to] = [Number(m[1]) % 24, Number(m[2]) % 24];
  const h = parts(tz, now).h;
  return from === to ? false : from < to ? h >= from && h < to : h >= from || h < to;
}

// ---- delivery ----------------------------------------------------------------------------------------------
export interface DeliveryCtx {
  now: Date; tz: string; settings: ProactiveSettings;
  /** on a phone call / meeting (the laptop knows) */
  inCall?: boolean;
  /** JARVIS is already talking / you're talking to it */
  busy?: boolean;
  /** minutes since the laptop last heard you or saw you active; null = unknown */
  awayMin?: number | null;
}
export type Delivery = "speak" | "wait" | "silent";

/**
 * Should this notice be spoken now, wait for a better moment, or go to the screen silently? Pure.
 * Critical (5) gets through quiet hours and focus, never through a call. Nothing repeats: the caller only
 * passes notices that are still pending.
 */
export function deliver(n: { priority: number; speakAfter?: Date | null; speakBy?: Date | null }, c: DeliveryCtx): Delivery {
  const s = c.settings;
  const late = !!n.speakBy && c.now >= n.speakBy;
  const waitOr = (): Delivery => (late ? "silent" : "wait");
  if (s.paused) return "silent";
  if (n.speakAfter && c.now < n.speakAfter) return "wait";
  if (n.priority < s.speakThreshold) return "silent";
  if (c.inCall || c.busy) return waitOr();
  const critical = n.priority >= 5;
  if (!critical && inQuiet(s.quietHours, c.tz, c.now)) return waitOr();
  if (!critical && s.focusUntil && c.now < new Date(s.focusUntil)) return waitOr();
  if (!critical && c.awayMin != null && c.awayMin > 30) return waitOr();
  const today = localDay(c.tz, c.now);
  const used = s.interruptions.day === today ? s.interruptions.count : 0;
  if (!critical && used >= s.maxInterruptionsPerDay) return "silent";
  return "speak";
}
