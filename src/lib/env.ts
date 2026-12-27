/**
 * Central environment access + capability detection.
 *
 * JARVIS never crashes on a missing optional key. Instead each capability
 * exposes an `enabled` flag; routes and the UI read these and degrade
 * gracefully ("web search is not configured", "voice is not configured").
 *
 * Server-only. Do not import into client components.
 */
import "server-only";

function read(name: string): string {
  const v = (process.env[name] ?? "").trim();
  // `vercel env pull` writes the literal "[SENSITIVE]" for values it won't
  // reveal — that's "not set", never a real key/model/URL.
  return /^\[sensitive\]$/i.test(v) ? "" : v;
}

/**
 * Public base URL of the app. External services (Instagram Graph API, Magic Hour
 * image-to-video) fetch our generated media server-side, so this MUST be a
 * publicly reachable https URL — not localhost. We honor APP_URL first, then
 * auto-detect Vercel's URLs so publishing "just works" on Vercel with no config.
 */
/** A number from env, or the default when unset/invalid. */
function numOr(v: string, d: number): number {
  const n = Number(v);
  return v !== "" && Number.isFinite(n) ? n : d;
}

function resolveAppUrl(): string {
  const explicit = read("APP_URL");
  if (explicit) return explicit.replace(/\/$/, "");
  const prod = read("VERCEL_PROJECT_PRODUCTION_URL"); // stable production domain
  if (prod) return `https://${prod}`;
  const dep = read("VERCEL_URL"); // per-deploy URL (still public)
  if (dep) return `https://${dep}`;
  return "http://localhost:3000";
}

