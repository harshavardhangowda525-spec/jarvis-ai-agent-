import "server-only";
import { popupFor, type Popup } from "@/lib/desktop/popups";
import { operatorPromptFor } from "@/lib/ai/operator";
import { recordActivity } from "@/lib/activity/record";
import { describeToolEvent } from "@/lib/activity/tool-events";
import type Anthropic from "@anthropic-ai/sdk";
import type OpenAI from "openai";
import { creditsError, getAiConfigs, getAnthropicClient, getOpenAiClient, AiNotConfiguredError } from "./client";
import { getLiveBrain } from "./brain";
import { trimHistoryForLocal } from "./history";
import { explicitMemory, loadMemories, memoryPromptBlock, saveMemory, type MemoryRow } from "./user-memory";
import type { AiConfig, BrainEndpoint } from "@/lib/env";
import { allowNullOptionals, dropNullArgs, isToolCallRejection, VALIDATES_TOOL_ARGS } from "./tool-schema";
import { env } from "@/lib/env";
import { buildSystemPrompt } from "./prompt";
import { availableTools, getTool } from "@/lib/tools/registry";
import { pickTools, pickToolsLean, stripSchema } from "./tool-pick";
import type { ToolContext, ToolDefinition } from "@/lib/tools/types";
import { ToolError } from "@/lib/tools/types";
import { getDb } from "@/lib/db";
import { PAID, PAID_STOPPED, paidAllowed, recordPaid, maxOutputTokens } from "./paid-budget";
import { buildEvSystemPrompt } from "@/lib/ev/prompt";
import { memorySummary } from "@/lib/ev/memory";
import { resolveIgCreds } from "@/lib/ev/instagram";
import { darwinConfigured } from "@/lib/ev/darwin";
import { capabilities } from "@/lib/env";
import { buildDarwinSystemPrompt } from "@/lib/darwin/prompt";
import { buildMikeSystemPrompt } from "@/lib/mike/prompt";
import { loadSettings as loadMikeSettings } from "@/lib/mike/analyze";
import { buildRobinSystemPrompt } from "@/lib/robin/prompt";
import { validTz } from "@/lib/activity/dates";
import { robinOverview } from "@/lib/robin/overview";
import { listServices as listRobinServices } from "@/lib/robin/crm";
import { money as robinMoney } from "@/lib/robin/types";
import { emailChannelReady } from "@/lib/darwin/email";
import { buildAstonSystemPrompt } from "@/lib/aston/prompt";
import { buildFridaySystemPrompt } from "@/lib/friday/chat-prompt";
import { findBlender } from "@/lib/friday/blender";
import { todayPlanSummary } from "@/lib/plans/engine";
import { openInEdge } from "@/lib/edge";
import { marketShortcut, spokenReport } from "@/lib/market/analysis";
import { marketPageUrl, marketReport, myPosition } from "@/lib/market/report";

export type AgentEvent =
  | { type: "activity"; label: string }
  | { type: "text"; delta: string }
  | { type: "tool"; name: string; status: "ok" | "error"; summary: string; popup?: Popup | null }
  | { type: "navigate"; path: string }
  | { type: "open"; url: string; label: string; opened?: "edge" }
  /** Open installed desktop apps on the user's computer (done by the browser via ULTRON). */
  | { type: "open_app"; names: string[] }
  /** An extra clickable link for the reply (not opened automatically). */
  | { type: "link"; url: string; label: string }
  /** A task started on JARVIS's own cloud PC (Hyperbrowser) — the phone app can watch it live. */
  | { type: "cloud_task"; id: string; liveUrl: string | null }
  /** A Swiggy order in progress — the console shows the steps and the bill (cash on delivery). */
  /** A quotation just made — the console "prints" it on screen and downloads the PDF. */
  | { type: "quote"; print: unknown }
  | { type: "swiggy"; phase: "step" | "checkout" | "placed"; step?: string; bill?: unknown }
  | { type: "zepto"; phase: "bill" | "placed"; receipt?: unknown }
  /** A Magic Hour render still in progress — the app keeps checking and shows it when done. */
  | { type: "pending_media"; kind: "image" | "video"; projectId: string; label: string; fallback?: { prompt: string; seconds?: number; aspect?: "square" | "portrait" | "landscape" } }
  | { type: "provider"; name: string }
  /** Something an agent built (ASTON: a site version with a checked preview). */
  | { type: "artifact"; kind: "aston"; siteId: string; version: number; url: string; title: string; mode?: "open" | "walk" }
  /** ASTON's studio: a built, browser-tested website version (opens in the studio). */
  | { type: "artifact"; kind: "studio"; projectId: string; version: number; url: string; title: string }
  /** FRIDAY: a verified model version (opens in Friday's workspace). */
  | { type: "artifact"; kind: "friday"; projectId: string; version: number; url: string; title: string }
  /** MIKE: the live chart of a market (opens in MIKE's window). */
  | { type: "artifact"; kind: "chart"; asset: string; timeframe: string; title: string }
  /** A task JARVIS delegated to an agent (delegate_task) — tracked until it finishes. */
  | { type: "job"; id: string; agent: string; title: string; status: string }
  /**
   * An email being sent: "sending" (with the full email, shown typing out in the
   * compose popup while the real send runs), then "sent" or "failed" with the
   * provider's real result. `id` ties the phases together.
   */
  | { type: "email"; id: string; phase: "sending" | "sent" | "failed"; to?: string; subject?: string; body?: string; label?: string; gmailId?: string | null; error?: string }
  /** Where the time went: server prep, first word, whole answer (ms from request start). */
  | { type: "timing"; provider: string; model: string; setupMs: number; firstWordMs: number | null; totalMs: number }
  | { type: "done"; text: string }
  | { type: "error"; message: string };

export interface AgentInput {
  signal?: AbortSignal;
  userId: string;
  timezone: string;
  assistantName: string;
  displayName: string | null;
  history: { role: "user" | "assistant"; content: string }[];
  /** Messages in the whole conversation (history may be only its tail). */
  historyTotal?: number;
  /** When the request arrived (for the timing report). */
  startedAt?: number;
  /** Lookups the route already started in parallel with its own queries. */
  prefetch?: { brain?: Promise<BrainEndpoint | null>; memories?: Promise<MemoryRow[]> };
  message: string;
  /** Per-user preferred primary AI provider (from Settings); overrides env default. */
  preferredProvider?: string | null;
  /** Which internal agent is driving: "ev" (marketing) or "darwin" (lead-gen/CRM). */
  agent?: "ev" | "darwin" | "mike" | "robin" | "aston" | "friday";
}

const MAX_STEPS = 8;

/**
 * The JARVIS agent loop. Provider-agnostic: it loads memory, builds the system
 * prompt, and hands the tool registry to whichever model is configured. The
 * model chooses tools dynamically — no command matching here.
 */
