import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { resolveAiConfig, resolveAiConfigs, resolveVisionConfigs, type AiConfig, type BrainEndpoint } from "@/lib/env";

export class AiNotConfiguredError extends Error {
  constructor() {
    super("The AI model is not configured. Set a provider API key (e.g. GEMINI_API_KEY or AI_API_KEY).");
    this.name = "AiNotConfiguredError";
  }
}

/** Returns the active AI configuration or throws if none is configured. */
export function getAiConfig(): AiConfig {
  const cfg = resolveAiConfig();
  if (!cfg) throw new AiNotConfiguredError();
  return cfg;
}

/** The full provider fallback chain (primary first). Throws if none configured. */
export function getAiConfigs(primaryOverride?: string, brain?: BrainEndpoint | null): AiConfig[] {
  const configs = resolveAiConfigs(primaryOverride, brain);
  if (configs.length === 0) throw new AiNotConfiguredError();
  return configs;
}

/** Vision provider chain (multimodal only). Throws if none can see images. */
export function getVisionConfigs(): AiConfig[] {
  const configs = resolveVisionConfigs();
  if (configs.length === 0) throw new AiNotConfiguredError();
  return configs;
}

const anthropicClients = new Map<string, Anthropic>();
const openaiClients = new Map<string, OpenAI>();

export function getAnthropicClient(cfg: AiConfig): Anthropic {
  let c = anthropicClients.get(cfg.apiKey);
  if (!c) { c = new Anthropic({ apiKey: cfg.apiKey }); anthropicClients.set(cfg.apiKey, c); }
  return c;
}

/**
 * OpenAI-compatible client (used for Gemini, Groq, OpenRouter, Ollama, …).
 * Cached per apiKey+baseUrl so multiple providers can be used in one turn.
 */
export function getOpenAiClient(cfg: AiConfig): OpenAI {
  const cacheKey = `${cfg.apiKey}::${cfg.baseUrl ?? ""}::${cfg.timeoutMs ?? ""}::${cfg.headers ? JSON.stringify(cfg.headers) : ""}`;
  let c = openaiClients.get(cacheKey);
  if (!c) {
    c = new OpenAI({
      apiKey: cfg.apiKey,
      baseURL: cfg.baseUrl,
      defaultHeaders: cfg.headers,
      // With a timeout set (Ollama), fail fast and let the chain fall back
      // instead of the SDK silently retrying a sleeping PC.
      ...(cfg.timeoutMs ? { timeout: cfg.timeoutMs, maxRetries: 0 } : {}),
    });
    openaiClients.set(cacheKey, c);
  }
  return c;
}