export const env = {
  databaseUrl: read("DATABASE_URL"),
  // Cloudflare D1, through the jarvis-db Worker
  d1Url: read("D1_URL"),
  d1Key: read("D1_KEY"),
  authSecret: read("AUTH_SECRET"),
  appUrl: resolveAppUrl(),
  // WhatsApp Cloud API (Meta) — the "daily plan ready" message to your own number.
  whatsappPhoneNumberId: read("WHATSAPP_PHONE_NUMBER_ID"),
  whatsappAccessToken: read("WHATSAPP_ACCESS_TOKEN"),
  whatsappNotifyTo: read("WHATSAPP_NOTIFY_TO"),
  // An approved template (needed outside a 24-hour chat window); {{1}} = niche, {{2}} = link.
  whatsappPlanTemplate: read("WHATSAPP_PLAN_TEMPLATE"),
  whatsappTemplateLang: read("WHATSAPP_TEMPLATE_LANG") || "en",

  // Legacy/Anthropic key. Kept for backward compatibility.
  aiApiKey: read("AI_API_KEY"),
  aiModel: read("AI_MODEL"),

  // Provider selection: "gemini" | "groq" | "openai" | "anthropic".
  // If unset, it is inferred from whichever key is present.
  // AI Credits (paid, only when chosen; capped by JARVIS_MONTHLY_BUDGET_INR). AICREDITS_* names work too.
  aiCreditsApiKey: read("AI_CREDITS_API_KEY") || read("AICREDITS_API_KEY"),
  aiCreditsBaseUrl: read("AI_CREDITS_BASE_URL") || read("AICREDITS_BASE_URL") || "https://api.aicredits.in/v1",
  aiCreditsModel: read("AI_CREDITS_MODEL") || read("AICREDITS_MODEL") || "openai/gpt-4o-mini",
  aiProvider: read("AI_PROVIDER").toLowerCase(),
  geminiApiKey: read("GEMINI_API_KEY"),
  geminiModel: read("GEMINI_MODEL"),
  groqApiKey: read("GROQ_API_KEY"),
  groqModel: read("GROQ_MODEL"),
  openaiApiKey: read("OPENAI_API_KEY"),
  openaiBaseUrl: read("OPENAI_BASE_URL"),
  // OpenRouter (OpenAI-compatible aggregator; has free models).
  openrouterApiKey: read("OPENROUTER_API_KEY"),
  openrouterModel: read("OPENROUTER_MODEL"),
  // Cerebras (OpenAI-compatible, very fast, free tier).
  cerebrasApiKey: read("CEREBRAS_API_KEY"),
  cerebrasModel: read("CEREBRAS_MODEL"),
  // Ollama (local, OpenAI-compatible). Default endpoint is localhost:11434.
  // On Vercel you normally leave OLLAMA_BASE_URL empty: the brain gateway on your
  // PC (`npm run brain` in edith/) registers its live tunnel URL automatically.
  ollamaBaseUrl: read("OLLAMA_BASE_URL"),
  ollamaModel: read("OLLAMA_MODEL"),
  // Shared secret between JARVIS and the brain gateway (Bearer auth on every
  // request + on registration). Never a real AI vendor key.
  ollamaApiKey: read("OLLAMA_API_KEY"),
  // The Claude bridge on your PC (`npm run claude` in edith/): the key it printed,
  // and — only when JARVIS itself runs on that PC — its fixed local address.
  claudeBridgeKey: read("CLAUDE_BRIDGE_KEY"),
  claudeBridgeUrl: read("CLAUDE_BRIDGE_URL"),
  // which Claude the bridge runs (sonnet | opus | haiku) — the bridge decides; this is the label
  claudeModel: read("CLAUDE_MODEL"),
  claudeTimeoutMs: Math.max(30_000, Number(read("CLAUDE_TIMEOUT_MS")) || 300_000),
  // The Google bridge (edith/google-bridge.mjs, started by npm run local): Gemini CLI signed in with your
  // Google AI plan (the one Antigravity uses) — the brain right after Claude on your PC.
  googleBridgeKey: read("GOOGLE_BRIDGE_KEY"),
  googleBridgeUrl: read("GOOGLE_BRIDGE_URL"),
  googleTimeoutMs: Math.max(30_000, Number(read("GOOGLE_TIMEOUT_MS")) || 250_000),
  // The Codex bridge (edith/codex-bridge.mjs): OpenAI's Codex CLI signed in with your ChatGPT plan — after Google.
  codexBridgeKey: read("CODEX_BRIDGE_KEY"),
  codexBridgeUrl: read("CODEX_BRIDGE_URL"),
  codexTimeoutMs: Math.max(30_000, Number(read("CODEX_TIMEOUT_MS")) || 250_000),
  // One switch: every agent (JARVIS, DARWIN, RUBIN, EV, MIKE, ASTON) thinks with
  // Claude on your PC first, and keeps its own list as the backup.
  claudeForAllAgents: ["1", "true", "yes", "on"].includes(read("CLAUDE_FOR_ALL_AGENTS").toLowerCase()),
  // Claude on your PC as the backup brain: when an agent's first brain (Groq) hits its
  // limit or fails, Claude answers next. On by default; CLAUDE_FALLBACK=off turns it off.
  claudeFallback: !["0", "false", "no", "off"].includes(read("CLAUDE_FALLBACK").toLowerCase()),
  // How long to wait for the PC's first token before falling back to the cloud.
  // A 7B model on a CPU must read the whole prompt first (often 1–2 min).
  ollamaTimeoutMs: Math.max(10_000, Number(read("OLLAMA_TIMEOUT_MS")) || 150_000),
  // Recent messages sent to the local model each turn (fewer = faster on a CPU).
  ollamaHistory: Math.max(0, Number(read("OLLAMA_HISTORY")) || 8),
  // Where the PC brain sits in the chain: "fallback" (default) = the fastest
  // cloud model answers and the PC brain is the unlimited backup; "first" = the
  // PC brain answers first (unlimited, but a CPU is slow). Per-user Settings
  // ("Your PC (Ollama) first") override this.
  brainPriority: read("BRAIN_PRIORITY").toLowerCase() === "first" ? "first" : "fallback",
  // Which brain each agent uses. A provider id = that provider ONLY (no other
  // model is ever tried); "auto" = the normal fastest-first chain with every
  // configured provider (and, for JARVIS, the per-user Settings pick).
  //   JARVIS, EV and DARWIN → Groq, then Gemini (ULTRON runs on your PC's Ollama).
  jarvisProvider: read("JARVIS_PROVIDER").toLowerCase() || "groq,gemini",
  // A comma list = those providers in that order, nothing else (Groq, then
  // Gemini as the backup when Groq is rate-limited or down).
  evProvider: read("EV_PROVIDER").toLowerCase() || "groq,gemini",
  darwinProvider: read("DARWIN_PROVIDER").toLowerCase() || "groq,gemini",
  // MIKE (market analysis) thinks with Groq first, Gemini as the backup.
  mikeProvider: read("MIKE_PROVIDER").toLowerCase() || "groq,gemini",
  // RUBIN (sales & CRM) uses JARVIS's AI infrastructure: Groq first, Gemini as backup.
  // RUBIN (formerly ROBIN): RUBIN_* settings, the old ROBIN_* names still work
  // ASTON (website/app builds + the daily marketing plan): Claude on your PC builds them
  // when it's connected, then Groq, then Gemini.
  astonProvider: read("ASTON_PROVIDER").toLowerCase() || "claude,groq,gemini",
  // FRIDAY (3D modelling): Claude on your PC first when it's connected, then Groq, then Gemini.
  fridayProvider: read("FRIDAY_PROVIDER").toLowerCase() || "claude,groq,gemini",
  robinProvider: (read("RUBIN_PROVIDER") || read("ROBIN_PROVIDER")).toLowerCase() || "groq,gemini",
  // Reasoning models (gpt-oss) think before answering; "low" keeps replies quick.
  reasoningEffort: read("AI_REASONING_EFFORT").toLowerCase() || "low",

  elevenLabsApiKey: read("ELEVENLABS_API_KEY"),
  // JARVIS voice — defaults to "Daniel" (British male, authoritative). Override
  // with ELEVENLABS_VOICE_ID.
  elevenLabsVoiceId: read("ELEVENLABS_VOICE_ID") || "onwK4e9ZLuTAKqWW03F9",
  // ULTRON voice — deep and intense ("Callum") so ULTRON and JARVIS are easy to
  // tell apart. Override with ULTRON_VOICE_ID (EDITH_VOICE_ID still works).
  ultronVoiceId: read("ULTRON_VOICE_ID") || read("EDITH_VOICE_ID") || "N2lVS1w4EtoT3dr4eOWO",
  // …delivered cold and dangerous: low stability (restless, expressive), high
  // style (dramatic), a slower pace. Tune with ULTRON_VOICE_STYLE (0–1),
  // ULTRON_VOICE_STABILITY (0–1) and ULTRON_VOICE_SPEED (0.7–1.2).
  ultronVoiceDelivery: {
    stability: numOr(read("ULTRON_VOICE_STABILITY"), 0.28),
    similarity: 0.85,
    style: numOr(read("ULTRON_VOICE_STYLE"), 0.65),
    speed: numOr(read("ULTRON_VOICE_SPEED"), 0.92),
  },
  // EV voice — bright, energetic (marketing/growth agent). Defaults to "Aria".
  // Override with EV_VOICE_ID.
  evVoiceId: read("EV_VOICE_ID") || "9BWtsMINqrJLrRacOk9x",
  // DARWIN voice — deep, analytical operator. Defaults to "Charlie" (Australian
  // male). Override with DARWIN_VOICE_ID.
  darwinVoiceId: read("DARWIN_VOICE_ID") || "IKne3meq5aSn9XLyUdCD",
  // MIKE voice — calm, precise market analyst. Defaults to "Brian". Override with MIKE_VOICE_ID.
  mikeVoiceId: read("MIKE_VOICE_ID") || "nPczCjzI2devNBz1zQrb",
  // ASTON (designer): ElevenLabs "George" by default
  astonVoiceId: read("ASTON_VOICE_ID") || "JBFqnCBsd6RMkjVDRZzb",
  // FRIDAY: ElevenLabs "Alice" (British female) by default
  fridayVoiceId: read("FRIDAY_VOICE_ID") || "Xb7hH8MSUJpSbSDYk0k2",
  // RUBIN voice — calm, friendly, professional male sales assistant. Defaults to "Eric". Override with ROBIN_VOICE_ID.
  robinVoiceId: read("RUBIN_VOICE_ID") || read("ROBIN_VOICE_ID") || "cjVigY5qzO86Huf0OWal",
  // Signs inbound RUBIN webhooks (HMAC-SHA256). Unset = the webhook is off.
  robinWebhookSecret: read("RUBIN_WEBHOOK_SECRET") || read("ROBIN_WEBHOOK_SECRET"),
  elevenLabsModelId: read("ELEVENLABS_MODEL_ID") || "eleven_turbo_v2_5",
  elevenLabsSttModelId: read("ELEVENLABS_STT_MODEL_ID") || "scribe_v1",

  searchApiKey: read("SEARCH_API_KEY"),
  // More (free) web searches for DARWIN — any you set are used, in this order:
  // SearXNG (your own, unlimited) → Brave → Tavily (SEARCH_API_KEY) → Serper.
  searxngUrl: read("SEARXNG_URL"),
  braveSearchApiKey: read("BRAVE_SEARCH_API_KEY"),
  serperApiKey: read("SERPER_API_KEY"),
  weatherApiKey: read("WEATHER_API_KEY"),

  // Infinity Web & Apps (Supabase) — read-only analysis of the site's own data
  // (leads, visitors, signups, …). The service_role key is server-side ONLY and
  // is never sent to the browser. Only GET queries are ever issued.
  supabaseUrl: read("SUPABASE_URL"),
  supabaseServiceRoleKey: read("SUPABASE_SERVICE_ROLE_KEY"),

  // Pluslide (AI slide/presentation generator) — Bearer API token.
  // Builds a presentation into an existing project via /v1/project/export.
  pluslideApiKey: read("PLUSLIDE_API_KEY"),
  pluslideBaseUrl: read("PLUSLIDE_BASE_URL") || "https://api.pluslide.com",
  pluslideExportPath: read("PLUSLIDE_EXPORT_PATH") || "/v1/project/export",
  // Default project to export into when the user doesn't name one.
  // Defaults to the user's "My First Project"; override with PLUSLIDE_PROJECT_ID.
  pluslideProjectId: read("PLUSLIDE_PROJECT_ID") || "0b5ab46f-b1a9-4e64-977e-1c0c94a615fd",
  // Freeform description of THIS project's templates (keys + fields) so the
  // agent composes slides with valid templateKeys. Templates are custom per
  // project, so this can't be hard-coded. Example:
  //   business-report-title: companyLogo, staticTitle, reportTitle, reportDate
  pluslideTemplates: read("PLUSLIDE_TEMPLATES"),

  // Infinity Compass (Lovable app on Supabase) — JARVIS reads and runs the CRM (add/update; delete on confirm).
  // Separate project from Infinity Web & Apps, so it has its own credentials.
  // The service_role key is server-side ONLY and never sent to the browser.
  compassSupabaseUrl: read("COMPASS_SUPABASE_URL"),
  compassSupabaseServiceRoleKey: read("COMPASS_SUPABASE_SERVICE_ROLE_KEY"),
  // No keys? JARVIS signs in to Compass as you (your normal Compass login) and finds the
  // database address + public key in Compass's own web page. Local .env.local only.
  compassEmail: read("COMPASS_EMAIL"),
  compassPassword: read("COMPASS_PASSWORD"),
  compassSiteUrl: read("COMPASS_SITE_URL") || "https://infinity-compass.lovable.app",

  // --- EV marketing agent -------------------------------------------------
  // Instagram Graph API (Business/Creator account via a long-lived token). The
  // token + IG business id are server-side ONLY and never sent to the browser.
  // A per-user OAuth connection (Integration table) takes precedence when present.
  instagramAccessToken: read("INSTAGRAM_ACCESS_TOKEN"),
  instagramBusinessId: read("INSTAGRAM_BUSINESS_ID"),
  instagramGraphVersion: read("INSTAGRAM_GRAPH_VERSION") || "v26.0", // v21.0 is removed by Meta on 2027-01-21
  // DARWIN lead-discovery service (optional). EV talks to it for REAL leads; if
  // unset, EV honestly reports lead discovery isn't wired and never fakes leads.
  darwinApiUrl: read("DARWIN_API_URL"),
  darwinApiKey: read("DARWIN_API_KEY"),

  // EV image generation. Provider + model are configurable (no hard-coded
  // obsolete model names). If blank, the provider is inferred from whichever AI
  // key is present (Gemini preferred, then OpenAI). Uses the same keys as the
  // text brain — no extra credentials required for Gemini/OpenAI.
  evImageProvider: read("EV_IMAGE_PROVIDER").toLowerCase(),
  evImageModel: read("EV_IMAGE_MODEL"),

  // Magic Hour AI — dedicated image + VIDEO generation for EV. Bearer API key.
  // Server-side only. Async jobs: create → poll project → download URL.
  magicHourApiKey: read("MAGICHOUR_API_KEY") || read("MAGIC_HOUR_API_KEY"),
  magicHourBaseUrl: read("MAGICHOUR_BASE_URL") || "https://api.magichour.ai",
  // Optional overrides (Magic Hour picks its recommended model when blank):
  // image model e.g. "flux-schnell" / "nano-banana"; resolution "640px"|"1k"|"2k"|"4k";
  // video model e.g. "kling-3.0" / "ltx-2.5"; video resolution "480p"|"720p"|"1080p".
  magicHourImageModel: read("MAGICHOUR_IMAGE_MODEL"),
  magicHourImageResolution: read("MAGICHOUR_IMAGE_RESOLUTION"),
  magicHourVideoModel: read("MAGICHOUR_VIDEO_MODEL"),
  magicHourVideoResolution: read("MAGICHOUR_VIDEO_RESOLUTION"),
  // Who makes EV's images and videos:
  //   "claude" (default) = motion graphics coded by Claude on your PC (the Claude
  //                        bridge — your Claude plan), rendered here to PNG / MP4;
  //   "magichour" = Magic Hour only; "auto" = Magic Hour, then Gemini / OpenAI images.
  evMediaProvider: (({ auto: "auto", magichour: "magichour" } as Record<string, "auto" | "magichour">)[read("EV_MEDIA_PROVIDER").toLowerCase()] ?? "claude") as "claude" | "magichour" | "auto",

  // EV daily content: every morning EV prepares a post + Reel for your approval.
  // Times are local to EV_DAILY_TZ. Auto-publish stays OFF unless you set it.
  evDaily: !/^(0|off|false|no)$/i.test(read("EV_DAILY")),
  evDailyTz: read("EV_DAILY_TZ") || "Asia/Kolkata",
  evDailyStart: read("EV_DAILY_START") || "04:00",
  evDailyReadyBy: read("EV_DAILY_READY_BY") || "05:30",
  evDailyPostTime: read("EV_DAILY_POST_TIME") || "19:00",
  evDailyAutoPublish: /^(1|on|true|yes)$/i.test(read("EV_DAILY_AUTOPUBLISH")),
  // auto = Magic Hour clip (when connected) cut into a branded Reel, else EV's
  // own motion render of the day's image. "motion" / "magichour" force one.
  evDailyVideo: (read("EV_DAILY_VIDEO").toLowerCase() || "auto") as "auto" | "motion" | "magichour",

  // DARWIN lead generation. Google Places (real, authorized) is the primary lead
  // source. Without it (and with no CSV/manual leads) DARWIN shows
  // "NO REAL DATA AVAILABLE — CONNECT A DATA SOURCE" rather than any mock data.
  googlePlacesApiKey: read("GOOGLE_PLACES_API_KEY"),
  // Foursquare Places — alternative discovery source (its "free" tier now needs
  // billing credits). Get a key at https://foursquare.com/developers.
  foursquareApiKey: read("FOURSQUARE_API_KEY"),
  // Foursquare Places API version header (date-stamped). Override if needed.
  foursquareApiVersion: read("FOURSQUARE_API_VERSION") || "2025-06-17",
  // Geoapify Places — TRULY FREE discovery source (3,000 requests/day, API key,
  // NO credit card). OSM-backed business data (name, website, phone). Get a key
  // at https://myprojects.geoapify.com (sign up → create project → API key).
  geoapifyApiKey: read("GEOAPIFY_API_KEY"),
  // DARWIN's autonomous daily search: finds N new, verified no-website leads a
  // day in your target locations. Locations/categories are also editable in DARWIN.
  darwinDaily: !/^(0|off|false|no)$/i.test(read("DARWIN_DAILY")),
  // "Instagram + No Website Leads": a separate daily task that starts once the main daily search is complete
  darwinIg: !/^(0|off|false|no)$/i.test(read("DARWIN_INSTAGRAM")),
  darwinIgTarget: Math.min(Math.max(Number(read("DARWIN_INSTAGRAM_TARGET") || 20), 1), 100),
  darwinDailyTz: read("DARWIN_DAILY_TZ") || read("EV_DAILY_TZ") || "Asia/Kolkata",
  darwinDailyStart: read("DARWIN_DAILY_START") || "06:00",
  // the day's leads should be ready by this time (the search widens itself to get there)
  darwinDailyDeadline: read("DARWIN_DAILY_DEADLINE") || "14:00",
  darwinDailyTarget: Math.min(Math.max(Number(read("DARWIN_DAILY_TARGET")) || 50, 1), 200),
  darwinDailyLocations: read("DARWIN_DAILY_LOCATIONS"),
  darwinDailyCategories: read("DARWIN_DAILY_CATEGORIES"),
  // DARWIN only looks for these kinds of business (default: cafes, restaurants, gyms; "all" = no limit)
  darwinOnlyCategories: read("DARWIN_ONLY_CATEGORIES"),
  // the daily search covers every area of Bangalore, a few more each day (off = your own locations)
  darwinAllBangalore: !/^(0|off|false|no)$/i.test(read("DARWIN_ALL_BANGALORE")),
  // keep searching past the deadline until the day's target is reached (off = stop at the deadline)
  darwinKeepGoing: !/^(0|off|false|no)$/i.test(read("DARWIN_KEEP_GOING")),
  // strict (default): "no website" needs an independent confirmation (Google profile or web search).
  darwinDailyStrict: !/^(0|off|false|no)$/i.test(read("DARWIN_DAILY_STRICT")),
  // only count leads with a public phone number (on by default — they're the ones you can call)
  darwinDailyRequirePhone: !/^(0|off|false|no)$/i.test(read("DARWIN_DAILY_REQUIRE_PHONE")),
  // DARWIN spreads the web-search (Tavily) credits over the month so it finds leads EVERY day
  // instead of using them all up in the first few: today's share = what's left ÷ days left.
  // Tavily's free plan has 1,000 a month (JARVIS and MIKE use the same key) — "0" turns pacing off.
  darwinSearchMonthlyCredits: /^(0|off|none|unlimited)$/i.test(read("DARWIN_SEARCH_MONTHLY_CREDITS")) ? 0 : Math.max(1, Number(read("DARWIN_SEARCH_MONTHLY_CREDITS")) || 800),
  // free searches a month DARWIN may use per provider (paced like Tavily's; "0" = no pacing)
  darwinBraveMonthly: /^(0|off|none|unlimited)$/i.test(read("DARWIN_BRAVE_MONTHLY")) ? 0 : Math.max(1, Number(read("DARWIN_BRAVE_MONTHLY")) || 2000),
  darwinSerperMonthly: /^(0|off|none|unlimited)$/i.test(read("DARWIN_SERPER_MONTHLY")) ? 0 : Math.max(1, Number(read("DARWIN_SERPER_MONTHLY")) || 2500),
  // DARWIN emails every new lead that has a public email address — once, from
  // the user's own Gmail — as the leads come in. Also switchable in DARWIN.
  darwinAutoEmail: !/^(0|off|false|no)$/i.test(read("DARWIN_AUTO_EMAIL")),
  // at most this many outreach emails in 24 h, at least this many seconds apart
  darwinAutoEmailCap: Math.min(Math.max(Number(read("DARWIN_AUTO_EMAIL_DAILY_CAP")) || 40, 1), 400),
  darwinAutoEmailGapSec: Math.min(Math.max(Number(read("DARWIN_AUTO_EMAIL_GAP_SEC")) || 45, 5), 600),
  // Email outreach goal: every day find this many no-website businesses that HAVE a public email
  // and email each of them by DARWIN_EMAIL_DEADLINE (0 turns the goal off). Also editable in DARWIN.
  darwinEmailTarget: Math.min(Math.max(Number(read("DARWIN_EMAIL_TARGET") || 25), 0), 40),
  darwinEmailDeadline: read("DARWIN_EMAIL_DEADLINE") || "18:00",
  // NIOS watcher: extra regional centres ("bengaluru,delhi" → rc<name>.nios.ac.in),
  // extra official NIOS pages to watch (comma-separated *.nios.ac.in URLs), and
  // the secret Vercel Cron sends to /api/cron/nios.
  niosRegionalCentres: read("NIOS_REGIONAL_CENTRES"),
  niosExtraUrls: read("NIOS_EXTRA_URLS"),
  cronSecret: read("CRON_SECRET"),
  /** Groq's free plan (8,000 tokens a minute): send it shorter requests. GROQ_TIGHT=0 if you're on a paid Groq plan. */
  groqTight: !["0", "false", "no", "off"].includes(read("GROQ_TIGHT").toLowerCase()),
  // Your trading playbook app's Supabase project (read-only). Either sign in as
  // you (anon key + the playbook account's email/password — row-level security
  // limits reads to your own documents) or use the service key + your user id.
  playbookSupabaseUrl: read("PLAYBOOK_SUPABASE_URL").replace(/\/$/, ""),
  playbookAnonKey: read("PLAYBOOK_SUPABASE_ANON_KEY"),
  playbookEmail: read("PLAYBOOK_EMAIL"),
  playbookPassword: read("PLAYBOOK_PASSWORD"),
  playbookServiceKey: read("PLAYBOOK_SUPABASE_SERVICE_KEY"),
  playbookUserId: read("PLAYBOOK_USER_ID"),
  // Optional: only this JARVIS account reads the playbook above (others can upload their own backup).
  playbookOwnerEmail: read("PLAYBOOK_OWNER_EMAIL").toLowerCase(),
  // YouTube Data API v3 (server-side only) — official livestreams and videos for the command center.
  youtubeApiKey: read("YOUTUBE_API_KEY"),
  // Hard guard: even if code were misconfigured, never fabricate leads.
  mockDataDisabled: (read("MOCK_DATA") || "false").toLowerCase() !== "true",
  appEnv: read("APP_ENV").toLowerCase() || "development",
};