export async function* runAgent(
  input: AgentInput,
): AsyncGenerator<AgentEvent, void, unknown> {
  // Your own Ollama brain (unlimited) leads whenever the PC gateway is online.
  // Looked up in parallel with the prompt's own data (awaited below).
  const startedAt = input.startedAt ?? Date.now();
  const brainLookup = input.prefetch?.brain ?? getLiveBrain(input.userId).catch(() => null);
  const db = getDb();

  const isEv = input.agent === "ev";
  const isDarwin = input.agent === "darwin";
  const isMike = input.agent === "mike";
  const isRobin = input.agent === "robin";
  const isAston = input.agent === "aston";
  const isFriday = input.agent === "friday";

  // "pull up NiftyBees chart / the whole analysis" → its page opens NOW (no brain round-trip), then the short read-out.
  const market = !input.agent ? marketShortcut(input.message) : null;
  if (market) {
    yield { type: "activity", label: "Pulling up the market" };
    const url = marketPageUrl(market);
    const edge = openInEdge(url, { app: true });
    yield { type: "open", url, label: `${market} analysis`, ...(edge ? { opened: "edge" as const } : {}) };
    try {
      const r = await marketReport(market, fetch, { kiteUserId: input.userId });
      const pos = await myPosition(input.userId, market, r);
      yield { type: "tool", name: "market_page", status: "ok", summary: r.summary.slice(0, 300) };
      yield { type: "done", text: spokenReport(r) + (pos ? ` You hold ${pos.units} units at ₹${pos.avg} — ${pos.pnl >= 0 ? "up" : "down"} ₹${Math.abs(pos.pnl).toLocaleString("en-IN")}; at the stop you'd give back ₹${Math.abs(pos.atStop).toLocaleString("en-IN")}, at target you'd add ₹${pos.atTarget.toLocaleString("en-IN")}.` : "") };
    } catch (e) {
      yield { type: "tool", name: "market_page", status: "error", summary: String((e as Error).message).slice(0, 200) };
      yield { type: "done", text: `I opened the ${market} page, but the live prices didn't load yet — ${String((e as Error).message).slice(0, 140)}` };
    }
    return;
  }

  // "Remember that …" / "From now on …" is saved straight away, so it's kept
  // even if the model (especially a small local one) forgets to call the tool.
  let memoryNote = "";
  const fact = explicitMemory(input.message);
  let savedNow = false;
  if (fact) {
    const res = await saveMemory(input.userId, fact, { source: "user", replace: true }).catch(() => null);
    savedNow = !!res?.saved;
    if (res?.saved) yield { type: "tool", name: "memory", status: "ok", summary: `Saved to memory: ${fact}` };
    memoryNote = res?.saved || (res && res.reason === "duplicate")
      ? `\n\n(The user's latest message is already saved in long-term memory as: "${fact}". Just confirm briefly — don't call the memory tool for it.)`
      : res && res.reason === "secret"
        ? "\n\n(The user asked you to remember something that looks like a secret — it was NOT stored. Say so briefly.)"
        : "";
  }
  // Everything the user has told JARVIS — shared by every agent and every brain.
  const memoriesLookup = (!savedNow && input.prefetch?.memories) || loadMemories(input.userId, 60).catch(() => []);

  let system: string;
  if (isEv) {
    // EV's marketing brain: its own personality, mission, memory + honesty rules.
    const [memory, igCreds] = await Promise.all([
      memorySummary(input.userId),
      resolveIgCreds(input.userId).catch(() => null),
    ]);
    system = buildEvSystemPrompt({
      userDisplayName: input.displayName,
      timezone: input.timezone,
      memory,
      darwinAvailable: darwinConfigured() || true, // DARWIN is now internal
      instagramAvailable: !!igCreds,
      imageAvailable: capabilities.evImage,
      videoAvailable: capabilities.evVideo,
      claudeMedia: env.evMediaProvider === "claude",
    });
  } else if (isDarwin) {
    // DARWIN's lead-gen/CRM brain — real data only.
    const [leads, dueFollowUps, emailReady] = await Promise.all([
      db.darwinLead.findMany({ where: { userId: input.userId }, select: { stage: true } }),
      db.darwinFollowUp.count({ where: { userId: input.userId, status: "pending", dueAt: { lte: new Date() } } }),
      emailChannelReady(input.userId).catch(() => false),
    ]);
    const byStage: Record<string, number> = {};
    for (const l of leads) byStage[l.stage] = (byStage[l.stage] ?? 0) + 1;
    const crmSummary = leads.length
      ? `CRM: ${leads.length} real leads (${Object.entries(byStage).map(([s, n]) => `${n} ${s}`).join(", ")}). ${dueFollowUps} follow-up(s) due now.`
      : "CRM is empty — no leads discovered yet. New searches require a direct user request.";
    system = buildDarwinSystemPrompt({
      userDisplayName: input.displayName,
      timezone: input.timezone,
      crmSummary,
      discoveryAvailable: !!env.geoapifyApiKey,
      emailAvailable: emailReady,
    });
  } else if (isMike) {
    // MIKE's market-analysis brain — every number must come from a tool result.
    const [settings, counts] = await Promise.all([
      loadMikeSettings(input.userId),
      db.mikeSignal.groupBy({ by: ["status"], where: { userId: input.userId }, _count: true }).catch(() => []),
    ]);
    const c = Object.fromEntries(counts.map((r) => [r.status, r._count]));
    system = buildMikeSystemPrompt({
      userDisplayName: input.displayName,
      timezone: input.timezone,
      newsAvailable: capabilities.search,
      settingsSummary: `Risk settings: ${settings.accountSize ? `account ${settings.accountSize} ${settings.currency}, ` : "account size not set, "}${settings.riskPct}% per trade, ${settings.maxDailyRiskPct}% max per day, minimum confidence ${settings.minConfidence}, minimum R:R 1:${settings.minRiskReward}. Default timeframe ${settings.defaultTimeframe}. Watchlist: ${settings.watchlist.join(", ")}.`,
      journalSummary: `Journal: ${(c.open ?? 0) + (c.triggered ?? 0)} open setup(s), ${c.won ?? 0} won, ${c.lost ?? 0} lost, ${c.expired ?? 0} expired, ${c.no_trade ?? 0} no-trade decisions.`,
    });
  } else if (isRobin) {
    // RUBIN's sales brain — the live CRM snapshot, nothing else from other agents.
    // The snapshot is a bonus: if it can't be built, Rubin still answers (its tools read the CRM).
    const tz = validTz(input.timezone);
    const nowLocal = new Date().toLocaleString("en-IN", { timeZone: tz, weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit" });
    let crmSummary = "CRM snapshot unavailable right now — use the robin_* tools to read the CRM.";
    let servicesSummary = "unknown — ask before quoting";
    try {
      const [ov, services] = await Promise.all([robinOverview(input.userId), listRobinServices(input.userId)]);
      const c = ov.counts;
      const m = (v: number) => robinMoney(v, ov.currency);
      crmSummary = c.total
        ? `${c.total} leads. By stage: ${ov.nodes.filter((n) => n.count).map((n) => `${n.label} ${n.count}${n.value ? ` (${m(n.value)})` : ""}`).join(", ")}. Pipeline value ${m(c.pipelineValue)}; revenue won ${m(c.revenueWon)} from ${c.clients} client(s). Today: ${ov.today.followUps} follow-up(s), ${ov.today.overdue} overdue, ${ov.today.demos} demo(s), ${ov.today.quotations} quotation(s) awaiting a response, ${ov.today.highPriority} high-priority lead(s) not contacted.${ov.overdueAdvice ? ` ${ov.overdueAdvice}` : ov.next ? ` Next: ${ov.next.name} — ${ov.next.text} (${ov.next.why}).` : ""}`
        : "The CRM is empty — no leads yet. DARWIN's leads arrive automatically once it finds businesses.";
      servicesSummary = services.filter((s) => s.active).map((s) => `${s.name}: ${s.price != null ? `${m(s.price)}${s.unit ? ` ${s.unit}` : ""}` : "price not set"}`).join("; ") || "none";
    } catch (e) {
      console.error("[agent] robin CRM snapshot failed:", e);
    }
    system = buildRobinSystemPrompt({ userDisplayName: input.displayName, timezone: tz, nowLocal, crmSummary, servicesSummary });
  } else if (isAston) {
    // ASTON's designer brain: its demos and today's plan, nothing invented.
    const [sites, plan] = await Promise.all([
      db.astonSite.findMany({ where: { userId: input.userId }, orderBy: { updatedAt: "desc" }, take: 5, select: { name: true, kind: true, currentVersion: true, approvedVersion: true } }).catch(() => []),
      todayPlanSummary(input.userId).catch(() => null),
    ]);
    system = buildAstonSystemPrompt({
      userDisplayName: input.displayName, timezone: validTz(input.timezone),
      demosSummary: sites.length ? sites.map((s) => `${s.name} (${s.kind}, v${s.currentVersion}${s.approvedVersion ? `, v${s.approvedVersion} approved` : ""})`).join("; ") : "No demos yet.",
      planSummary: plan ?? "Today's marketing plan isn't ready yet.",
    });
  } else if (isFriday) {
    // FRIDAY's own brain: its projects, nothing invented.
    const projects = await db.fridayProject.findMany({ where: { userId: input.userId }, orderBy: { updatedAt: "desc" }, take: 6, select: { name: true, activeVersion: true } }).catch(() => []);
    system = buildFridaySystemPrompt({
      userDisplayName: input.displayName, timezone: validTz(input.timezone),
      projectsSummary: projects.length ? projects.map((p) => `${p.name} (v${p.activeVersion})`).join("; ") : "No projects yet.",
      blender: !!findBlender(),
    });
  } else {
    system = buildSystemPrompt({
      assistantName: input.assistantName,
      userDisplayName: input.displayName,
      timezone: input.timezone,
      memories: await memoriesLookup,
    });
  }
  if (isEv || isDarwin || isMike || isRobin || isAston || isFriday) {
    // EV, DARWIN and MIKE share JARVIS's memory of the user (preferences, business…).
    system += memoryPromptBlock(await memoriesLookup,
      `# What you know about ${input.displayName || "the user"} (shared memory with JARVIS — use it to personalise; never contradict it)`);
  }
  const manualName = isEv ? "EV" : isDarwin ? "DARWIN" : isMike ? "MIKE" : isRobin ? "ROBIN" : isAston ? "ASTON" : isFriday ? "FRIDAY" : (input.assistantName || "JARVIS");
  const systemBase = system;
  system += await operatorPromptFor(input.userId, manualName).catch((e) => { console.error("[agent] operating manual failed:", e); return ""; });
  system += memoryNote;
  // small-allowance plans (Groq free: 8,000 tokens a minute) get the manual's core instead of all of it
  const systemLean = systemBase + (await operatorPromptFor(input.userId, manualName, { compact: true }).catch(() => "")) + memoryNote;

  const brain = await brainLookup;
  const brainPick = agentConfigs(isEv ? "ev" : isDarwin ? "darwin" : isMike ? "mike" : isRobin ? "robin" : isAston ? "aston" : isFriday ? "friday" : "jarvis", brain, input.preferredProvider);
  if (!brainPick.configs.length) {
    yield { type: "error", message: brainPick.missing ?? "No AI provider is configured." };
    return;
  }
  let configs = brainPick.configs;
  // the paid brain (AI Credits) stops for the month at JARVIS_MONTHLY_BUDGET_INR: the other brains answer until the 1st
  if (configs[0].provider === PAID && !(await paidAllowed())) {
    console.warn("[agent] AI Credits monthly budget reached — using the other brains");
    try { configs = getAiConfigs("groq", brain); } catch { configs = []; }
    if (!configs.length) { yield { type: "error", message: PAID_STOPPED }; return; }
  }
  const tools = availableTools(isEv ? "ev" : isDarwin ? "darwin" : isMike ? "mike" : isRobin ? "robin" : isAston ? "aston" : isFriday ? "friday" : undefined);
  const activityQueue: string[] = [];
  const ctx: ToolContext = {
    userId: input.userId,
    timezone: validTz(input.timezone), // a blank / Windows-style zone ("India Standard Time") would break date formatting in tools
    activity: (label) => activityQueue.push(label),
  };

  // Try each configured provider in order. If one fails BEFORE producing any
  // output (e.g. rate-limited), fall back to the next — but never re-run after
  // text or a tool has already been committed (avoids duplicate side effects).
  const failures: string[] = []; // "Ollama: didn't answer in 150s" — shown if all fail
  // Skip providers that just rate-limited us / rejected the key — retrying them
  // on every message only adds a wasted round trip before the one that answers.
  const now = Date.now();
  // Gemini models run out of the day's free quota or get overloaded one by one: line up its other models too
  const withBackups = configs.flatMap((c) => c.provider !== "gemini" ? [c] : [...new Set([c.model, ...geminiTextBackups()])].map((model) => ({ ...c, model })));
  const available = withBackups.filter((c) => (parkedUntil.get(parkKey(c)) ?? 0) <= now);
  if (!available.length && configs[0]?.provider === "aicredits") {
    yield { type: "error", message: "AI Credits is cooling down after a failed request. Try again later." };
    return;
  }
  const chain = available.length ? available : withBackups;
  let setupMs = -1;
  let firstWordAt: number | null = null;
  const timing = (cfg: AiConfig): AgentEvent => ({
    type: "timing", provider: cfg.provider, model: cfg.model,
    setupMs: Math.max(0, setupMs), firstWordMs: firstWordAt ? firstWordAt - startedAt : null, totalMs: Date.now() - startedAt,
  });
  // Groq's "request too large" (its free plan's per-minute allowance): the same brain once more, leaner
  let shrinkNext = false;
  for (let i = 0; i < chain.length; i++) {
    const cfg = chain[i];
    const shrink = shrinkNext; shrinkNext = false;
    const paid = cfg.provider === PAID;
    // The local (Ollama) brain re-reads everything it's sent on a CPU, so give it
    // a short recent history and a tighter reply budget. Cloud gets a longer
    // (but still bounded) window: less to read = a faster first word and fewer
    // free-tier "tokens per minute" rate limits.
    const local = cfg.provider === "ollama";
    // Groq's free plan allows ~8,000 tokens a minute: the manual's core, short tool descriptions, less history
    const tight = cfg.provider === "groq" && env.groqTight;
    const total = input.historyTotal ?? input.history.length;
    const s: SharedCtx = {
      system: tight ? systemLean : system,
      tools: tight ? (shrink ? pickToolsLean(tools, input.message) : pickTools(tools, input.message, input.history.filter((m) => m.role === "user").map((m) => String(m.content)))) : tools,
      tight, ctx, activityQueue, model: cfg.model, provider: cfg.provider,
      // Spoken answers are short; a CPU writes only a few tokens a second.
      // Groq free counts the reserved answer space against its 8,000 tokens a minute too
      maxTokens: paid ? maxOutputTokens() : local ? 512 : tight ? 900 : 2048,
      // Headers arrive at once from the gateway, so the limit JARVIS enforces is
      // "time until the FIRST WORD" — then it falls back to the cloud.
      // …and the PC bridges (Claude / Google / Codex): if the bridge is stuck or out of usage, Groq answers
      // after this instead of the dashboard sitting on "processing" for minutes (CLAUDE_FIRST_WORD_MS)
      firstTokenMs: local ? cfg.timeoutMs : BRIDGES.has(cfg.provider) ? bridgeFirstWordMs() : undefined,
      laterTokenMs: BRIDGES.has(cfg.provider) ? Math.max(bridgeFirstWordMs(), 120_000) : undefined,
      leanTools: local || tight,
      // gpt-oss "thinks" before answering; a low effort keeps the first word quick.
      reasoningEffort: /gpt-oss/i.test(cfg.model) && ["groq", "cerebras"].includes(cfg.provider) && !["none", "off", "default"].includes(env.reasoningEffort)
        ? env.reasoningEffort : undefined,
    };
    const turnInput = {
      ...input,
      history: local
        ? trimHistoryForLocal(input.history, env.ollamaHistory, 1200, total)
        : tight ? (shrink ? trimHistoryForLocal(input.history, 1, 400, total) : trimHistoryForLocal(input.history, 4, 800, total))
        : trimHistoryForLocal(input.history, 16, 2000, total),
    };
    let committed = false;
    if (setupMs < 0) setupMs = Date.now() - startedAt;
    yield { type: "provider", name: cfg.provider };
    const gen =
      cfg.kind === "anthropic"
        ? anthropicLoop(getAnthropicClient(cfg), turnInput, s)
        : openaiLoop(getOpenAiClient(cfg), turnInput, s);
    let outChars = 0, rounds = 1; // every tool result sends the whole conversation again
    const toolChars = () => s.tools.reduce((a, t) => a + t.name.length + t.description.length + JSON.stringify(t.inputSchema).length, 0);
    const bill = () => {
      if (!paid) return;
      const inChars = s.system.length + toolChars() + turnInput.history.reduce((a, m) => a + String(m.content ?? "").length, 0) + String(input.message ?? "").length;
      void recordPaid(input.userId, "chat", Math.ceil(inChars / 4) * rounds, Math.ceil(outChars / 4) + 20);
    };
    try {
      for await (const ev of gen) {
        if (ev.type === "text" || ev.type === "tool" || ev.type === "navigate" || ev.type === "open" || ev.type === "open_app") {
          committed = true;
          firstWordAt ??= Date.now();
        }
        if (ev.type === "tool") rounds++;
        if (paid && ev.type === "text") outChars += ev.delta.length;
        if (ev.type === "done") { bill(); yield timing(cfg); yield ev; return; }
        yield ev;
      }
      bill();
      yield timing(cfg);
      return;
    } catch (err) {
      if (cfg.provider === "aicredits") {
        if (committed) bill();
        const park = parkFor(err, cfg.provider);
        if (park) parkedUntil.set(parkKey(cfg), Date.now() + park);
        yield { type: "error", message: creditsError(err, input.signal).message };
        return;
      }
      // one short line (the next provider usually answers); no stack trace / headers dump
      const why = String((err as { status?: number })?.status ?? "") + " " + String((err as Error)?.message ?? err).replace(/\s+/g, " ").slice(0, 160);
      if (tight && !shrink && !committed && (err as { status?: number })?.status === 413) {
        console.warn(`[agent] ${cfg.provider} said the request was too large — retrying with fewer tools and less history`);
        shrinkNext = true; i--; continue;
      }
      console.warn(`[agent] ${cfg.provider} (${cfg.model}) skipped: ${why.trim()}${i + 1 < chain.length ? " — trying the next brain" : ""}`);
      const park = parkFor(err, cfg.provider);
      if (park) parkedUntil.set(parkKey(cfg), Date.now() + park);
      failures.push(`${label(cfg.provider)}: ${shortReason(err, s.firstTokenMs ?? cfg.timeoutMs)}`);
      const next = chain[i + 1];
      if (!committed && next) {
        yield { type: "activity", label: `${label(cfg.provider)} ${shortReason(err, s.firstTokenMs ?? cfg.timeoutMs)} — switching to ${label(next.provider)}…` };
        continue;
      }
      // Several providers tried → say what happened to EACH, not just the last.
      yield { type: "error", message: failures.length > 1 && !committed ? `No AI provider could answer — ${failures.join(" · ")}.` : aiErrorMessage(err) };
      return;
    }
  }
}

const AGENT_NAMES = { jarvis: "JARVIS", ev: "EV", darwin: "DARWIN", mike: "MIKE", robin: "RUBIN", aston: "ASTON", friday: "FRIDAY" } as const;

const PROVIDER_NAMES: Record<string, string> = { aicredits: "AI Credits", groq: "Groq", gemini: "Gemini", ollama: "your PC brain (Ollama)", cerebras: "Cerebras", openrouter: "OpenRouter", openai: "OpenAI", anthropic: "Claude (API)", claude: "Claude on your PC", antigravity: "Google on your PC (Antigravity plan)", codex: "Codex on your PC (ChatGPT plan)" };
const KEY_HINT: Record<string, string> = { groq: "GROQ_API_KEY (free at console.groq.com)", gemini: "GEMINI_API_KEY (free at aistudio.google.com/apikey)" };

/**
 * Where Claude on your PC goes in an agent's list. Pure (tested).
 *   all      → first ("CLAUDE_FOR_ALL_AGENTS=1")
 *   fallback → right after the first brain, so a Groq limit falls to Claude
 * Lists that already name claude, or are "auto", are left alone.
 */
/** Google on your PC (your Antigravity plan) goes right after Claude — or right after the first brain. Pure (tested). */
export function withGoogle(list: string[], on: boolean): string[] {
  if (!on || list.includes("antigravity") || list.includes("auto") || !list.length) return list;
  const i = list.indexOf("claude");
  const at = i >= 0 ? i + 1 : 1;
  return [...list.slice(0, at), "antigravity", ...list.slice(at)];
}

/** Codex on your PC (your ChatGPT plan) goes right after Google — else after Claude, else after the first brain. Pure (tested). */
export function withCodex(list: string[], on: boolean): string[] {
  if (!on || list.includes("codex") || list.includes("auto") || !list.length) return list;
  const g = list.indexOf("antigravity"), c = list.indexOf("claude");
  const at = g >= 0 ? g + 1 : c >= 0 ? c + 1 : 1;
  return [...list.slice(0, at), "codex", ...list.slice(at)];
}

/** ASTON's brains: Codex on your PC first, then Claude — not Groq, so a build never uses up Groq's free limit that your chat needs (ASTON_BRAIN_ORDER). null = off. Pure (tested). */
export function astonOrder(e: NodeJS.ProcessEnv = process.env): string[] | null {
  const raw = (e.ASTON_BRAIN_ORDER ?? "").trim();
  if (/^(off|0|false|no)$/i.test(raw)) return null;
  const list = (raw || "claude,claude2,codex").toLowerCase().split(/[\s,>]+/).filter((p) => p && p !== "auto" && p !== "gemini" && p !== "groq" && p !== "antigravity");
  return list.length ? [...new Set(list)] : null;
}

/** The brains, in order, for every agent (BRAIN_ORDER; default Claude → Groq → Codex). null = off. Pure (tested). */
export function brainOrder(e: NodeJS.ProcessEnv = process.env): string[] | null {
  const raw = (e.BRAIN_ORDER ?? "").trim();
  if (/^(off|0|false|no|legacy)$/i.test(raw)) return null;
  // only your two Claude accounts, then Codex — never Groq, Gemini or Antigravity
  const list = (raw || "claude,claude2,codex").toLowerCase().split(/[\s,>]+/).filter(Boolean).filter((p) => !["auto", "groq", "gemini", "antigravity"].includes(p));
  return list.length ? [...new Set(list)] : ["claude", "claude2", "codex"];
}

/** Backup brains used only when none of BRAIN_ORDER's PC brains is reachable (CLOUD_BRAIN_FALLBACK; default none). Pure (tested). */
export function cloudFallback(e: NodeJS.ProcessEnv = process.env): string[] {
  const raw = (e.CLOUD_BRAIN_FALLBACK ?? "").trim().toLowerCase();
  if (!raw || /^(off|0|false|no)$/.test(raw)) return [];
  return [...new Set(raw.split(/[\s,>]+/).filter((p) => ["groq", "gemini", "ollama"].includes(p)))];
}

export function withClaude(own: string[], o: { all: boolean; fallback: boolean }): string[] {
  if (own.includes("claude") || own.includes("auto")) return own;
  if (o.all) return ["claude", ...own];
  if (o.fallback && own.length) return [own[0], "claude", ...own.slice(1)];
  return own;
}

/**
 * Which brain(s) each agent runs on (set per agent in env):
 *   JARVIS → JARVIS_PROVIDER, default "groq,gemini" = Groq, Gemini as backup
 *   EV     → EV_PROVIDER,     default "groq,gemini" = Groq, Gemini as backup
 *   DARWIN → DARWIN_PROVIDER, default "groq,gemini" = Groq, Gemini as backup
 *   MIKE   → MIKE_PROVIDER,   default "groq,gemini" = Groq, Gemini as backup
 *   RUBIN  → ROBIN_PROVIDER,  default "groq,gemini" = Groq, Gemini as backup
 *   ASTON  → ASTON_PROVIDER,  default "groq,gemini" = Groq, Gemini as backup
 * A provider id (or a comma list) means those providers in that order and
 * nothing else. "auto" = every configured provider, fastest first (JARVIS also
 * honours the per-user Settings pick). If none of them is set up, `missing`
 * says exactly what to do instead of quietly using something else.
 */
export function agentConfigs(
  agent: keyof typeof AGENT_NAMES,
  brain: BrainEndpoint | null,
  preferred?: string | null,
): { configs: AiConfig[]; missing?: string } {
  const pick = agent === "ev" ? env.evProvider : agent === "darwin" ? env.darwinProvider : agent === "mike" ? env.mikeProvider : agent === "robin" ? env.robinProvider : agent === "aston" ? env.astonProvider : agent === "friday" ? env.fridayProvider : env.jarvisProvider;
  const own = pick.split(/[\s,>]+/).filter(Boolean);
  // CLAUDE_FOR_ALL_AGENTS=1 → Claude on your PC first for every agent; its own list stays as the backup
  // …then Google on your PC (Antigravity plan) right after Claude, when its bridge is running
  // …then Codex on your PC (ChatGPT plan) after Google
  // BRAIN_ORDER (default "claude,groq,codex"): the same fixed order for every agent — Claude first, then
  // Groq, then Codex; never Gemini. BRAIN_ORDER=off goes back to each agent's own list.
  // ASTON (building websites/apps): Codex first (ASTON_BRAIN_ORDER, default codex,claude,groq)
  const fixed = agent === "aston" ? astonOrder() ?? brainOrder() : brainOrder();
  // Explicit AI Credits selection must also bypass the default PC bridge order.
  if ((agent === "jarvis" && preferred === "aicredits") || own[0] === "aicredits" ||
      fixed?.[0] === "aicredits" || (agent === "jarvis" && !preferred && env.aiProvider === "aicredits")) {
    try { return { configs: getAiConfigs("aicredits") }; }
    catch { return { configs: [], missing: "Check AI_CREDITS_API_KEY and the HTTPS AI_CREDITS_BASE_URL." }; }
  }
  const picks = fixed ?? withCodex(withGoogle(withClaude(own, { all: env.claudeForAllAgents, fallback: env.claudeFallback }), !!(env.googleBridgeUrl && env.googleBridgeKey)), !!(env.codexBridgeUrl && env.codexBridgeKey));
  if (picks.includes("auto")) {
    try { return { configs: getAiConfigs((agent === "jarvis" && preferred) || undefined, brain) }; }
    catch (e) { if (!(e instanceof AiNotConfiguredError)) throw e; return { configs: [], missing: `${AGENT_NAMES[agent]} has no AI key to answer with. Add ${KEY_HINT.groq} or ${KEY_HINT.gemini} to .env.local (or your Vercel environment variables), then restart.` }; }
  }
  const configs: AiConfig[] = [];
  for (const p of picks) {
    if (p === "aicredits") continue;
    // no provider configured at all → the plain "add a key" message below, not a crash
    let all: AiConfig[] = [];
    try { all = getAiConfigs(p, brain); } catch (e) { if (!(e instanceof AiNotConfiguredError)) throw e; }
    const c = all.find((x) => x.provider === p);
    if (c && !configs.some((x) => x.provider === c.provider)) configs.push(c);
  }
  // no PC brain reachable (e.g. the phone app on Vercel): CLOUD_BRAIN_FALLBACK=groq,gemini answers instead — off unless set
  if (!configs.length) for (const p of cloudFallback()) {
    let all: AiConfig[] = [];
    try { all = getAiConfigs(p, brain); } catch (e) { if (!(e instanceof AiNotConfiguredError)) throw e; }
    const c = all.find((x) => x.provider === p);
    if (c && !configs.some((x) => x.provider === c.provider)) configs.push(c);
  }
  // ASTON's builds are marked, so the PC bridges always keep a slot free for your chat
  if (configs.length) return { configs: agent === "aston" ? configs.map((c) => (BRIDGES.has(c.provider) ? { ...c, headers: { ...(c.headers ?? {}), "x-jarvis-lane": "build" } } : c)) : configs };
  const name = AGENT_NAMES[agent];
  // Claude only added as the backup brain doesn't belong in the "add a key" message
  if (!env.claudeForAllAgents && !own.includes("claude")) picks.splice(0, picks.length, ...own);
  const names = picks.map((p) => PROVIDER_NAMES[p] ?? p);
  return {
    configs,
    missing: picks.length === 1 && picks[0] === "claude"
      ? `${name} runs only on Claude on your PC, and the Claude bridge isn't connected right now. On your PC, start it with "npm run claude" in the edith folder (or "npm run local"), or add a backup like ${agent.toUpperCase()}_PROVIDER=claude,groq,gemini.`
      : picks.length === 1 && picks[0] === "ollama"
      ? `${name} runs only on your PC brain (Ollama), and it isn't connected right now. On your PC, start it with "npm run brain" (or "npm run local") and ask again.`
      : picks.every((p) => KEY_HINT[p])
        ? `${name} runs on ${names.join(" (with ")}${names.length > 1 ? " as backup)" : ""}, and none of them is set up. Add ${picks.map((p) => KEY_HINT[p]).join(" or ")} to your Vercel environment variables or .env.local, then restart.`
        : `${name} is set to use only ${names.join(", ")}, but none of them is configured.`,
  };
}

// provider+model → time until which it's skipped (per server instance).
const parkedUntil = new Map<string, number>();
const parkKey = (c: AiConfig) => `${c.provider}:${c.model}`;
/** Other Gemini models for chat when the main one is out of quota / overloaded (GEMINI_FALLBACK_MODELS=a,b). */
export function geminiTextBackups(e: NodeJS.ProcessEnv = process.env): string[] {
  const own = (e.GEMINI_FALLBACK_MODELS || "").split(/[\s,]+/).filter(Boolean);
  return own.length ? own : ["gemini-flash-latest", "gemini-flash-lite-latest"];
}

/** How long to skip a provider after this error (0 = don't). */
const BRIDGES = new Set(["claude", "claude2", "antigravity", "codex"]);
/** How long to wait for a PC bridge's first word before the next brain answers. Pure (tested). */
export function bridgeFirstWordMs(e: NodeJS.ProcessEnv = process.env): number {
  const n = Number((e.CLAUDE_FIRST_WORD_MS ?? "").trim());
  return Number.isFinite(n) && n >= 5_000 ? Math.min(n, 300_000) : 40_000;
}

export function parkFor(err: unknown, provider = ""): number {
  const e = err as { status?: number; headers?: Record<string, string> | Headers };
  // a PC bridge that didn't answer in time: skip it for 5 minutes so the next replies are instant
  // (one slow answer used to lock it out for 5 minutes → "no AI could answer" for everything after; now 1 minute)
  if (BRIDGES.has(provider) && (err as Error)?.name === "FirstTokenTimeout") return 60_000;
  // Claude's plan limit lasts hours/days: check again every 10 minutes (Google answers meanwhile), not every reply
  if ((provider === "claude" || provider === "claude2" || provider === "antigravity" || provider === "codex") && e?.status === 429) return 10 * 60_000;
  const h = e?.headers as any;
  const retryAfter = Number(typeof h?.get === "function" ? h.get("retry-after") : h?.["retry-after"]);
  if (e?.status === 429) return Math.min(Math.max(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 20_000, 5_000), 10 * 60_000);
  if (e?.status === 401 || e?.status === 403 || e?.status === 404) return 10 * 60_000; // bad key / model gone
  if (e?.status === 503) return 2 * 60_000; // overloaded right now
  if (e?.status === 413) return 60_000; // this request is too big for the plan's per-minute allowance
  if (e?.status === 402) return 30 * 60_000; // needs billing
  return 0;
}

function label(provider: string): string {
  return provider.charAt(0).toUpperCase() + provider.slice(1);
}

interface SharedCtx {
  system: string;
  tools: ToolDefinition[];
  ctx: ToolContext;
  activityQueue: string[];
  model: string;
  /** Reply budget per step (smaller for the local brain = faster answers). */
  maxTokens?: number;
  /** Give up (and fall back) if no text/tool call arrives within this time. */
  firstTokenMs?: number;
  /** after a tool has run there is no other brain to hand over to: wait this long instead (PC bridges: 2 min) */
  laterTokenMs?: number;
  /** Shorter tool descriptions — less for a local model to read each turn. */
  leanTools?: boolean;
  /** a small per-minute allowance (Groq free): parameter descriptions are left out too */
  tight?: boolean;
  /** reasoning_effort for reasoning models (e.g. gpt-oss on Groq/Cerebras). */
  reasoningEffort?: string;
  /** Which provider is answering (some validate tool arguments themselves). */
  provider?: string;
}

/** First sentence of a tool description (the local model's prompt is read on a CPU). */
const firstSentence = (d: string) => (d.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? d).trim();

class FirstTokenTimeout extends Error {
  constructor(ms: number) {
    super(`timed out — no reply within ${Math.round(ms / 1000)}s`);
    this.name = "FirstTokenTimeout";
  }
}

/** Runs one tool call and yields the corresponding events; returns the result string for the model. */
async function* runOneTool(
  name: string,
  rawInput: unknown,
  s: SharedCtx,
  userId: string,
): AsyncGenerator<AgentEvent, { content: string; isError: boolean }, unknown> {
  const tool = getTool(name);
  if (!tool) {
    return { content: `Unknown tool: ${name}`, isError: true };
  }
  yield { type: "activity", label: tool.activityLabel };
  const started = Date.now();
  let emailId = ""; // set when this call sends an email
  try {
    const parsed = tool.schema.parse(dropNullArgs(rawInput));
    // Announce an outgoing email BEFORE sending, so the user watches it being
    // written while the real send runs (a failed preview never blocks the send).
    const preview = tool.emailPreview ? await Promise.resolve(tool.emailPreview(parsed, s.ctx)).catch(() => null) : null;
    if (preview) {
      emailId = `mail_${started.toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      yield { type: "email", id: emailId, phase: "sending", ...preview };
    }
    const result = await tool.execute(parsed, s.ctx);

    while (s.activityQueue.length) {
      yield { type: "activity", label: s.activityQueue.shift()! };
    }
    const data = result.data as Record<string, unknown> | undefined;
    if (data && typeof data.navigate === "string") {
      yield { type: "navigate", path: data.navigate };
    }
    const job = data?.job as { id?: unknown; agent?: unknown; title?: unknown; status?: unknown } | undefined;
    if (job && typeof job.id === "string") {
      yield { type: "job", id: job.id, agent: String(job.agent ?? ""), title: String(job.title ?? ""), status: String(job.status ?? "") };
    }
    const ap = data?.astonPreview as { siteId?: unknown; version?: unknown; url?: unknown; title?: unknown; mode?: unknown } | undefined;
    if (ap && typeof ap.siteId === "string" && typeof ap.url === "string" && ap.url.startsWith("/p/")) {
      yield { type: "artifact", kind: "aston", siteId: ap.siteId, version: Number(ap.version) || 0, url: ap.url, title: String(ap.title ?? "Preview"), mode: ap.mode === "walk" ? "walk" : "open" };
    }
    const ch = data?.chart as { asset?: unknown; timeframe?: unknown; title?: unknown } | undefined;
    if (ch && typeof ch.asset === "string" && ch.asset) {
      yield { type: "artifact", kind: "chart", asset: ch.asset.slice(0, 60), timeframe: String(ch.timeframe ?? "1h"), title: String(ch.title ?? ch.asset).slice(0, 80) };
    }
    if (data && Array.isArray(data.openApp)) {
      yield { type: "open_app", names: (data.openApp as unknown[]).map(String).slice(0, 4) };
    }
    const pm = data?.pendingMedia as { kind?: unknown; projectId?: unknown; label?: unknown; fallback?: { prompt: string; seconds?: number; aspect?: "square" | "portrait" | "landscape" } } | undefined;
    if (pm && (pm.kind === "image" || pm.kind === "video") && typeof pm.projectId === "string") {
      const fb = pm.fallback && typeof pm.fallback.prompt === "string" ? { prompt: pm.fallback.prompt.slice(0, 1500), seconds: pm.fallback.seconds, aspect: pm.fallback.aspect } : undefined;
      yield { type: "pending_media", kind: pm.kind, projectId: pm.projectId, label: String(pm.label ?? "").slice(0, 80), ...(fb ? { fallback: fb } : {}) };
    }
    if (data && typeof data.openUrl === "string") {
      // on the laptop: straight into its own Edge window (the console / orb then don't open it again)
      const edge = openInEdge(data.openUrl, { app: data.edgeApp === true });
      yield { type: "open", url: data.openUrl, label: String(data.label ?? "link"), ...(edge ? { opened: "edge" as const } : {}) };
    }
    if (tool.name === "quotation_prepare" && data?.print) yield { type: "quote", print: data.print };
    if ((tool.name === "zepto" || tool.name === "zepto_order") && data) {
      if (data.receipt) yield { type: "zepto", phase: "bill", receipt: data.receipt };
      if (tool.name === "zepto_order" && data.placed === true) yield { type: "zepto", phase: "placed" };
    }
    if (tool.name === "swiggy_order" && data) {
      yield data.placed === true ? { type: "swiggy", phase: "placed" } : { type: "swiggy", phase: "checkout", bill: data.bill };
    } else if (tool.name === "swiggy") {
      const ri = rawInput as { domain?: unknown; name?: unknown } | null;
      if ((ri?.domain === "food" || ri?.domain === "im") && typeof ri.name === "string") yield { type: "swiggy", phase: "step", step: ri.name.slice(0, 60) };
      // the cart came with Swiggy's bill already: show it now, whatever the brain does next
      const co = (data as { checkout?: { bill?: unknown } } | null)?.checkout;
      if (co?.bill) yield { type: "swiggy", phase: "checkout", bill: co.bill };
    }
    if (data && typeof data.cloudTaskId === "string") {
      yield { type: "cloud_task", id: data.cloudTaskId, liveUrl: typeof data.liveUrl === "string" && data.liveUrl.startsWith("https://") ? data.liveUrl : null };
    }
    if (data && Array.isArray(data.links)) {
      for (const l of data.links as { url?: unknown; label?: unknown }[]) {
        if (typeof l?.url === "string" && l.url.startsWith("https://")) yield { type: "link", url: l.url, label: String(l.label ?? "link") };
      }
    }
    if (emailId) {
      // "Sent" only when the tool confirms the provider accepted it — never assumed.
      const confirmed = !!data && (data.sent === true || data.status === "sent");
      const gmailId = data && typeof data.gmailId === "string" ? data.gmailId : null;
      yield confirmed
        ? { type: "email", id: emailId, phase: "sent", gmailId }
        : { type: "email", id: emailId, phase: "failed", error: result.summary ?? "The email wasn't sent." };
    }
    let popup: Popup | null = null;
    try { popup = popupFor(tool.name, rawInput, result.data, s.ctx.timezone); } catch { popup = null; }
    yield {
      type: "tool",
      name: tool.name,
      status: "ok",
      summary: result.summary ?? `${tool.name} completed.`,
      ...(popup ? { popup } : {}),
    };
    await logTool(userId, tool.name, rawInput, result.data, "ok", null, Date.now() - started);
    await recordToolActivity(userId, tool, rawInput, true, result.summary ?? null, null);
    return { content: JSON.stringify(result.data).slice(0, 12000), isError: false };
  } catch (err) {
    // wrong arguments → say exactly which fields, so the brain can fix them and retry;
    // anything else is printed in full on the server (the JARVIS window) for diagnosis
    const zodIssues = (err as { issues?: { path: (string | number)[]; message: string }[] })?.issues;
    if (!(err instanceof ToolError) && !Array.isArray(zodIssues)) console.error(`[agent] tool ${tool.name} failed:`, err);
    const message =
      err instanceof ToolError ? err.message
        : Array.isArray(zodIssues) ? `The ${tool.name} arguments didn't fit: ${zodIssues.slice(0, 6).map((i) => `${i.path.join(".") || "input"} — ${i.message}`).join("; ")}. Fix those fields and call it again.`
        : `The tool hit an unexpected error (${String((err as Error)?.message ?? err).split("\n").filter(Boolean).pop()?.slice(0, 160) ?? "unknown"}).`;
    if (emailId) yield { type: "email", id: emailId, phase: "failed", error: message };
    yield { type: "tool", name: tool.name, status: "error", summary: message };
    await logTool(userId, tool.name, rawInput, null, "error", message, Date.now() - started);
    await recordToolActivity(userId, tool, rawInput, false, null, message);
    return { content: message, isError: true };
  }
}

// --- Anthropic provider --------------------------------------------------
async function* anthropicLoop(
  client: Anthropic,
  input: AgentInput,
  s: SharedCtx,
): AsyncGenerator<AgentEvent, void, unknown> {
  const anthropicTools: Anthropic.Tool[] = s.tools.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: t.inputSchema as Anthropic.Tool.InputSchema,
  }));

  const messages: Anthropic.MessageParam[] = [
    ...input.history.map((m) => ({ role: m.role, content: m.content })),
    { role: "user" as const, content: input.message },
  ];

  let finalText = "";

  for (let step = 0; step < MAX_STEPS; step++) {
    let assistantMessage: Anthropic.Message;
    try {
      const stream = client.messages.stream({
        model: s.model,
        max_tokens: s.maxTokens ?? 2048,
        system: s.system,
        tools: anthropicTools,
        messages,
      });
      for await (const ev of stream) {
        if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") {
          finalText += ev.delta.text;
          yield { type: "text", delta: ev.delta.text };
        }
      }
      assistantMessage = await stream.finalMessage();
    } catch (err) {
      // Propagate to runAgent so it can fall back to the next provider.
      throw err;
    }

    messages.push({ role: "assistant", content: assistantMessage.content });
    const toolUses = assistantMessage.content.filter(
      (b): b is Anthropic.ToolUseBlock => b.type === "tool_use",
    );
    if (toolUses.length === 0) {
      yield { type: "done", text: finalText };
      return;
    }

    const toolResults: Anthropic.ToolResultBlockParam[] = [];
    for (const use of toolUses) {
      const res = yield* runOneTool(use.name, use.input, s, input.userId);
      toolResults.push({
        type: "tool_result",
        tool_use_id: use.id,
        content: res.content,
        is_error: res.isError,
      });
    }
    messages.push({ role: "user", content: toolResults });
  }
  yield { type: "done", text: finalText || "I couldn't complete that in the available steps." };
}

