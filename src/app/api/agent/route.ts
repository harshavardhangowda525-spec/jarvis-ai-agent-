import { NextRequest } from "next/server";
import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { capabilities, env } from "@/lib/env";
import { manualTurn } from "@/lib/prospects/command";
import { runAgent, type AgentEvent } from "@/lib/ai/agent";
import { getLiveBrain } from "@/lib/ai/brain";
import { loadMemories } from "@/lib/ai/user-memory";
import { agentRequestSchema } from "@/lib/validation";
import { fail, handleError, rateLimit } from "@/lib/api";
import { truncate } from "@/lib/utils";
import { recordActivity } from "@/lib/activity/record";
import { isTrivialCommand } from "@/lib/activity/tool-events";

export const runtime = "nodejs";
// A local Ollama brain on a CPU is slower than cloud APIs — allow up to 5 min
// (Vercel's Fluid Compute limit on every plan).
export const maxDuration = 300;

/**
 * The JARVIS agent endpoint. Streams NDJSON events (activity / text / tool /
 * navigate / done / error) so the UI and voice layer react in real time. Voice
 * and text share this exact conversation context.
 */
export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  try {
    const user = await requireUser();
    const rl = rateLimit(`agent:${user.id}`, 40, 60_000);
    if (!rl.allowed) return fail("You're sending messages too quickly.", 429);

    // A PC brain (OLLAMA_API_KEY set) can be the only brain — no cloud key needed.
    if (!capabilities.ai && !env.ollamaApiKey) {
      return fail(env.jarvisProvider === "aicredits" || env.aiProvider === "aicredits" ? "Check AI_CREDITS_API_KEY and AI_CREDITS_BASE_URL." : "The AI model is not configured. Set AI_API_KEY.", 503);
    }

    const { conversationId, message, agent, runOn } = agentRequestSchema.parse(await req.json());
    const db = getDb();

    // Everything before the first word runs in ONE parallel batch — each
    // sequential database round trip is time the user waits. The agent's own
    // lookups (PC brain, memories) start now too. Ownership is enforced by userId.
    const prefetch = {
      brain: getLiveBrain(user.id).catch(() => null),
      memories: loadMemories(user.id, 60).catch(() => []),
    };
    const where = { conversationId: conversationId ?? "", userId: user.id, role: { in: ["user", "assistant"] } };
    const [found, profile, recentRows, historyTotal] = await Promise.all([
      conversationId ? db.conversation.findFirst({ where: { id: conversationId, userId: user.id } }) : null,
      db.profile.findUnique({ where: { userId: user.id } }),
      // Newest first + reverse: "asc + take" would return the OLDEST 40 messages.
      conversationId ? db.message.findMany({ where, orderBy: { createdAt: "desc" }, take: 40 }) : [],
      conversationId ? db.message.count({ where }) : 0,
    ]);
    const convo = found ?? await db.conversation.create({
      // a new chat belongs to the agent it was started with (its own history list)
      data: { userId: user.id, title: truncate(message, 60), agent: agent && agent !== "jarvis" ? agent : "jarvis" },
    });
    const priorRows = found ? recentRows.reverse() : [];
    const history = priorRows.map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content,
    }));

    // Persist the incoming user message without holding up the reply (it's
    // awaited before the assistant message is saved, so the order is kept).
    const savedUserMessage = db.message.create({
      data: {
        conversationId: convo.id,
        userId: user.id,
        role: "user",
        content: message,
      },
    }).catch((e) => console.error("[agent route] persist user message:", e));

    const encoder = new TextEncoder();
    const convoId = convo.id;
    const isNewConvo = !conversationId;

    // Stop (the browser cancels the stream): end the agent's turn and keep what it had said
    const stop = new AbortController();
    const signal = AbortSignal.any([req.signal, stop.signal]);
    let cancelled = false;
    let partial = "";
    const stream = new ReadableStream<Uint8Array>({
      cancel() { cancelled = true; stop.abort(); },
      async start(controller) {
        const send = (event: AgentEvent | { type: "meta"; conversationId: string }) => {
          if (cancelled) return;
          try { controller.enqueue(encoder.encode(JSON.stringify(event) + "\n")); } catch { cancelled = true; stop.abort(); }
        };

        send({ type: "meta", conversationId: convoId });

        let finalText = "";
        let turnError: string | null = null;
        const toolSummaries: { name: string; status: string; summary: string }[] = [];

        try {
          for await (const event of manualTurn(req, user.id, agent && agent !== "jarvis" ? "" : message, signal, runAgent({
            signal,
            userId: user.id,
            timezone: profile?.timezone ?? "UTC",
            assistantName: profile?.assistantName ?? "JARVIS",
            displayName: profile?.displayName ?? null,
            history,
            historyTotal: found ? historyTotal : 0,
            message: runOnHint(message, runOn),
            startedAt,
            prefetch,
            preferredProvider: (profile as { aiProvider?: string | null } | null)?.aiProvider ?? null,
            agent: agent === "ev" ? "ev" : agent === "darwin" ? "darwin" : agent === "mike" ? "mike" : agent === "robin" ? "robin" : agent === "aston" ? "aston" : agent === "friday" ? "friday" : undefined,
          }))) {
            if (cancelled) break;
            if (event.type === "text") partial += event.delta;
            if (event.type === "done") finalText = event.text;
            if (event.type === "error") turnError = event.message;
            if (event.type === "tool") {
              toolSummaries.push({
                name: event.name,
                status: event.status,
                summary: event.summary,
              });
            }
            send(event);
          }
        } catch (err) {
          console.error("[agent route] stream error:", err);
          const why = String((err as Error)?.message ?? err).replace(/\s+/g, " ").replace(/(key|token|secret|password)=\S+/gi, "$1=…").slice(0, 160);
          turnError = `The assistant hit an error (${why || "unknown"}).`;
          send({ type: "error", message: turnError });
        }

        // Activity history: the command and how it went (routine chit-chat skipped).
        const who = agent === "ev" ? "EV" : agent === "darwin" ? "DARWIN" : agent === "mike" ? "MIKE" : agent === "robin" ? "RUBIN" : agent === "aston" ? "ASTON" : agent === "friday" ? "FRIDAY" : "JARVIS";
        // "Forget …" commands aren't themselves remembered.
        if (!isTrivialCommand(message) && !/^\s*(please\s+)?(jarvis[,\s]+)?forget\b/i.test(message)) {
          const okTools = toolSummaries.filter((t) => t.status === "ok");
          const firstSentence = (finalText.match(/^[\s\S]{1,220}?[.!?](\s|$)/)?.[0] ?? finalText.slice(0, 220)).trim();
          await recordActivity(user.id, {
            category: "command", agent: who, source: "chat",
            action: message,
            result: turnError ? `Failed: ${turnError}` : firstSentence || okTools.map((t) => t.summary).join(" · ") || null,
            status: turnError ? "failed" : okTools.length ? "success" : "info",
            importance: turnError ? 3 : okTools.length ? 3 : 2,
            project: who === "JARVIS" ? null : who,
            metadata: { conversationId: convoId, tools: toolSummaries.map((t) => t.name) },
          });
        }
        if (turnError) {
          await recordActivity(user.id, { category: "error", agent: who, source: "chat", action: "JARVIS couldn't complete a request", result: turnError, status: "failed", importance: 3 });
        }

        // Persist the assistant reply + conversation bookkeeping.
        try {
          await savedUserMessage;
          await db.message.create({
            data: {
              conversationId: convoId,
              userId: user.id,
              role: "assistant",
              content: finalText || (cancelled && partial ? `${partial}\n\n_(stopped)_` : cancelled ? "_(stopped)_" : "(no response)"),
              toolResults: toolSummaries.length ? (toolSummaries as any) : undefined,
            },
          });
          await db.conversation.update({
            where: { id: convoId },
            data: {
              updatedAt: new Date(),
              ...(isNewConvo ? { title: truncate(message, 60) } : {}),
            },
          });
        } catch (e) {
          console.error("[agent route] persist error:", e);
        }

        if (!cancelled) { try { controller.close(); } catch { /* already closed */ } }
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (err) {
    return handleError(err);
  }
}

/** The phone's "Run on" switch, passed to JARVIS as a note on this turn only (never saved in the chat). */
function runOnHint(message: string, runOn?: "auto" | "cloud" | "laptop"): string {
  if (runOn === "cloud") return `${message}\n\n[The user chose: do any computer or browser work for this on your cloud PC (cloud_browser_task), not the laptop.]`;
  if (runOn === "laptop") return `${message}\n\n[The user chose: do any computer or browser work for this on their laptop (computer_task), not the cloud PC.]`;
  return message;
}