/**
 * Resolves which AI provider powers the agent. Supports Anthropic natively and
 * any OpenAI-compatible endpoint (Gemini, Groq, OpenAI, …). The provider can be
 * swapped entirely via environment variables — no code change required.
 */
export type AiKind = "anthropic" | "openai";

export interface AiConfig {
  provider: string; // gemini | groq | openai | anthropic
  kind: AiKind; // which SDK/protocol to use
  apiKey: string;
  baseUrl?: string; // for OpenAI-compatible providers
  model: string;
  /** Extra request headers (e.g. to get past a tunnel's browser-warning page). */
  headers?: Record<string, string>;
  /** Give up waiting for the first response after this long (then fall back). */
  timeoutMs?: number;
}

/** A live Ollama brain registered by the gateway on the user's PC. */
export interface BrainEndpoint {
  /** The Ollama gateway (`npm run brain`). */
  baseUrl?: string; model?: string;
  /** The Claude bridge (`npm run claude`): Claude Code on the PC, your Claude plan. */
  claudeUrl?: string; claudeModel?: string;
}

/** Ollama's OpenAI-compatible API lives under /v1 — add it if the URL lacks it. */
function ollamaV1(url: string): string {
  const u = url.replace(/\/+$/, "");
  return /\/v1$/.test(u) ? u : `${u}/v1`;
}