// --- OpenAI-compatible provider (Gemini / Groq / OpenAI) -----------------
async function* openaiLoop(
  client: OpenAI,
  input: AgentInput,
  s: SharedCtx,
): AsyncGenerator<AgentEvent, void, unknown> {
  const tools: OpenAI.Chat.Completions.ChatCompletionTool[] = s.tools.map((t) => ({
    type: "function",
    function: {
      name: t.name,
      description: s.leanTools ? firstSentence(t.description) : t.description,
      parameters: (() => {
        const schema = (s.tight ? stripSchema(t.inputSchema) : t.inputSchema) as Record<string, unknown>;
        return VALIDATES_TOOL_ARGS.has(s.provider ?? "") ? allowNullOptionals(schema) : schema;
      })(),
    },
  }));
  let toolRetry = false; // one retry when the provider rejects a malformed tool call

  const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
    { role: "system", content: s.system },
    ...input.history.map((m) => ({ role: m.role, content: m.content }) as any),
    { role: "user", content: input.message },
  ];

  let finalText = "";

  for (let step = 0; step < MAX_STEPS; step++) {
    let content = "";
    // Accumulate streamed tool calls by index. `extra` carries provider-specific
    // metadata (e.g. Gemini's thought_signature) that MUST be echoed back on the
    // follow-up turn or reasoning models reject the request.
    const toolCalls: { id: string; name: string; args: string; extra?: unknown }[] = [];

    const ac = new AbortController();
    const credits = s.provider === "aicredits";
    const signal = credits ? AbortSignal.any([ac.signal, ...(input.signal ? [input.signal] : [])]) : ac.signal;
    if (credits) signal.throwIfAborted();
    const deadline = credits ? setTimeout(() => ac.abort(), 45_000) : undefined;
    let timedOut = false;
    // first step: a quick first word (or the next brain answers); after tools ran, reading their results takes longer
    const limit = step === 0 ? s.firstTokenMs : (s.laterTokenMs ?? s.firstTokenMs);
    let waiting = limit
      ? setTimeout(() => { timedOut = true; ac.abort(); }, limit)
      : null;
    const gotFirstToken = () => { if (waiting) { clearTimeout(waiting); waiting = null; } };
    try {
      const stream = await client.chat.completions.create({
        model: s.model,
        max_tokens: s.maxTokens ?? 2048,
        tools,
        messages,
        stream: true,
        ...(s.reasoningEffort ? { reasoning_effort: s.reasoningEffort as "low" } : {}),
      }, { signal });

      for await (const chunk of stream) {
        if (credits && chunk.usage && Number.isSafeInteger(chunk.usage.total_tokens))
          console.info("[aicredits] tokens", chunk.usage.total_tokens);
        const delta = chunk.choices[0]?.delta;
        if (!delta) continue;
        if (delta.content || delta.tool_calls) gotFirstToken();
        if (delta.content) {
          content += delta.content;
          finalText += delta.content;
          yield { type: "text", delta: delta.content };
        }
        if (delta.tool_calls) {
          for (const tc of delta.tool_calls) {
            const idx = tc.index ?? 0;
            if (!toolCalls[idx]) toolCalls[idx] = { id: "", name: "", args: "" };
            if (tc.id) toolCalls[idx].id = tc.id;
            if (tc.function?.name) toolCalls[idx].name += tc.function.name;
            if (tc.function?.arguments) toolCalls[idx].args += tc.function.arguments;
            const extra = (tc as any).extra_content;
            if (extra) toolCalls[idx].extra = extra;
          }
        }
      }
      // An aborted SDK stream just ends quietly — make the timeout an error so
      // runAgent falls back to the next provider.
      if (credits && signal.aborted) throw new DOMException("Aborted", "TimeoutError");
      if (timedOut) throw new FirstTokenTimeout(limit!);
    } catch (err) {
      // The provider refused the model's tool call (e.g. a wrong argument type).
      // Nothing was shown yet, so ask once more with a reminder instead of failing.
      if (credits && ac.signal.aborted) throw new DOMException("Deadline", "TimeoutError");
      if (!credits && !timedOut && !toolRetry && !content && isToolCallRejection(err)) {
        toolRetry = true;
        console.warn(`[agent] ${s.provider} rejected a tool call — retrying once:`, (err as Error)?.message);
        messages.push({ role: "system", content: "Your last tool call had invalid arguments. Call the tool again with only the parameters you need — leave unused optional parameters out entirely (never null)." });
        step--;
        continue;
      }
      // Propagate to runAgent so it can fall back to the next provider.
      throw timedOut ? new FirstTokenTimeout(limit!) : err;
    } finally {
      clearTimeout(deadline);
      gotFirstToken();
    }

    const calls = toolCalls.filter((c) => c && c.name);
    if (calls.length === 0) {
      yield { type: "done", text: finalText };
      return;
    }

    // Record the assistant turn with its tool calls. Use "" not null — some
    // OpenAI-compatible providers (e.g. Gemini's compat endpoint) reject an
    // assistant message with null content on a tool-call turn (400).
    messages.push({
      role: "assistant",
      content: content || "",
      tool_calls: calls.map((c) => ({
        id: c.id || c.name,
        type: "function",
        function: { name: c.name, arguments: c.args || "{}" },
        // Preserve provider metadata (Gemini thought_signature) when present.
        ...(c.extra ? { extra_content: c.extra } : {}),
      })),
    } as any);

    for (const c of calls) {
      if (credits) input.signal?.throwIfAborted();
      let parsedArgs: unknown = {};
      try {
        parsedArgs = c.args ? JSON.parse(c.args) : {};
      } catch {
        parsedArgs = {};
      }
      const res = yield* runOneTool(c.name, parsedArgs, s, input.userId);
      messages.push({
        role: "tool",
        tool_call_id: c.id || c.name,
        content: res.content,
      });
    }
  }
  yield { type: "done", text: finalText || "I couldn't complete that in the available steps." };
}

