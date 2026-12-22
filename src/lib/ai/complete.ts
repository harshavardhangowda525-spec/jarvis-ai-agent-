import "server-only";
import type { AiConfig } from "@/lib/env";
import { creditsError, getAnthropicClient, getOpenAiClient } from "./client";
import { PAID, PAID_STOPPED, paidAllowed, recordPaid } from "./paid-budget";

/**
 * One plain (non-streamed) completion, trying each provider in order until one
 * answers. For background jobs such as learning memories from past chats.
 */
export async function completeWithFallback(
  configs: AiConfig[],
  system: string,
  user: string,
  opts: { maxTokens?: number; timeoutMs?: number; signal?: AbortSignal; json?: boolean; metered?: boolean } = {},
): Promise<string> {
  return (await completeDetailed(configs, system, user, opts)).text;
}

export interface Completion { text: string; provider: string; model: string; inTok: number | null; outTok: number | null }

/** Like completeWithFallback, plus who answered and the token counts the provider reported (for the AI cost meter). */
export async function completeDetailed(
  configs: AiConfig[],
  system: string,
  user: string,
  opts: { maxTokens?: number; timeoutMs?: number; signal?: AbortSignal; json?: boolean; metered?: boolean } = {},
): Promise<Completion> {
  let lastErr: unknown = new Error("No AI provider is configured.");
  for (const cfg of configs) {
    if (cfg.provider === PAID && !(await paidAllowed())) { lastErr = new Error(PAID_STOPPED); continue; }
    const timeout = cfg.provider === "aicredits" ? opts.timeoutMs ?? cfg.timeoutMs ?? 45_000 : cfg.timeoutMs ?? opts.timeoutMs ?? 45_000;
    try {
      if (cfg.kind === "anthropic") {
        const r = await getAnthropicClient(cfg).messages.create(
          { model: cfg.model, max_tokens: opts.maxTokens ?? 1200, system, messages: [{ role: "user", content: user }] },
          { timeout, maxRetries: 0, signal: opts.signal },
        );
        return { text: r.content.map((b) => (b.type === "text" ? b.text : "")).join(""), provider: cfg.provider, model: cfg.model, inTok: r.usage?.input_tokens ?? null, outTok: r.usage?.output_tokens ?? null };
      }
      const r = await getOpenAiClient(cfg).chat.completions.create(
        { model: cfg.model, max_tokens: opts.maxTokens ?? 1200,
          ...(opts.json && cfg.provider === "aicredits" ? { response_format: { type: "json_object" as const } } : {}),
          messages: [{ role: "system", content: system }, { role: "user", content: user }] },
        { timeout, maxRetries: 0, signal: opts.signal },
      );
      // the AI meter records its own calls; every other paid one is counted here
      if (cfg.provider === PAID && !opts.metered) void recordPaid(null, "background", r.usage?.prompt_tokens ?? Math.ceil((system.length + user.length) / 4), r.usage?.completion_tokens ?? Math.ceil((r.choices[0]?.message?.content ?? "").length / 4));
      return { text: r.choices[0]?.message?.content ?? "", provider: cfg.provider, model: cfg.model, inTok: r.usage?.prompt_tokens ?? null, outTok: r.usage?.completion_tokens ?? null };
    } catch (err) {
      if (cfg.provider === "aicredits") throw creditsError(err, opts.signal);
      lastErr = err;
      console.error(`[complete] ${cfg.provider} failed:`, (err as Error)?.message);
    }
  }
  throw lastErr;
}

/**
 * A streamed completion: `onDelta` gets the text as it's written (ASTON shows
 * code appearing live). Falls back to the next provider only if nothing had
 * arrived yet — never mid-answer.
 */
export async function streamWithFallback(
  configs: AiConfig[],
  system: string,
  user: string,
  onDelta: (text: string) => void,
  opts: { maxTokens?: number; timeoutMs?: number; signal?: AbortSignal; onThinking?: () => void } = {},
): Promise<{ text: string; provider: string }> {
  let lastErr: unknown = new Error("No AI provider is configured.");
  for (const cfg of configs) {
    if (cfg.provider === PAID && !(await paidAllowed())) { lastErr = new Error(PAID_STOPPED); continue; }
    const timeout = cfg.provider === "aicredits" ? opts.timeoutMs ?? cfg.timeoutMs ?? 45_000 : cfg.timeoutMs ?? opts.timeoutMs ?? 45_000;
    const deadline = cfg.provider === "aicredits" ? AbortSignal.timeout(timeout) : undefined;
    const signal = deadline && opts.signal ? AbortSignal.any([deadline, opts.signal]) : deadline ?? opts.signal;
    let text = "";
    try {
      if (cfg.kind === "anthropic") {
        const s = getAnthropicClient(cfg).messages.stream(
          { model: cfg.model, max_tokens: opts.maxTokens ?? 4000, system, messages: [{ role: "user", content: user }] },
          { timeout, maxRetries: 0, signal },
        );
        for await (const ev of s) {
          if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") { text += ev.delta.text; onDelta(ev.delta.text); }
        }
      } else {
        const s = await getOpenAiClient(cfg).chat.completions.create(
          { model: cfg.model, max_tokens: opts.maxTokens ?? 4000, stream: true, messages: [{ role: "system", content: system }, { role: "user", content: user }] },
          { timeout, maxRetries: 0, signal },
        );
        for await (const c of s) {
          const err = (c as unknown as { error?: { message?: string } }).error;
          if (err) throw new Error(err.message ?? "The provider reported an error.");
          const delta = c.choices?.[0]?.delta as { content?: string | null; reasoning_content?: string } | undefined;
          if (delta?.reasoning_content && !text) opts.onThinking?.();
          const d = delta?.content;
          if (d) { text += d; onDelta(d); }
        }
      }
      signal?.throwIfAborted();
      if (!text.trim()) throw new Error(`${cfg.provider} returned an empty answer.`);
      if (cfg.provider === PAID) void recordPaid(null, "background", Math.ceil((system.length + user.length) / 4), Math.ceil(text.length / 4));
      return { text, provider: cfg.provider };
    } catch (err) {
      if (cfg.provider === "aicredits") throw creditsError(deadline?.aborted ? deadline.reason : err, opts.signal);
      lastErr = err;
      console.error(`[stream] ${cfg.provider} failed:`, (err as Error)?.message);
      if (text || opts.signal?.aborted) throw err; // mid-answer: don't start over somewhere else
    }
  }
  throw lastErr;
}