const AI_DEFAULT_MODEL: Record<string, string> = {
  gemini: "gemini-3.6-flash",
  // Groq decommissioned llama-3.3-70b-versatile (2026-08-16). GPT-OSS 120B is
  // Groq's recommended replacement. Override with GROQ_MODEL / AI_MODEL if needed.
  groq: "openai/gpt-oss-120b",
  cerebras: "gpt-oss-120b",
  openrouter: "meta-llama/llama-3.3-70b-instruct:free",
  openai: "gpt-4o-mini",
  anthropic: "claude-sonnet-5",
  ollama: "qwen2.5-coder:7b",
  claude: "sonnet",
};

/** Order tried when falling back (a provider is skipped if not configured). */
const AI_FALLBACK_ORDER = ["groq", "gemini", "cerebras", "openrouter", "openai", "anthropic", "claude", "claude2", "antigravity", "codex", "ollama"];

/** Human labels for the provider picker. */
export const AI_PROVIDER_LABELS: Record<string, string> = {
  aicredits: "AI Credits (paid — monthly cap)",
  groq: "Groq (fast, free)",
  gemini: "Google Gemini (free)",
  cerebras: "Cerebras (very fast, free)",
  openrouter: "OpenRouter",
  openai: "OpenAI",
  anthropic: "Anthropic (Claude API)",
  claude: "Claude on your PC (your Claude plan)",
  antigravity: "Google on your PC (your Antigravity / Google AI plan)",
  codex: "Codex on your PC (your ChatGPT plan)",
  ollama: "Your PC (Ollama) first — unlimited, slower",
};