/** One short phrase per failed provider (for the combined "all failed" message). */
function shortReason(err: unknown, timeoutMs?: number): string {
  const e = err as { status?: number; name?: string; message?: string };
  if (e?.name === "APIConnectionTimeoutError" || e?.name === "FirstTokenTimeout" || /timed? ?out/i.test(e?.message ?? "")) {
    return timeoutMs ? `didn't answer within ${Math.round(timeoutMs / 1000)}s` : "timed out";
  }
  if (e?.name === "APIConnectionError") return "unreachable";
  if (e?.status === 429) return "rate-limited (free limit reached)";
  if (e?.status === 401 || e?.status === 403) return "key rejected";
  if (e?.status === 402) return "needs billing";
  if (e?.status === 404) return "model not found";
  if (e?.status === 502 || e?.status === 530) return "unreachable";
  return e?.status ? `error ${e.status}` : "failed";
}

/** Maps provider SDK errors to honest, user-facing messages. */
function aiErrorMessage(err: unknown): string {
  const status = (err as { status?: number })?.status;
  if (status === 429) {
    return "The AI provider is rate-limiting requests (free-tier limit reached). Please wait a moment and try again.";
  }
  if (status === 401 || status === 403) {
    return "The AI provider rejected the API key. Check your API key configuration.";
  }
  // Try to extract the provider's own error message for clearer diagnostics.
  const anyErr = err as { message?: string; error?: { message?: string } };
  const detail = (anyErr?.error?.message || anyErr?.message || "").toString().slice(0, 200);
  if (status === 404) {
    return `The AI model wasn't found — check AI_MODEL / provider. ${detail}`.trim();
  }
  if (status === 400) {
    return `The AI provider rejected the request. ${detail}`.trim();
  }
  if (detail) return `AI error${status ? ` (HTTP ${status})` : ""}: ${detail}`;
  return "The AI service failed to respond. Please try again.";
}

/** Remember meaningful tool actions (and every failure) in the activity history. */
async function recordToolActivity(userId: string, tool: { name: string; agentScope?: string }, input: unknown, ok: boolean, summary: string | null, error: string | null) {
  const agent = tool.agentScope === "ev" ? "EV" : tool.agentScope === "darwin" ? "DARWIN" : tool.agentScope === "mike" ? "MIKE" : tool.agentScope === "robin" ? "RUBIN" : "JARVIS";
  const ev = describeToolEvent(tool.name, (input ?? {}) as Record<string, unknown>, agent, ok, summary, error);
  if (ev) await recordActivity(userId, { ...ev, agent, source: "tool", metadata: { tool: tool.name } });
}

async function logTool(
  userId: string,
  tool: string,
  input: unknown,
  output: unknown,
  status: "ok" | "error",
  error: string | null,
  durationMs: number,
) {
  try {
    await getDb().toolLog.create({
      data: {
        userId,
        tool,
        input: input as any,
        output: (output ?? undefined) as any,
        status,
        error,
        durationMs,
      },
    });
  } catch {
    /* logging must never break the request */
  }
}