/** Providers that actually have credentials configured, in fallback order. */
export function listConfiguredProviders(): { id: string; label: string }[] {
  return [...AI_FALLBACK_ORDER, "aicredits"]
    // The PC brain has no static URL (the gateway registers it live), so it's
    // offered whenever its key is set.
    .filter((p) => buildAiConfig(p) !== null || (p === "ollama" && env.ollamaApiKey.length > 0) || (p === "claude" && env.claudeBridgeKey.length > 0))
    .map((p) => ({ id: p, label: AI_PROVIDER_LABELS[p] ?? p }));
}

/** Build a single provider's config, or null if its credentials aren't set. */
function buildAiConfig(provider: string, brain?: BrainEndpoint | null): AiConfig | null {
  switch (provider) {
    case "aicredits": {
      if (!env.aiCreditsApiKey || !URL.canParse(env.aiCreditsBaseUrl)) return null;
      const url = new URL(env.aiCreditsBaseUrl);
      if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) return null;
      return { provider, kind: "openai", apiKey: env.aiCreditsApiKey, baseUrl: url.href.replace(/\/+$/, ""),
        model: env.aiCreditsModel, timeoutMs: 45_000 };
    }
    case "gemini":
      return env.geminiApiKey
        ? { provider, kind: "openai", apiKey: env.geminiApiKey,
            // No trailing slash: the OpenAI SDK appends "/chat/completions".
            baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
            model: env.geminiModel || AI_DEFAULT_MODEL.gemini }
        : null;
    case "groq":
      return env.groqApiKey
        ? { provider, kind: "openai", apiKey: env.groqApiKey,
            baseUrl: "https://api.groq.com/openai/v1",
            model: env.groqModel || AI_DEFAULT_MODEL.groq }
        : null;
    case "cerebras":
      return env.cerebrasApiKey
        ? { provider, kind: "openai", apiKey: env.cerebrasApiKey,
            baseUrl: "https://api.cerebras.ai/v1",
            model: env.cerebrasModel || AI_DEFAULT_MODEL.cerebras }
        : null;
    case "openrouter":
      return env.openrouterApiKey
        ? { provider, kind: "openai", apiKey: env.openrouterApiKey,
            baseUrl: "https://openrouter.ai/api/v1",
            model: env.openrouterModel || AI_DEFAULT_MODEL.openrouter }
        : null;
    case "openai":
      return env.openaiApiKey
        ? { provider, kind: "openai", apiKey: env.openaiApiKey,
            baseUrl: env.openaiBaseUrl || undefined, model: AI_DEFAULT_MODEL.openai }
        : null;
    case "ollama": {
      // A live gateway registration wins over a static OLLAMA_BASE_URL. Vercel
      // can't reach localhost, so on Vercel this is normally the tunnel URL.
      const base = brain?.baseUrl || env.ollamaBaseUrl;
      if (!base) return null;
      return {
        provider, kind: "openai",
        // The gateway's shared secret — never another vendor's key.
        apiKey: env.ollamaApiKey || "ollama",
        baseUrl: ollamaV1(base),
        model: brain?.model || env.ollamaModel || AI_DEFAULT_MODEL.ollama,
        headers: { "ngrok-skip-browser-warning": "1" },
        // A PC that's asleep/too slow shouldn't eat the whole request: fall back.
        timeoutMs: env.ollamaTimeoutMs,
      };
    }
    case "claude": {
      // The Claude bridge on the PC: a live tunnel registration, or a fixed local
      // address when JARVIS runs on that PC. It speaks the OpenAI chat API.
      const base = brain?.claudeUrl || env.claudeBridgeUrl;
      if (!base || !env.claudeBridgeKey) return null;
      return {
        provider, kind: "openai", apiKey: env.claudeBridgeKey, baseUrl: ollamaV1(base),
        model: brain?.claudeModel || env.claudeModel || AI_DEFAULT_MODEL.claude,
        timeoutMs: env.claudeTimeoutMs,
      };
    }
    case "claude2":
      // your second Claude account's bridge on this PC (same key, its own sign-in) — after "claude"
      return (process.env.CLAUDE2_BRIDGE_URL ?? "").trim() && env.claudeBridgeKey
        ? { provider, kind: "openai", apiKey: env.claudeBridgeKey, baseUrl: ollamaV1(process.env.CLAUDE2_BRIDGE_URL!.trim()), model: env.claudeModel || AI_DEFAULT_MODEL.claude, timeoutMs: env.claudeTimeoutMs }
        : null;
    case "antigravity":
      // Gemini CLI on this PC, signed in with your Google AI plan (only when JARVIS runs on the PC)
      return env.googleBridgeUrl && env.googleBridgeKey
        ? { provider, kind: "openai", apiKey: env.googleBridgeKey, baseUrl: ollamaV1(env.googleBridgeUrl), model: "gemini", timeoutMs: env.googleTimeoutMs }
        : null;
    case "codex":
      // OpenAI's Codex CLI on this PC, signed in with your ChatGPT plan (only when JARVIS runs on the PC)
      return env.codexBridgeUrl && env.codexBridgeKey
        ? { provider, kind: "openai", apiKey: env.codexBridgeKey, baseUrl: ollamaV1(env.codexBridgeUrl), model: "codex", timeoutMs: env.codexTimeoutMs }
        : null;
    case "anthropic":
      return env.aiApiKey
        ? { provider, kind: "anthropic", apiKey: env.aiApiKey, model: AI_DEFAULT_MODEL.anthropic }
        : null;
    default:
      return null;
  }
}

/**
 * The ordered provider chain. The chosen AI_PROVIDER (or, if blank, the first
 * configured provider) is primary; every other configured provider follows as
 * an automatic fallback. AI_MODEL overrides only the primary provider's model.
 */
export function resolveAiConfigs(primaryOverride?: string, brain?: BrainEndpoint | null): AiConfig[] {
  // Speed first: the fastest configured cloud model answers, and a live PC brain
  // (unlimited, but slow on a CPU) is the automatic backup at the end of the
  // chain. Choosing "Your PC (Ollama) first" in Settings — or BRAIN_PRIORITY=first
  // — puts the PC brain in front again. Otherwise a per-user pick wins over the
  // env default, as long as it's configured.
  const picked = (primaryOverride ?? "").toLowerCase();
  // Paid opt-in only. Never insert it into another provider's fallback chain.
  if ((picked || env.aiProvider) === "aicredits") {
    const cfg = buildAiConfig("aicredits");
    return cfg ? [cfg] : [];
  }
  // A PC brain is available when the gateway registered live OR (running JARVIS
  // on the PC itself) Ollama is configured at a fixed local URL.
  const pcBrain = !!brain?.baseUrl || env.ollamaBaseUrl.length > 0;
  const brainFirst = pcBrain && (picked === "ollama" || (!picked && env.brainPriority === "first"));
  const override = brainFirst ? "ollama" : picked === "ollama" ? "" : picked;
  // An old AI_PROVIDER=ollama doesn't force a live PC brain first — speed wins
  // unless the PC was chosen explicitly (Settings or BRAIN_PRIORITY=first).
  const envPrimary = !!brain?.baseUrl && !brainFirst && env.aiProvider === "ollama" ? "" : env.aiProvider;
  const primary = override && buildAiConfig(override, brain) ? override : envPrimary;
  const order = [
    ...(primary && AI_FALLBACK_ORDER.includes(primary) ? [primary] : []),
    ...AI_FALLBACK_ORDER.filter((p) => p !== primary),
  ];
  const seen = new Set<string>();
  const configs: AiConfig[] = [];
  for (const p of order) {
    if (seen.has(p)) continue;
    seen.add(p);
    const cfg = buildAiConfig(p, brain);
    if (cfg) configs.push(cfg);
  }
  // AI_MODEL overrides the primary provider's model — but only when we're using
  // the env default (no per-user override, or the override matches AI_PROVIDER).
  // An AI_MODEL meant for Groq must not be forced onto a UI-picked Cerebras/Gemini.
  const usingEnvPrimary = !override || override === env.aiProvider;
  if (configs.length && env.aiModel && usingEnvPrimary) {
    configs[0] = { ...configs[0], model: env.aiModel };
  }
  return configs;
}

/** The primary (first) provider, or null if none is configured. */
export function resolveAiConfig(): AiConfig | null {
  return resolveAiConfigs()[0] ?? null;
}

/**
 * Vision (screen / image reading) needs a MULTIMODAL model. Several configured
 * providers are text-only on their default models (Groq gpt-oss, Cerebras
 * gpt-oss), so we resolve a separate chain that only includes providers whose
 * model can actually see an image — swapping in a known vision model where the
 * provider's text default wouldn't work.
 */
const VISION_PRIORITY = ["gemini", "openai", "anthropic", "openrouter", "groq"];

/** Known vision-capable model per provider (overrides the text default). */
const VISION_MODEL: Record<string, string> = {
  gemini: "gemini-3.6-flash", // multimodal
  openai: "gpt-4o-mini", // multimodal
  anthropic: "claude-sonnet-5", // multimodal
  // OpenRouter: only used if the user pointed OPENROUTER_MODEL at a vision model.
  openrouter: "meta-llama/llama-3.2-90b-vision-instruct:free",
  // Groq: only when you name a current Groq vision model (GROQ_VISION_MODEL) — Groq retires vision models often
  groq: "",
};

/**
 * Resolve the vision provider chain (best first). Each entry is a normal
 * AiConfig but guaranteed to use a vision-capable model. Returns [] if no
 * configured provider can see images.
 */
export function resolveVisionConfigs(): AiConfig[] {
  const configs: AiConfig[] = [];
  // Claude on your PC reads the screen first when its bridge is running (your Claude plan;
  // CLAUDE_FALLBACK=off keeps it out), then Gemini and the rest.
  const order = env.claudeFallback ? ["claude", ...VISION_PRIORITY] : VISION_PRIORITY;
  for (const p of order) {
    if (p === "claude") {
      const c = buildAiConfig("claude");
      // screen reading wants speed: Claude Haiku (CLAUDE_VISION_MODEL=sonnet for the bigger one)
      if (c) configs.push({ ...c, model: (process.env.CLAUDE_VISION_MODEL || "haiku").trim(), timeoutMs: Math.min(c.timeoutMs ?? 90_000, 90_000) });
      continue;
    }
    const base = buildAiConfig(p);
    if (!base) continue;
    // OpenRouter only joins if the user explicitly set a (vision) model.
    const model = p === "openrouter" ? (env.openrouterModel || VISION_MODEL.openrouter) : p === "groq" ? (process.env.GROQ_VISION_MODEL || "").trim() : VISION_MODEL[p];
    if (!model) continue;
    configs.push({ ...base, model });
  }
  return configs;
}

/** True when at least one configured provider can read images/screens. */
export function hasVision(): boolean {
  return resolveVisionConfigs().length > 0;
}

/** High-level capability matrix used by /api/status and the UI. */
export const capabilities = {
  get database() {
    return env.d1Url.length > 0 && env.d1Key.length > 0;
  },
  get auth() {
    return env.authSecret.length >= 16;
  },
  get ai() {
    return resolveAiConfig() !== null || !!buildAiConfig("aicredits");
  },
  get vision() {
    return hasVision();
  },
  get voice() {
    return env.elevenLabsApiKey.length > 0;
  },
  get search() {
    return env.searchApiKey.length > 0;
  },
  get weather() {
    return env.weatherApiKey.length > 0;
  },
  get websiteData() {
    return env.supabaseUrl.length > 0 && env.supabaseServiceRoleKey.length > 0;
  },
  get compass() {
    return !!(process.env.INFINITY_CRM_TOKEN?.trim() && process.env.INFINITY_CRM_SERVICE_ID?.trim()) || (env.compassSupabaseUrl.length > 0 && env.compassSupabaseServiceRoleKey.length > 0) || (env.compassEmail.length > 0 && env.compassPassword.length > 0);
  },
  get pluslide() {
    return env.pluslideApiKey.length > 0;
  },
  /** EV can publish/read Instagram via an env-level long-lived token. A per-user
   *  OAuth token (Integration table) can also enable it at request time. The
   *  Instagram-Login API (tokens starting "IG") can use "me" as the node, so it
   *  doesn't require a separate business id. */
  get instagram() {
    if (env.instagramAccessToken.length === 0) return false;
    return env.instagramBusinessId.length > 0 || env.instagramAccessToken.startsWith("IG");
  },
  /** DARWIN lead-discovery service is reachable. */
  get darwin() {
    return env.darwinApiUrl.length > 0;
  },
  /** EV can generate images (Magic Hour, or a Gemini/OpenAI key is present). */
  get evImage() {
    if (env.evMediaProvider === "claude") return env.claudeBridgeKey.length > 0;
    if (env.evMediaProvider === "magichour") return env.magicHourApiKey.length > 0;
    return env.magicHourApiKey.length > 0 || env.geminiApiKey.length > 0 || env.openaiApiKey.length > 0;
  },
  /** EV can make videos (Claude motion graphics, or Magic Hour). */
  get evVideo() {
    return env.evMediaProvider === "claude" ? env.claudeBridgeKey.length > 0 : env.magicHourApiKey.length > 0;
  },
  /** Magic Hour is configured — enables high-quality image + video generation. */
  get magicHour() {
    return env.magicHourApiKey.length > 0;
  },
  /** Google Places lead source is connected (real business discovery). */
  get googlePlaces() {
    return env.googlePlacesApiKey.length > 0;
  },
  /** Foursquare Places lead source is connected. */
  get foursquare() {
    return env.foursquareApiKey.length > 0;
  },
  /** Geoapify Places lead source is connected (truly free, no card). */
  get geoapify() {
    return env.geoapifyApiKey.length > 0;
  },
  /** Any automated business-discovery source is connected. */
  get leadDiscovery() {
    return env.googlePlacesApiKey.length > 0 || env.foursquareApiKey.length > 0 || env.geoapifyApiKey.length > 0;
  },
};

export type CapabilityKey = keyof typeof capabilities;
