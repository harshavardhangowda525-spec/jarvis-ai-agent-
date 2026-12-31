# JARVIS AI

A **production-ready, general-purpose personal AI assistant** with realtime
voice, long-term memory, a dynamic tool-using agent, tasks, notes, persistent
conversations, authentication, and an extensible OAuth integration layer.

JARVIS is **not** a predefined-command chatbot. It is a general agent: it
understands natural language, decides whether to answer directly, use a tool,
chain several tools, ask a clarifying question, ask for confirmation, or
honestly say a capability is unavailable. New capabilities are added by
registering a **tool** — the agent loop never changes.

> Speak naturally: _"Search the latest AI news"_, _"Remember that my company is
> Infinity Web and Apps"_, _"Create a task for tomorrow"_, _"Calculate 55000 +
> 18000"_, _"Summarize this PDF"_.

---

## Table of contents

- [Architecture](#architecture)
- [Feature overview](#feature-overview)
- [Tech stack](#tech-stack)
- [Quick start](#quick-start)
- [Environment variables](#environment-variables)
- [AI configuration](#ai-configuration)
- [Realtime voice (ElevenLabs)](#realtime-voice-elevenlabs)
- [Microphone permissions](#microphone-permissions)
- [Database setup](#database-setup)
- [Integrations (OAuth)](#integrations-oauth)
- [Local development](#local-development)
- [Testing](#testing)
- [Production deployment](#production-deployment)
- [Security](#security)
- [Troubleshooting](#troubleshooting)
- [Previous-day briefing](#previous-day-briefing)
- [Your second PC](#your-second-pc)
- [Shut down your laptop by voice](#shut-down-your-laptop-by-voice)
- [Open apps on your PC](#open-apps-on-your-pc)
- [Open links and websites](#open-links-and-websites)
- [Throw to trash (gestures)](#throw-to-trash-gestures)
- [Memory — "remember that…"](#memory--remember-that)
- [NIOS board notifications](#nios-board-notifications)
- [EV daily content](#ev-daily-content)
- [Gesture control](#gesture-control)
- [DARWIN daily lead search](#darwin-daily-lead-search)
- [MIKE — market intelligence](#mike--market-intelligence)
- [JARVIS on your phone](#jarvis-on-your-phone)

---

## Architecture

```
USER SPEAKS
   ↓  (mic → VAD → capture)
ElevenLabs STT  ──►  transcript
   ↓
JARVIS AGENT  (Claude, tool-calling loop)
   ├─ understand intent + context (conversation history + long-term memory)
   ├─ choose: answer · use tool · chain tools · clarify · confirm · decline
   ├─ TOOL REGISTRY  (calculator, web search, tasks, notes, memory, time,
   │                  weather, navigation …)  ← add a tool to add a capability
   └─ stream response (NDJSON: activity · text · tool · navigate · done)
   ↓
ElevenLabs streaming TTS  ──►  JARVIS SPEAKS  (barge-in interruptible)
```

Key modules:

| Layer | Location |
|------|----------|
| AI agent loop | `src/lib/ai/agent.ts` |
| Tool registry + tools | `src/lib/tools/*` |
| Voice provider abstraction | `src/lib/voice/provider.ts`, `elevenlabs.ts` |
| Realtime voice client | `src/hooks/useVoice.ts` |
| Agent streaming client | `src/hooks/useAgent.ts` |
| Auth (JWT + bcrypt + sessions) | `src/lib/auth/*`, `src/middleware.ts` |
| Database (Prisma) | `prisma/schema.prisma`, `src/lib/db.ts` |
| API routes | `src/app/api/*` |
| UI (orb, console, panels) | `src/components/*`, `src/app/dashboard/*` |

The **VoiceProvider** interface (`src/lib/voice/provider.ts`) means ElevenLabs
can be swapped for another backend without touching the agent:

```
VoiceProvider
  ├── ElevenLabsVoiceProvider   (implemented)
  └── FutureVoiceProvider       (drop-in replacement)
```

## Feature overview

- **Realtime voice** — continuous, hands-free conversation. Voice-activity
  detection, streaming TTS, and **barge-in** (speak to interrupt JARVIS).
- **General agent** — dynamic tool selection & multi-step chaining via Claude
  tool-calling. No hard-coded commands.
- **Tools** — calculator (safe evaluator, no `eval`), web search (Tavily),
  tasks, notes, long-term memory, time, weather, in-app navigation.
- **Memory** — durable per-user facts, injected into the system prompt.
  Refuses to store secrets.
- **Tasks & notes** — full CRUD by voice, text, or UI.
- **Conversations** — persistent, searchable, renamable, deletable. Voice and
  text share the same context.
- **Files & vision** — analyze images, PDFs, and text documents.
- **Auth** — email/password, bcrypt, signed JWT sessions, per-user isolation.
- **Integrations** — extensible OAuth (Google, GitHub, Slack, Notion, …).
- **Premium UI** — dark, glassy, animated JARVIS orb with IDLE / LISTENING /
  THINKING / SPEAKING / EXECUTING / ERROR / OFFLINE states, live activity feed,
  and system-status panel. Responsive with mobile bottom-nav.
- **Graceful degradation** — a missing API key disables only that capability
  ("web search is not configured") and never crashes the app or fakes results.

## Tech stack

Next.js 14 (App Router) · TypeScript · Tailwind CSS · Prisma · PostgreSQL ·
Zod · `jose` (JWT) · bcrypt · Anthropic Claude · ElevenLabs · Vitest.

## Quick start

```bash
# 1. Install
npm install

# 2. Configure
cp .env.example .env
#   set D1_URL, D1_KEY (Cloudflare D1) and AUTH_SECRET (openssl rand -base64 48)
#   optionally set AI_API_KEY, ELEVENLABS_* , SEARCH_API_KEY, WEATHER_API_KEY

# 3. Create the schema
npm run db:push          # or: npm run db:migrate   (prisma migrate deploy)

# 4. Run
npm run dev              # http://localhost:3000
```

Sign up at `/signup`, then open the dashboard and click **Enable JARVIS Voice**.

## Environment variables

See [`.env.example`](./.env.example). Summary:

| Variable | Required | Purpose |
|---|---|---|
| `D1_URL` | ✅ | Address of the `jarvis-db` Worker (Cloudflare D1) |
| `D1_KEY` | ✅ | That Worker's secret key |
| `DATABASE_URL`, `OLD_DATABASE_URL` | — | Old Neon databases, only read by `npm run move-data` |
| `AUTH_SECRET` | ✅ | Signs session JWTs (≥ 32 chars) |
| `APP_URL` | ✅ | Public base URL (OAuth callbacks) |
| `AI_PROVIDER` | optional | `gemini` \| `groq` \| `openai` \| `anthropic` (inferred if blank) |
| `GEMINI_API_KEY` | for reasoning | Google Gemini key — **free** at aistudio.google.com |
| `GROQ_API_KEY` | alt | Groq key — free, very fast |
| `OPENAI_API_KEY` / `OPENAI_BASE_URL` | alt | OpenAI or any compatible endpoint |
| `AI_API_KEY` | alt | Anthropic key (paid; native PDF/vision) |
| `AI_MODEL` | optional | Model override; sensible per-provider default if blank |
| `ELEVENLABS_API_KEY` | for voice | ElevenLabs key (server-only) |
| `ELEVENLABS_VOICE_ID` | for voice | Voice used for speech |
| `ELEVENLABS_MODEL_ID` | optional | Default `eleven_turbo_v2_5` (low latency) |
| `ELEVENLABS_STT_MODEL_ID` | optional | Default `scribe_v1` |
| `SEARCH_API_KEY` | for web search | Tavily key |
| `SEARXNG_URL` | optional (DARWIN) | Your own SearXNG instance — free, unlimited web search for DARWIN |
| `BRAVE_SEARCH_API_KEY` | optional (DARWIN) | Brave Search API key (free plan) |
| `SERPER_API_KEY` | optional (DARWIN) | Serper.dev key (Google results, free searches on sign-up) |
| `WEATHER_API_KEY` | for weather | OpenWeatherMap key |
| `GOOGLE_/GITHUB_/SLACK_/NOTION_*` | per integration | OAuth client credentials |

**Missing keys degrade gracefully** — the rest of JARVIS keeps working.

## AI configuration

The agent is **provider-agnostic**. Choose one via `AI_PROVIDER` (or just set a
key and it's inferred):

- **Gemini** (`AI_PROVIDER=gemini`, `GEMINI_API_KEY`) — **free**, recommended.
  Uses Google's OpenAI-compatible endpoint.
- **Groq** (`AI_PROVIDER=groq`, `GROQ_API_KEY`) — free, very low latency.
- **OpenAI / compatible** (`AI_PROVIDER=openai`, `OPENAI_API_KEY`, optional
  `OPENAI_BASE_URL`).
- **Anthropic** (`AI_PROVIDER=anthropic`, `AI_API_KEY`) — paid; native PDF +
  vision.

Provider resolution lives in `src/lib/env.ts` (`resolveAiConfig`) and the loop
in `src/lib/ai/agent.ts` dispatches to the Anthropic or OpenAI-compatible path.
Tools are defined in `src/lib/tools/` and registered in
`src/lib/tools/registry.ts`. To add a capability, implement a `ToolDefinition`
(name, description, Zod schema + JSON `inputSchema`, `execute`) and add it to
the registry — the model discovers and uses it automatically, regardless of
provider.

## Realtime voice (ElevenLabs)

- **STT**: recorded microphone audio → `POST /api/voice/stt` → ElevenLabs
  speech-to-text → transcript.
- **TTS**: reply text → `POST /api/voice/tts` → ElevenLabs **streaming**
  endpoint (`eleven_turbo_v2_5`, `optimize_streaming_latency`) piped straight to
  the browser for low time-to-first-audio.
- The **API key never reaches the browser** — all provider calls go through
  server routes.
- If `ELEVENLABS_API_KEY` is missing the UI shows _"JARVIS voice is not
  configured"_ and text chat still works. Nothing is faked.

Voice selection is configurable per user (Settings → Voice) and via
`ELEVENLABS_VOICE_ID`. It is never hard-coded.


### ULTRON's voice

ULTRON sounds dangerous: a deep, husky voice (`ULTRON_VOICE_ID`) delivered cold
and dramatic, then darkened in your browser. The effect pitches it down, adds a
heavy low end, a gritty edge, a faint metallic ring and a dark cavernous
reverb. It applies to ULTRON only; JARVIS, EV and DARWIN are unchanged.

- Tune the delivery with `ULTRON_VOICE_STYLE` (0–1, default 0.65, more = more dramatic),
  `ULTRON_VOICE_STABILITY` (0–1, default 0.28, less = more restless) and
  `ULTRON_VOICE_SPEED` (0.7–1.2, default 0.92).
- The effect's settings are in `src/lib/voice/ultron-fx.ts`.
- To turn the effect off in one browser, run
  `localStorage.setItem("jarvis.ultron.voicefx", "off")` in its console.
- Without an ElevenLabs key, ULTRON's free browser voice is set as slow and low
  as the browser allows. The effect needs the ElevenLabs voice.

## Microphone permissions

Browsers require a user gesture and explicit permission before capturing audio
or playing sound. JARVIS handles this:

1. On load it shows **INITIALIZING VOICE…**, then **Enable JARVIS Voice**.
2. Clicking it (a user gesture) requests mic permission and opens the realtime
   session. After that you don't click before each sentence — it's continuous.
3. Denied/blocked permission shows a clear retry path. `NotFoundError`,
   playback-blocked, and network errors all surface friendly messages.

## Database setup

Cloudflare D1 (SQLite). Files over 256 KB are stored in pieces (`BlobPart`), because D1 refuses values over 2 MB. `npm run move-data` copies the old Neon databases across: it only reads Neon, never overwrites D1, carries on where it stopped, and switches off anything that was waiting to be sent. Models: `User`, `Profile`,
`VoicePreference`, `Session`, `Conversation`, `Message`, `Memory`, `Task`,
`Note`, `ToolLog`, `Integration`. Every user-owned row carries `userId` and all
queries are scoped to the authenticated user (RLS-friendly).

```bash
npm run db:push          # dev: sync schema
npm run db:migrate       # prod: prisma migrate deploy (uses prisma/migrations)
npm run db:seed          # optional demo user (demo@jarvis.ai / demopassword123)
```

## Integrations (OAuth)

`src/lib/integrations/providers.ts` defines an extensible provider registry. A
provider becomes connectable only when its client credentials are set; the flow
is `GET /api/integrations/:id/connect` → provider consent → `.../callback`
(state-verified token exchange). Integrations are marked **connected only after
a successful exchange** — never faked. Disconnect clears stored tokens.

## Local development

```bash
npm run dev          # dev server
npm run lint         # eslint
npm run typecheck    # tsc --noEmit
npm test             # vitest
npm run build        # production build
```

## Run everything on your PC (fastest with Ollama)

`npm run local` runs the whole app — JARVIS, EV, DARWIN and ULTRON's dashboard —
plus the ULTRON runtime on your own computer, in one window. ULTRON reaches
Ollama directly on `127.0.0.1`, and the app uses the **same database** as your
Vercel app, so your account, memories, leads and chats are identical in both places.

```bash
# one time: copy your app settings from Vercel
npx vercel login
npx vercel link
npx vercel env pull .env.local --environment=production

npm run local        # builds when the code changed, starts everything, opens http://localhost:3000
```

- JARVIS, EV and DARWIN answer with Groq, with Gemini as the backup.
- ULTRON runs on OpenRouter (`OPENROUTER_API_KEY` in `.env.local` or `edith/.env`;
  get one at openrouter.ai/keys). This PC's Ollama is its backup whenever OpenRouter
  fails (rate limit, outage, bad key). Without an OpenRouter key it runs on Ollama
  alone, and `npm run local` says so. See "Which brain each agent uses" below.
- If Ollama is installed but not running, `npm run local` starts it, and it tells you
  if ULTRON's model still needs `ollama pull`. ULTRON's model is `ULTRON_OLLAMA_MODEL` (or `OLLAMA_MODEL`)
  in `edith/.env`, `qwen2.5:3b` by default; a coder model such as
  `qwen2.5-coder:7b` writes better code if your PC can run it.
- EV's images keep your public Vercel address (`JARVIS_URL` in `edith/.env`, or
  `APP_URL`) so Instagram can still fetch them.
- Google sign-in locally needs `http://localhost:3000/api/integrations/google/callback`
  added to your OAuth client's redirect URIs.
- Values marked "Sensitive" on Vercel can't be pulled — copy those into `.env.local` by hand.
- `npm run local -- --rebuild` forces a fresh build; `JARVIS_LOCAL_PORT` changes the port.

## Testing

Automated (Vitest): safe math evaluator + calculator, tool registry &
capability gating, password hashing, JWT sign/verify, request validation, and
**live DB integration** tests for memory (incl. secret-refusal), tasks, notes,
and **per-user isolation**. DB tests auto-skip if `D1_URL` / `D1_KEY` are unset.

```bash
npm test
```

Manual QA checklist: microphone permission, continuous conversation,
interruption (barge-in), reconnect, mute/unmute, tool execution, memory recall,
task creation, multi-step requests, mobile layout, and missing-key degradation.

## Production deployment

**Vercel** (recommended): import the repo, set the environment variables, and
deploy. `vercel.json` sets the build command
(`prisma generate && prisma migrate deploy && next build`) and per-route
function durations. Point `APP_URL` at your domain and add matching OAuth
callback URLs.

**Docker**:

```bash
docker build -t jarvis-ai .
docker run -p 3000:3000 --env-file .env jarvis-ai
# entrypoint runs `prisma migrate deploy` then `next start`
```

**Health check**: `GET /api/health` returns `200` when the DB is reachable
(`503` otherwise) plus AI/voice configuration status — wire it to your load
balancer / uptime monitor.

## Security

- Passwords hashed with bcrypt (cost 12); never stored in plaintext.
- Stateless **and** revocable sessions: signed JWT (HS256) + a `Session` row
  that can be revoked (Settings → Security → sign out other sessions).
- All secrets are server-side; the ElevenLabs/AI keys never reach the client.
- Zod validation on every input; rate limiting on auth, agent, voice, and file
  routes; safe error mapping (no stack traces leaked).
- Strict per-user data isolation on every query.
- Security headers (`X-Frame-Options`, `X-Content-Type-Options`,
  `Referrer-Policy`, `Permissions-Policy`).
- The calculator uses a hand-written parser — **no `eval`/`Function`**.
- Memory refuses to store passwords, keys, and tokens.
- A **biometric gate** (face unlock) stands in front of JARVIS for every browser
  session — see [Face unlock](#face-unlock-biometric-gate).

## Troubleshooting

| Symptom | Fix |
|---|---|
| "Database is not configured" | Set `D1_URL` and `D1_KEY` in `.env.local`. |
| "The AI model is not configured" in the `npm run local` window | JARVIS found no AI key. `npm run local` now also uses the `GROQ_API_KEY` / `GEMINI_API_KEY` in `edith/.env` (where they lived when ULTRON used Groq) and says so at startup. If neither file has one, add a free key to `.env.local`: console.groq.com/keys or aistudio.google.com/apikey. |
| "Can't reach the database" | Check the internet, then `D1_URL` / `D1_KEY`. If Cloudflare's free daily limit is used up, it opens again at 5:30 AM India time. |
| "The AI model is not configured" | Set `AI_API_KEY`. |
| "JARVIS voice is not configured" | Set `ELEVENLABS_API_KEY` (+ `ELEVENLABS_VOICE_ID`). |
| Mic not working | Grant permission; use `https://` or `localhost`; click **Enable JARVIS Voice**. |
| "The configured voice ID was not found" | Fix `ELEVENLABS_VOICE_ID` or pick a voice in Settings. |
| Web search says not configured | Set `SEARCH_API_KEY` (Tavily). |
| OAuth connect returns "not configured" | Add that provider's client id/secret. |

---

Built as a real, deployable agent — not a mockup. Add a tool, and JARVIS can do
something new.

## System analysis ("Analyze the system")

Say or type **"Analyze the system"** (or "run a self-diagnostic", "diagnose
yourself"). JARVIS runs a read-only check of itself and shows it as a
holographic scan:

- **The scan:** the core expands into SYSTEM ANALYSIS MODE, the rings turn and
  a beam sweeps around it. Each agent (EV, DARWIN, MIKE, RUBIN, ULTRON, Voice)
  is a node connected to the core.
- **What it follows:** the node being checked pulses, and data flows between
  it and the core.
- **Results:** a real problem flashes the node amber (attention) or red
  (fault). A node whose checks pass turns green (verified). A node with
  nothing set up is grey (not in use).
- **Progress:** the counter is checks completed out of checks planned. When it
  finishes, the problems are listed and JARVIS reads out the result.

Every check is done for real, at that moment:

| Stage | What it checks |
|---|---|
| Core | database, sign-in secret, each agent's brain routing, each AI provider's own model list (a free call that proves the key works and the model exists), the PC brain, tool failures in 24 h |
| Agents | per agent: its configuration, its latest run (EV's daily content, DARWIN's search), its failures in the last 24 h; Binance for MIKE; ElevenLabs quota for voice; ULTRON is checked by your browser, on your own computer |
| Connections | Gmail for DARWIN, the DARWIN → RUBIN handover, the shared memory |
| Performance | database latency, slowest tool, database size, media stored in the database |
| Self-diagnostic | Next.js version against known advisories, accounts and sign-up, the lock screen setup |

Nothing is changed, sent or spent. The steps arrive from the server as they
happen (`POST /api/system/analyze`, NDJSON), and the screen plays them at a
readable pace. It can run at most 3 times a minute.

## JARVIS on your phone

JARVIS installs on your phone as an app (a PWA — no Play Store needed). It's
your **online** JARVIS (the Vercel deployment), so it works anywhere with
internet, even when your PC is off. PC-only agents (ULTRON, opening apps on
the PC) still need the PC.

1. On the phone, open `https://<your-jarvis>.vercel.app/app` in **Chrome**
   (Android) or **Safari** (iPhone). On the PC you can open `/app` and scan
   the QR code instead.
2. Android: tap **Install JARVIS** (or Chrome ⋮ → *Install app*).
   iPhone: Share → *Add to Home Screen*.
3. Open JARVIS from the home screen, sign in once, allow the microphone.

Long-press the icon for shortcuts: DARWIN CRM, Agent tasks, DARWIN and RUBIN
chats. Offline, the app shows an "offline" screen — nothing is cached or sent
while offline. A link from the PC (`localhost`/LAN address) only works on the
same network; use the Vercel address for anywhere access. Install from the
Systems menu → **Phone app**.

## Previous-day briefing

Open JARVIS and it briefs you on **yesterday** (your own timezone): the core
wakes and scans, a liquid-glass briefing materialises, and — with voice on —
JARVIS reads it out. It stays until you press **Skip**, close it, press Esc or
choose **Ask JARVIS**. It opens once per browser session (a refresh doesn't
repeat it). **Replay** re-reads it; **Expand** shows the full day — accomplishments,
problems and fixes, decisions, next actions and every recorded event (each with a
"forget" button).

Ask any time: "What did I do yesterday?", "Yesterday's briefing", "What did I do
on September 25?", "What did I work on last week?", "Show me my activity from the
last 7 days". Specific questions ("What problems did I encounter?", "What did
DARWIN do yesterday?", "What did I leave unfinished?") are answered by JARVIS
from the same history. Tell JARVIS about work done elsewhere — "I called Iron
Temple Gym, they want a quote", "we decided to price websites at ₹4,999" — and
it's logged. "Forget this event" removes the latest event (or name it).

**What's recorded** (table `ActivityEvent`, in your database — survives restarts,
refreshes and redeploys): your commands and how they went; tasks created and
completed; DARWIN discoveries, pipeline moves, follow-ups and outreach; EV
content, visuals and Instagram publishing; ULTRON goals, completions, fixes and
deployments; emails and calendar events JARVIS created; new NIOS notices; agent
views you opened; every failure. Routine lookups (time, weather, listing) and
repeats are skipped. Passwords, API keys, tokens, private keys, connection
strings and card numbers are redacted before anything is stored.

**Every number is real.** Metrics, the completion ring, the timeline, agent
status, insights and "Continue today" are computed from recorded activity and
your tasks. Anything without enough data says so instead of showing a value.

**Daily summaries** (table `DailySummary`): each finished day is stored as
`{ date, accomplishments, projects, business_progress, development_progress,
problems, solutions, unfinished_tasks, important_decisions, next_actions }` —
built at the end of the day by Vercel Cron (`/api/cron/daily-summary`, 00:15 IST,
needs `CRON_SECRET`), hourly by `npm run local`, and whenever a briefing is opened
(refreshed if more activity for that day turns up).

## Open apps on your PC

"JARVIS, open Spotify", "launch VS Code", "open Word, Excel and PowerPoint",
"start WhatsApp": JARVIS opens the **real installed app** on your computer, not
a web page. It works like the shutdown command: ULTRON, the local runtime
started by `npm run local`, launches the app. JARVIS on Vercel asks it through
the same paired, origin-locked connection.

- **Which apps:** anything in your Start menu, both desktop and Microsoft Store apps, read from Windows' own list (`Get-StartApps`). File Explorer, Settings, Task Manager and Control Panel are always available. On macOS it uses `/Applications`; on Linux, `.desktop` entries.
- **Names can be loose:** "vs code", "calc", "ppt", "this pc", "windows settings" and small typos ("spotfy") all find the right app. Uninstallers and help links are never picked.
- **Not installed:** if the app isn't on the PC but it's a well-known website (Gmail, Amazon, YouTube…), JARVIS opens the website in a new tab straight away (see below). Otherwise it tells you it couldn't find it, suggesting a close match if there is one.
- **ULTRON not running:** JARVIS tells you to start `npm run local`. Websites still open as before.
- **"start …" / "run …"** only open an app when one by that name is installed, so "run the tests" still goes to JARVIS's brain. The brain can also open apps itself (the `open_app` tool) for requests like "I want to code — open VS Code and Spotify".
- **Safety:** ULTRON only launches apps from the computer's own installed list, with a fixed command and no shell, no paths and no arguments. It accepts requests only from your JARVIS app with the pairing token. Turn it off with `ULTRON_APPS=off` in `edith/.env`.

## Open links and websites

Links open **inside JARVIS**, in a liquid-glass browser window with back,
forward, reload, an address bar (type an address, a site name or a search),
maximize, "open in a new tab" and close.

- **What you can say:** "open YouTube", "open Gmail", "open Amazon and search for USB cables", "search YouTube for lo-fi", "open https://github.com/…", "go to example.com/docs", "open this link www.example.org", "open localhost:3000". A link pasted on its own opens too. "Open that link" / "open the second link" open links JARVIS already showed you, and clicking a link button in a reply opens it here (Ctrl/⌘-click for a real tab).
- **How the site runs in the window:**
  - Video/music/map links use the site's official player: YouTube videos, shorts and playlists, Google Maps, Spotify, Vimeo. These work everywhere, including on Vercel.
  - Sites that allow being shown inside other apps load directly.
  - Most big sites (YouTube's home page, Gmail, Amazon, GitHub, Google search…) refuse that. For those, **ULTRON runs the site in a real Chrome/Edge on your PC and streams it into the window**. Your clicks, scrolling, typing and paste go straight to it, so it works like a normal tab. That browser has its own profile (`edith/.browser-profile`), so sign in once and you stay signed in. Sound plays from your PC.
  - Without ULTRON running, those sites show a preview card with an "Open in a new tab" button.
- **App or website?** JARVIS keeps the list of apps installed on your PC (from ULTRON): "open Spotify" launches the Spotify app if it's installed, "open YouTube" opens the website.
- **Real tab:** say "… in a new tab" ("open Gmail in a new tab"), or use the ↗ button in the window. If the browser blocks a tab JARVIS didn't open from a click, ULTRON opens it in your default browser instead.
- **Closing:** the ✕ button, Esc, "close the browser" / "close it", or the gesture for back.
- **Limits of the live view:** file uploads and downloads are off (use "open in a new tab" for those). Some sign-ins, such as Google's, may refuse a browser that's being remote-controlled. If that happens, sign in with "open in a new tab" or use the app. Needs Google Chrome or Microsoft Edge on the PC (or set `ULTRON_BROWSER_PATH`).
- **Windows, macOS, Linux:** on Windows 10/11 it uses Google Chrome if installed, otherwise Microsoft Edge (always there). Chrome and Edge each keep their own profile folder. If a browser from an earlier run is still holding the profile (for example after closing the ULTRON window), ULTRON stops just that browser and carries on. The Windows side is checked on a real Windows machine by the `Windows (ULTRON)` GitHub Actions job.
- **Safety:** only your paired JARVIS page (allowed origin + pairing token) can drive the live browser or open links through ULTRON. Only `http`/`https` addresses are opened, as a single argument with no shell. Camera, microphone and location requests from sites are denied. Turn the live browser off with `ULTRON_BROWSER=off` (and link/app opening with `ULTRON_APPS=off`) in `edith/.env`.

## Throw to trash (gestures)

With a page open in JARVIS's browser, you can pick things off it with your hand and throw them into the small holographic bin in the bottom-right corner. Ads, pop-ups and banners are the obvious ones.

1. **Open hand:** move over the page. A glass ring follows your hand, and an outline shows what you'd grab.
2. **Close your fist** on it and hold it still for a moment. The element lifts off the page, glowing, and follows your hand.
3. **Carry it to the bin.** It leaves a particle trail. The bin glows as you get close, then opens its lid.
4. **Open your hand over the bin.** The element flies in, shrinks and disappears in a dust burst, and the bin settles back to idle. An **Undo** button stays up for a few seconds.

Open your hand anywhere else and the element springs back to where it was. Nothing is removed.

- **Safety:** something is removed only after the whole sequence is done on purpose. All of these must hold:
  - you were holding a real element;
  - you carried it at least a short distance, toward the bin;
  - your fist stayed inside the bin's zone for a moment;
  - your hand opened clearly for a moment.

  So a brief glitch of the camera tracking, a fist over nothing, a fist you never opened, or losing your hand all cancel the grab. While your hand is over the page, a fist grabs (it doesn't open JARVIS) and an open hand drops (it doesn't wake JARVIS). While you're grabbing, the other hand gestures are paused. It uses the gesture camera you already switch on for gesture mode; there is no second camera.
- **What gets removed:** on live pages (running through ULTRON), the real element is hidden in **your local view only**. The website isn't changed; reloading the page brings it back, and so does Undo. Embedded pages (YouTube players, maps, sites shown directly) can't be reached inside, so there the whole page is the thing you pick up, and throwing it closes it.
- **Mouse and touch:** hold **Alt** and drag something into the bin, or **long-press** and drag on a touch screen.
- **Tuning:** the thresholds are in `GRAB_DEFAULTS` in `src/lib/gesture/grab-throw.ts`: fist and open-hand confidence, hold times, grab stillness, release distance, the bin's hitbox and approach radius, and how long lost tracking is tolerated. They can also be passed per page through `<GrabThrowLayer config>`. In development the page shows a small readout and logs `[grab]` steps to the console.
- **Building blocks:**
  - `GrabThrowController` is the pure state machine, with no DOM access.
  - `TrashBin` is the bin component, with the states idle, approaching, ready, receiving and success.
  - `GrabThrowLayer` handles animation, springs, particles and input.
  - Each page view provides a small `GrabSurface` adapter that finds, snapshots and removes things.

## Memory — "remember that…"

Tell JARVIS to remember something and it's kept for good, in your database. It
survives refreshes, restarts and redeploys, and it's shared by JARVIS, EV and
DARWIN on every brain (cloud or your Ollama PC).

- **Saving:** "Remember that my favourite colour is blue", "can you remember I'm allergic to peanuts?", "don't forget I have exams in October", "keep in mind…", "note that…", "for future reference…", "from now on, keep answers short". These are saved directly, without waiting for the AI, so they work even when the PC brain is off. JARVIS confirms: *"Got it. I'll remember that your favourite colour is blue."*
- **Corrections replace:** "remember my favourite colour is green" updates the old fact instead of keeping both.
- **Asking:** "What do you remember about me?" lists everything, with what you asked it to keep first. Questions like "what's my favourite colour?" are answered from memory. What you asked JARVIS to remember always goes into every prompt, even alongside hundreds of facts learned from chats.
- **Forgetting:** "Forget my favourite colour" or "forget what I told you about the gym" removes exactly that. If it's ambiguous, JARVIS asks which one rather than guessing. You can also edit everything on the Memory page.
- **Secrets are never stored:** passwords, PINs, keys, tokens and card numbers. "Remember to call mom at 5" is a reminder, not a memory, so it goes to JARVIS as a task.

## Your second PC

Say **"Jarvis, open TradingView and Zerodha on my second laptop"** to the main PC and they open on the other one.
The second PC shows no orb, has no microphone on and only takes orders from the main PC.

1. On the main PC, double-click `connect-second-pc.cmd` (say Yes to the Windows question).
2. Copy the `JARVIS-Second-PC` folder from the desktop to the second PC and double-click `start-second-pc.cmd` there.

Both PCs must be on the same Wi-Fi, set to *Private* in Windows, with JARVIS running on the main PC. The line between
them is encrypted with a key only those two hold; nothing goes over the internet for "open …" orders. For clicking and
typing there ("in Chrome search for … on my second laptop") the vision AI is sent screenshots of that PC's screen.
It never buys, sells, pays, sends, deletes or shuts down on that PC: it stops and leaves that click to you. If the
second PC is off, JARVIS says so and doesn't keep the order for later. Status: "is my second PC on?". Stop:
"stop on my second PC". Turn off for good: `stop-second-pc.cmd` there, or `connect-second-pc.cmd --off` here.

## Shut down your laptop by voice

Say **"JARVIS, shut down my laptop"** (or "turn off my PC in 10 minutes").

1. JARVIS asks you to confirm — nothing happens until you say **"yes"** (within 20 s).
2. The laptop powers off after a countdown (30 s by default, or the time you said).
3. Changed your mind? Say **"cancel shutdown"**. On Windows you can also run `shutdown /a`.

A website can't switch a computer off, so this goes through ULTRON — JARVIS's
runtime on your laptop, started by `npm run local` (or ULTRON on its own). It
only accepts requests from your JARVIS app with its pairing token, and it can do
exactly two things: shut down after a delay, or cancel. To disable it on a
computer, set `ULTRON_POWER=off` in `edith/.env`. "Power down" / "go to sleep"
still just put JARVIS to sleep — only "laptop / computer / PC" wording turns the
machine off.

## NIOS board notifications

JARVIS watches the official NIOS websites and tells you when a new notice
appears — exams, date sheets, practicals, hall tickets, results, admissions,
fees, anything published:

| Page watched | URL |
| --- | --- |
| NIOS main site | https://www.nios.ac.in/ |
| Secondary & Sr. Secondary | https://sdmis.nios.ac.in/registration/home-notifications |
| Vocational | https://voc.nios.ac.in/registration/home-notifications |
| Results | https://results.nios.ac.in/ |
| Regional Centre Bengaluru | https://rcbengaluru.nios.ac.in/notification.html |
| Other regional centres (optional) | `NIOS_REGIONAL_CENTRES="delhi,chennai"` or say "watch the Delhi regional centre" |

- **First read = history.** What's already on the pages is stored (ask "latest NIOS
  exam notices") but not announced; only notices that appear afterwards alert you.
- **In JARVIS:** while the console is open it checks every 10 minutes — a new notice
  pops up, JARVIS reads it out, and if the tab is in the background you get a
  desktop notification (allow it once from the pop-up).
- **By email:** with Gmail connected (Settings → Integrations), new notices are
  emailed from your Gmail to yourself.
- **When JARVIS is closed:** Vercel Cron calls `/api/cron/nios` daily at 08:00 IST
  (set `CRON_SECRET` in Vercel; the Hobby plan allows one run a day — Pro can run it
  more often by editing `vercel.json`). `npm run local` checks every 15 minutes
  while your PC is on.
- Ask JARVIS: "any new NIOS notifications?", "check NIOS now", "turn off NIOS email alerts".
- Notices are shown exactly as NIOS published them (title, date, link) — always
  confirm on nios.ac.in.

## EV daily content

Every morning EV prepares **today's Instagram package** for Infinity Web & Apps
(a feed post image and a 9:16 Reel) and has it waiting for your approval by
**5:30 AM** (Asia/Kolkata). You don't have to start it.

**Images and videos are motion graphics made by Claude on your PC** (the default —
no Magic Hour, no API key). EV writes a motion-design brief (the message, the
exact on-screen words, palette, and the motion beats with timings); Claude —
through the Claude bridge, your Claude plan — answers with drawing code
(`frame(t)` → SVG); JARVIS checks it and renders it: a PNG for images, an H.264
MP4 (1080×1920, 30 fps for Reels) for videos. Vector shapes, gradients, kinetic
typography and iconographic illustration — not photos.

- Claude's code runs in a locked sandbox (no files, network or Node; time-limited),
  and frames are drawn in a separate helper process, so a bad frame can never
  crash JARVIS. If the code fails, Claude gets the exact error once to fix it.
  Blank images and videos that don't move are rejected, never shown as done.
- Each image or video takes about 1–3 minutes (mostly Claude writing the code)
  and counts against your Claude plan. Claude on the PC must be connected
  (`CLAUDE_FOR_ALL_AGENTS=1` + `start-jarvis.cmd`, or `npm run claude` for the
  online app); otherwise EV says so.
- The daily post image is made the same way; the daily Reel animates it with
  EV's motion render.

To use Magic Hour instead, set `EV_MEDIA_PROVIDER=magichour` and
`MAGICHOUR_API_KEY` (magichour.ai → Developer → API key); `EV_MEDIA_PROVIDER=auto`
also brings back Gemini/OpenAI images as a backup. Optional: `MAGICHOUR_IMAGE_MODEL`,
`MAGICHOUR_VIDEO_MODEL` and their `_RESOLUTION` settings (blank = Magic Hour's
recommended model). Each render uses Magic Hour credits.

A Magic Hour video takes a few minutes. When you ask EV for one in chat, EV
waits about half a minute. If the video isn't done by then, JARVIS keeps
checking in the background (every 10 s, for up to 30 minutes, even across a
page reload). The finished video shows up on EV's screen by itself, ready to
approve, and JARVIS says "Your video is ready". If Magic Hour fails, you get
Magic Hour's own reason instead of silence. The check runs through
`GET /api/ev/render?kind=video&projectId=…`, and each finished file is stored
only once.

**If Magic Hour won't use the picture** (for example "invalid url"), EV
recovers by itself:
1. It tries the same upload again after a few seconds.
2. It uploads the picture again as a PNG.
3. If Magic Hour still refuses, or the render fails while reading the
   picture, EV makes the same video from its description (text-to-video) and
   tells you why.

Magic Hour's exact answer for any failed step is written to the server console
as `[magichour] …`, with the API key never shown.

**Checking Magic Hour from your PC.** `npm run ev:check-video` runs EV's video
steps one by one with your key and prints Magic Hour's exact answer at each:
1. the key;
2. the upload address;
3. the picture upload.

These three are free. `npm run ev:check-video -- --create` also starts one
3-second test video, which uses credits. It tries text-to-video if
image-to-video is refused, then waits for the render. The output is saved to
`magichour-check.txt` (git-ignored). The key and upload signatures are never
printed.

| Time | Step |
| --- | --- |
| 04:00 | **Research.** Reads every past package and EV's content memory, then picks a niche, a service (websites, apps, automation, AI, online ordering/booking, software, redesigns, AI marketing) and a format that haven't been used recently. |
| 04:15 | **Content.** EV's writing brain (`EV_PROVIDER`) writes the topic, hook, caption, CTA, 10–15 hashtags, the creative concept and the Reel story. A draft too close to anything recent is rewritten. |
| 04:45 | **Creative.** A real image from Magic Hour, with no text baked in. |
| 05:00 | **Video.** A real MP4 Reel (1080×1920, about 12 s). The hook lands in the first second, two on-screen beats follow, and a brand end card shows the CTA, 8317480583 and @infinitywebapps. The creative is uploaded to Magic Hour and animated there (image-to-video), then cut into the Reel — this works on Vercel and with `npm run local`. If the Magic Hour clip fails, EV renders the Reel itself from the image (ffmpeg with Inter, bundled) and notes why in the log. The text overlays are drawn with satori + resvg; this works on Windows too, where `next/og` failed with "Invalid URL". |
| 05:20 | **Quality check.** Media exists; the caption exists and matches the creative; the video is a playable 9:16 MP4 of 3–90 s; it doesn't repeat recent topics, hooks or captions; the brand, handle and phone are exact; the positioning is right; there's no placeholder text; there are no unbacked claims (no stats, guarantees, rankings, or prices other than ₹4,999 / ₹55,000); the format is Instagram-friendly; and every publishing detail is present. Text problems are fixed automatically, up to twice. |
| 05:30 | **Ready for approval.** |

If a step runs late, the screen says so and keeps going. It never shows a step as
done before it is. If something fails (a missing key, a provider error), you see
the actual error and a **Retry** button.

**Open EV** and it opens on **TODAY'S CONTENT**. EV's core sits in the middle,
with the IDEA → CREATION → VIDEO → READY → APPROVAL streams around it. You also
see:
- the real post (image, full caption, hashtags, content type, planned posting time);
- the real Reel with play/pause and its actual duration;
- the morning schedule with planned and actual times;
- the log of what EV really did.

EV asks: *"Today's content is ready. Would you like me to publish it?"*

- **Publish:** "Approved", "Publish it", "Go ahead", "Looks good" (or "yes" right after EV asks). This posts the image and the Reel through the Instagram Graph API. It only says published once Instagram returns media ids. If Instagram isn't connected, or `APP_URL` isn't public https, it tells you exactly that.
- **Change it:** "Reject it" or "Regenerate it" (new version, new angle); "Show me another idea"; "Change the caption" (EV rewrites it); "Change the caption to: …" (your words, checked but never rewritten); "Change the video" (new Reel story and style); "Make it more professional" / "Make it more engaging". Every change is a new version, and the old one stays in the history.
- From JARVIS: "Show me today's content" or "Is today's content ready?".

**Nothing publishes without your approval.** The one exception is auto-publish,
which you turn on yourself with `EV_DAILY_AUTOPUBLISH=on`. Then it posts at the
planned time.

**Persistence.** Everything lives in the `EvDaily` table: one row per version,
holding date, topic, hook, caption, hashtags, image and video assets, the QC
report, the log, and status (`draft | generating | ready | approved | published | rejected | failed`)
with `created/ready/approved/published` times. The media are stored in `EvMedia`
and served at your app URL. The package is also mirrored into EV's content memory
and recorded in your activity history. The morning briefing then says, for
example: *"This morning EV generated today's Instagram content, created the
promotional video, and prepared the publishing package. The content is ready for
your approval."*

**What drives it:**
- Vercel Cron `/api/cron/ev-daily` at 04:00, 04:45 and 05:45 IST (needs `CRON_SECRET`).
- `npm run local`, every 5 minutes.
- JARVIS itself, whenever it's open after 04:00.

Each run moves the package forward from where it stopped. Slow Magic Hour renders
and Instagram processing are picked up on the next run.

Settings (all optional): `EV_DAILY=off`, `EV_DAILY_TZ` (default `Asia/Kolkata`),
`EV_DAILY_START` (`04:00`), `EV_DAILY_READY_BY` (`05:30`), `EV_DAILY_POST_TIME`
(`19:00`), `EV_DAILY_AUTOPUBLISH` (`off`), `EV_DAILY_VIDEO` (`auto` | `motion` |
`magichour`), `FFMPEG_PATH` (default: the bundled `ffmpeg-static`).

## Face unlock (biometric gate)

JARVIS opens behind a full-screen authentication gate. It recognizes your face,
then hands over into the JARVIS core: "IDENTITY VERIFIED → WELCOME → JARVIS
ONLINE", and the voice interface switches on.

**JARVIS Face ID: enrolled inside JARVIS, no system settings.**
1. Open **Settings → Face unlock → Enroll face**.
2. A holographic scan guides you: look straight, turn a little to your left and
   right, then blink. It takes about 20 seconds.
3. That's it: next time, JARVIS unlocks when it sees you.

The first time you unlock with your password, JARVIS takes you straight into
enrolment. **Re-enroll** replaces your face; **Remove** deletes it.

**How it works and what is stored:**
- At each step, the face is turned into a 128-number "face descriptor" in your
  browser, using face-api with models served by this app. Only those numbers
  are sent, never a photo or video. While scanning, your live camera view is
  shown inside the holographic scanner, framed on your face with the landmarks
  laid over it. It appears on that screen only and is never recorded or
  uploaded.
- Enrolment keeps several descriptors from different angles. They're
  encrypted with AES-256-GCM, under a key derived from the server's
  `AUTH_SECRET`, in the `FaceTemplate` table. They're decrypted only on the
  server to compare, and never sent back to a browser.
- Only a close, clear face is used: at least 140 px wide and 18% of the camera
  frame, clearly detected. Otherwise the scanner says "Move closer to the
  camera" (or asks for more light) and waits. A small, soft face gives a
  generic descriptor that sits close to everyone's, which is how strangers
  could pass before.
- To unlock, you do a short **liveness** check: look straight, a random
  action (blink, or turn left or right), then look straight again. The server checks
  the steps were done and the timing is plausible, and rejects descriptors that
  are bit-identical (a frozen or replayed image).
- Every look must be within **0.45** of your nearest enrolled sample, their
  average within **0.40**, and every look within **0.42** of your enrolment's
  average face. Measured on photos of 7 people rendered like webcam frames:
  close, clear faces of different people stayed 0.57+ apart. In the browser
  test, the enrolled person scored about 0.14 and a stranger about 0.80.
- **Enrolments from before this standard (version 1) no longer unlock.** JARVIS
  asks for your PIN or password once, then takes you to re-enroll. Sit close to
  the camera, in your usual light.
- Only the server's verdict unlocks. It sets the session-bound unlock cookie
  the middleware enforces.

**Honest limits:** webcam face recognition is convenient, but it isn't as strong
as a dedicated biometric sensor. Someone with a good video of you could try to
fool any webcam. The liveness challenge, strict thresholds, server-side
matching and the lockout make that hard. For stronger protection, you can
*also* turn on the device's own biometrics under Settings → Face unlock →
**Advanced**: Windows Hello with an IR camera, Face ID or Touch ID, via WebAuthn.
Then a **Use Windows Hello** button appears on the gate.

**A PC and Vercel with different `AUTH_SECRET`s** each keep their own
enrolment, so enrol once on each.

**Every launch:**
1. Opening sequence: a point of light → the AI core → "JARVIS SYSTEM
   INITIALIZING" → "BIOMETRIC AUTHENTICATION REQUIRED".
2. The scanner looks for your face: CAMERA READY → FACE DETECTED → ANALYZING
   BIOMETRIC DATA, with landmarks, contours, brackets and a scan line.
3. VERIFYING IDENTITY: the liveness prompts (look straight → blink or turn), then
   the server matches your face. With Advanced device
   biometrics, Windows Hello confirms it instead.
4. The result:
   - **Success:** IDENTITY VERIFIED, then the unlock animation into JARVIS.
   - **Failure:** IDENTITY NOT RECOGNIZED. It never says why. It won't keep
     re-prompting while you sit there: look away, or tap **Scan again**.

**Other states:**
- **Camera:** CAMERA ACCESS REQUIRED and CAMERA ERROR (no camera, blocked or
  busy). Face ID needs the camera; the PIN, password or Windows Hello still
  work.
- **Nothing enrolled:** the PIN or password unlocks, then JARVIS opens
  enrolment.
- **Signed out on a device with face unlock:** the gate signs you in by face.
  "Sign in with password" goes to the normal login page. Signing in with your
  password counts as passing the gate.

**Session rules:**
- An unlock lasts for the browser session only, and 12 hours at most. Closing
  the browser, signing out, or **Lock** (🔒 in the top bar, or Settings) locks
  JARVIS again.
- While locked, every API returns `423 Locked`, not just the pages. The
  exceptions are sign-in, the gate itself, health checks and the
  secret-protected cron routes.
- An unlock that expires while JARVIS is open sends you back to the gate.

**Lockout:**
- Five failed attempts in a row lock the gate for 1 minute. Every kind of
  attempt counts: face not recognized, a dismissed device prompt, a wrong PIN or
  a wrong password. A Face ID scan you didn't finish (prompt not followed) never
  counts.
- Each further lockout doubles the wait, up to 30 minutes.
- While locked out, nothing unlocks, not even the correct PIN or password.

**Good to know:**
- Advanced device biometrics (WebAuthn) belong to one site address. A device
  set up on `http://localhost:3000` (`npm run local`) doesn't work on your
  Vercel domain; set it up on each.
- The implementation is modular, so the method can be swapped later:
  - `lib/gate/server.ts` and `api/gate/*`: verification;
  - `lib/gate/face-match.ts`, `face-template.ts` and `face-id.ts`: Face ID
    (thresholds, liveness, encryption, capture);
  - `lib/gate/token.ts`: the session-bound cookie;
  - `lib/gate/policy.ts`: lockouts;
  - `lib/gate/machine.ts`: UI states;
  - `components/gate/*`: the visuals.

## Mute

Say **"mute"** to any agent: JARVIS, DARWIN, RUBIN, MIKE, EV or ULTRON.
"Jarvis, mute", "mute the mic", "stop listening" and "be quiet" work too.
- The agent **stops talking and stops listening**. Nothing you say is heard or
  acted on, with one exception: the wake phrase.
- Mute applies to every agent: an agent you open next starts muted too.
- A "MUTED — say “Hey JARVIS” or click to unmute" pill shows on every screen.
- **To unmute:**
  - say **"Hey JARVIS"**. "Jarvis, wake up", "OK Jarvis", "Hey Rubin" (or
    Darwin, Mike, Ultron) and "unmute" work too. The agent you're on says "I'm
    back" and listens again.
    - While muted, the browser's recognizer runs only to catch this phrase.
      Everything else is thrown away on the spot: it is never shown, sent or
      acted on.
    - It needs mic permission you already gave. Muting before voice was ever
      on won't trigger a permission prompt; use the pill instead.
    - It works in Chrome and Edge.
  - click the pill;
  - click the mic button in any agent (it's the same switch);
  - type "unmute" in any agent's box;
  - or hold an open palm with gesture mode on.

## Gesture control

Control JARVIS with your hand in front of the camera. It's an extra layer on top
of voice, which keeps working exactly as before.

**Turn it on:** say "Enable gesture mode" (or "Gesture mode"), or click the ✋
in the top bar. The camera opens only then. "Disable gesture mode", the ✋, or
the ⏻ in the tracker turns it off and releases the camera. If the tab stays in
the background for 2 minutes, the camera is also released; it resumes when you
come back.

| Gesture | Action |
| --- | --- |
| Open palm (hold still ~1¼ s) | Wake JARVIS: turns voice on, or unmutes it. The short pause before a swipe doesn't trigger it |
| Closed fist (hold) | **Open JARVIS**, from any screen. On the way it stops JARVIS speaking, the reply in progress and playing media, and closes EV, the browser pop-up, Humanoid View and any briefing. Background jobs keep running |
| Thumbs up (hold) | Approve: EV's daily content, the creative on screen, or text EV is holding |
| Thumbs down (hold) | Reject: EV's content (makes a new version), dismiss a creative, or cancel a pending shutdown |
| Point | Aim: a holographic pointer follows your index finger and highlights what it's on |
| Pinch (thumb + index) | Click whatever you're pointing at, such as an agent node, a button, or EV's Approve |
| Two-finger swipe ← / → | Previous / next item |
| Open hand, swipe → | **Open DARWIN** |
| Open hand, swipe ← | **Open ULTRON** |
| Open hand, swipe ↑ | **Open EV**, also from DARWIN or ULTRON. Your hand must already be in view: raising it into the frame doesn't count |
| Open hand, swipe ↓ | **Open RUBIN**. Your hand must start in view and stay in view at the end: putting your hand down out of the frame doesn't count |

Gestures go through the **same command router as voice**. A thumbs up is the
same as saying "Approved". Thumbs up never confirms a laptop shutdown; that
still needs a spoken "yes".

**One command per gesture:**
- A pose must be clear (confidence threshold), stable for a few frames, and held still for the hold time.
- It then fires once, so holding a thumbs up for 5 seconds is one approval. It re-arms only after your hand shows something else for a moment or leaves the view.
- Each action has a cooldown, and there's a short global one after any command.
- Swipes follow your palm's movement. Sweep about the width of your hand
  or more, in under ⅔ of a second, mostly in one direction. The hand doesn't
  have to be a perfect open palm the whole way: blur, tilt, a side-on
  "karate chop" or slightly curled fingers all work. A moving **fist** never
  navigates.
- Distance is measured in real proportions, so a widescreen (16:9) camera
  needs no more sideways movement than up/down.
- If the camera loses your blurred hand for a moment mid-swipe, the sweep
  still counts.
- Bringing your hand back after a swipe doesn't count as a swipe the other
  way. To go the other way on purpose, rest your hand for about half a second
  first.

**Swipe tips:**
- Sit so your hand fills roughly a fifth of the camera image or more, about
  arm's length. A hand much farther away is too small for the tracker to find.
- Raise your hand, let it settle for a beat, then sweep about one to two hand
  widths, briskly.
- Good, even light helps a lot: a dark room blurs fast movement.
- Watch the tracker in the bottom-right. If it doesn't show your hand's
  landmarks, the camera can't see your hand.
- A pinch clicks on press, and needs a release before the next click.
- The pointer is smoothed with a one-euro filter.

**What you see:**
- A small liquid-glass tracker in the bottom-right, showing hand landmarks, the recognised pose, confidence and hold progress.
- The pointer and its target highlight.
- On each command: "GESTURE DETECTED · THUMBS UP · APPROVED" with a holographic pulse, a JARVIS core reaction, and the action itself.

**Humanoid View** reacts too: the figure turns toward your hand, a beam links its
core to where you point, and its core flashes with each gesture.

**Settings** (⚙ in the tracker):
- Turn gesture mode on or off.
- Set sensitivity: deliberate ↔ responsive; it changes the hold time and confidence needed.
- Show or hide the camera preview behind the landmarks.
- Turn each gesture on or off.
- **Recalibrate**, which learns your pinch distance.

**Privacy.** Hand tracking uses MediaPipe Hand Landmarker (WebAssembly/WebGL)
and runs entirely in your browser. The runtime (`public/vision`, copied from
`node_modules` on install) and the model (`public/models/hand_landmarker.task`)
are served by this app. Camera frames are never uploaded or recorded.

If the camera can't be used (permission blocked, no camera, in use elsewhere,
unplugged), the tracker says why and offers **Try again**. Everything else keeps
working.

## Check DARWIN's lead sources (`npm run darwin:check`)

A key being set doesn't prove it works. This command checks DARWIN's sources
with one small real request each and then runs a real search end to end:

```
npm run darwin:check -- --category gyms --location "Indiranagar, Bengaluru" --count 5
```

1. **Provider health:** each source shows Ready, Authentication failed, Rate
   limited, Quota exhausted, Billing required, Provider error, Unreachable or
   Not configured, with what to do. Key values are never printed.
2. **A real search:** businesses discovered, new leads saved, duplicates
   skipped, filtered out, provider errors and runtime.
3. **A reconnect:** the saved leads are read back with a fresh database
   connection and compared field by field.
4. **Duplicates:** confirms no business is stored twice.

It says PASSED only when real businesses were retrieved, saved and read back.
Add `--health-only` to skip the search, or `--email you@example.com` if there
is more than one account. The same health check is available signed in at
`/api/darwin/health` (`?fresh=1` to check again now).

Geoapify's data comes from OpenStreetMap, so many small businesses have no
phone or website listed. A missing website is shown as unknown, not "no
website". DARWIN's daily run confirms it with Google Places or a web search
(`GOOGLE_PLACES_API_KEY`, `SEARXNG_URL`, `BRAVE_SEARCH_API_KEY`,
`SEARCH_API_KEY` or `SERPER_API_KEY`).

## How much disk JARVIS uses (`npm run storage`)

`npm run storage` measures what JARVIS and each agent use on this PC, by
category (dependencies, build, cache, models, logs), and lists the database
tables by agent. `npm run storage -- --clean` clears the only thing that's safe
to clear, the Next.js build cache, and shows the size before and after.

Growth is bounded:
- `npm run local` clears the build cache when it passes 400 MB (it was the
  largest item, at about 900 MB);
- RUBEN's log stops at 512 KB plus one old file;
- ULTRON's audit log rolls over at 2 MB.

## DARWIN daily lead search

Every day, DARWIN searches on its own for **50 new, real businesses with no
website** (the target is configurable) in your target locations. It verifies
each one, saves them to the CRM and reports to you through JARVIS. You don't
need to start it.

**How a day runs** (from about 06:00 in `DARWIN_DAILY_TZ`, default Asia/Kolkata):
1. For every location × category you configured, DARWIN reads real businesses from Geoapify (OpenStreetMap). It keeps its position, so a restart continues where it stopped.
2. It removes duplicates. A business is skipped if it's already in DARWIN: same place id, same name/address/coordinates fingerprint, same phone, or the same name within 150 m. It also skips businesses already checked on an earlier day that had a website. Unclear ones are re-checked after 3 weeks.
3. It verifies the website with every available signal:
   - the listing's own website field;
   - the Google business profile (`GOOGLE_PLACES_API_KEY`);
   - a web search (any of the free searches below: SearXNG, Brave, Tavily, Serper), where directories such as Justdial and social pages don't count as websites;
   - a live accessibility check of any site found;
   - domains built from the business name, which only count if the page shows the full name plus the locality or phone.
4. Each business gets one status: **No website**, **Website exists**, **Website unclear**, **Website temporarily unavailable** (or permanently closed). Only **No website** counts toward the target. In strict mode (the default), that also needs an independent confirmation from Google or web search.
5. It checks the phone number (listing, or the Google profile). It then scores the lead from real signals only: no website, phone and mobile, category fit, distance, social presence, and Google reviews and rating. Nothing is invented to raise a score.
6. It saves each lead with its category, phone, address, map links, website status, the verification reasons, the score and needs, the source, the discovery date, and contact and follow-up status.
7. It stops at the target, or when the search area is exhausted, or when the day's API budget is used. It never pads the count.

**Report:** when the search finishes, JARVIS says for example:
*"DARWIN has finished today's lead search. I found 50 new businesses without verified websites. 46 have publicly available phone numbers, and 21 were marked as high-potential leads. I've saved them to your CRM."*
If it found fewer, JARVIS says so and gives the reasons: insufficient businesses, duplicates, unclear website status, missing phone, verification failures, or API limits. A card shows the numbers, and **DAILY REPORT** opens the breakdown (by category, contactable, high-potential, top leads). Ask any time: "DARWIN report", "How many leads did DARWIN find today?"

**In DARWIN:** the **DAILY TARGET** ring (e.g. 37 / 50) shows:
- verified leads and remaining;
- duplicates removed and websites rejected;
- contactable and high-potential leads.

At the target it shows **DAILY TARGET COMPLETE**, with **VIEW LEADS**, **OPEN CRM** and **DAILY REPORT**. The ⚙ opens the daily-search settings:
- target locations and categories;
- the daily target and search radius;
- "only count businesses with a phone";
- strict verification;
- which verification sources are on.

**What drives it.** The leads are ready before you open DARWIN. You don't
need to have JARVIS or DARWIN open while it searches:
- **On Vercel:** Cron `/api/cron/darwin-daily` fires at 06:00 IST and again at
  09:00 as a backup. It needs `CRON_SECRET`. Each call works for about 4
  minutes. If the day's search isn't finished, the call hands on to a fresh
  call of itself, and so on until the target is reached or the search area runs
  out (up to 30 hand-ons, about 2 hours).
- **With `npm run local`:** it searches back-to-back (a few seconds apart) while
  the day's search is unfinished, then checks every 5 minutes. The PC just needs
  to be on.
- **Opening JARVIS or DARWIN** also moves it along.

The scheduler may start up to an hour before `DARWIN_DAILY_START`, because
Vercel fires a daily cron at some point within its hour. So the leads are
ready by the start time, not an hour after it.

A call only hands on when it actually made progress, so a stuck search can't
loop. Only one call works on a day's run at a time.

**Accounts searched.** With `DARWIN_DAILY_LOCATIONS` set, every account gets the
daily search, even one that has never opened DARWIN. Without it, only accounts
that already use DARWIN get it. A day that was waiting for settings (no
location or no Geoapify key yet) starts on the next round once they're added.

**Every lead has a phone number.** Leads have no website *and* a public phone
number by default, so every one of them is someone you can call. Turn this off with
the ⚙ setting "Only count businesses with a phone", or with
`DARWIN_DAILY_REQUIRE_PHONE=off`. The phone can come from any of these, and no
Google Places key is needed:
- **The map listing:** phone, mobile or WhatsApp.
- **Web search** (`SEARCH_API_KEY`), the same search DARWIN uses to confirm there's
  no website. For a business with no listed phone, it also asks for the "contact
  number".
  - A number only counts if it's in a result that names the business, such as
    Justdial, IndiaMART, Sulekha or its Facebook or Instagram page.
  - A number seen once also needs a listing page or the area named. Seen twice, it
    counts either way.
  - Toll-free lines, directory helplines and junk numbers are ignored.
- **Foursquare** (`FOURSQUARE_API_KEY`): the place with the same name within 300 m.
- **Google Places** (`GOOGLE_PLACES_API_KEY`), if you have it.

Each lead records where its phone came from, for example
`web search (www.justdial.com)`. Businesses that list a phone are checked first. With
none of these sources set up, businesses with no listed phone are skipped before any
checks are spent on them. They're looked at again after 3 weeks.

**When a service stops working** (out of credits, key rejected, billing off),
DARWIN says so instead of quietly finding nothing:
- **Recognised failures:**
  - the web search (Tavily) answering `432`/`433` (plan credits used up), `401`
    or `429`;
  - Google Places refusing requests (key, billing, quota);
  - Geoapify rejecting the key or running out of quota.
- **Credits used up or key rejected:** today's search stops. The reason shows on
  the DAILY TARGET card and in the report. **The businesses it had found are
  not written off**: nothing is marked "unclear", and they're checked again once
  the service works. A brief rate limit or outage just pauses the search until
  the next tick.
- **One check service down:** if Google Places is down but the web search works,
  DARWIN carries on with the web search, and vice versa.
- **Already caught by an earlier outage:** businesses marked "unclear" only
  because a check failed are looked at again right away, not in three weeks.

**More free web searches = more leads.** The web search is what confirms a
business really has no website (and finds missing phones and emails), so each
search DARWIN can make is a lead it can verify. DARWIN can use several free
searches together, in this order — set any you have:

| Search | Setting | Free allowance | How to get it |
|---|---|---|---|
| SearXNG | `SEARXNG_URL` | unlimited | **`npm run searxng`** — sets it all up (below) |
| Brave Search | `BRAVE_SEARCH_API_KEY` | ~2,000 / month | Sign up at brave.com/search/api, choose the free plan, create a key |
| Tavily | `SEARCH_API_KEY` | 1,000 / month (shared with JARVIS and MIKE) | tavily.com |
| Serper | `SERPER_API_KEY` | 2,500 searches on sign-up | serper.dev |

**Connect SearXNG (free, unlimited — recommended):**
1. Install [Docker Desktop](https://www.docker.com/products/docker-desktop) and open it once to
   finish its setup. After that `npm run searxng` (and `npm run local`) open it by
   themselves when it's closed. If Docker won't start on Windows: run `wsl --install`
   in PowerShell as Administrator and restart, and check Task Manager → Performance →
   CPU shows "Virtualization: Enabled".
2. In the JARVIS folder run `npm run searxng`. It:
   - creates a private secret in `searxng/.env` (git-ignored);
   - starts SearXNG from `searxng/docker-compose.yml` on `http://localhost:8888`,
     reachable only from this computer, with JSON results on and no rate limiter;
   - checks it answers;
   - writes `SEARXNG_URL="http://localhost:8888"` into `.env.local`.
3. Restart `npm run local`. The start-up lines show "DARWIN web search: SearXNG ✓"
   and, from then on, `npm run local` starts SearXNG by itself if it isn't
   running. `npm run searxng -- stop` stops it.

SearXNG on your PC serves the JARVIS running on your PC. Vercel can't reach it, so
on Vercel DARWIN uses the other searches. If SearXNG's engines don't answer (for
example, blocked by a captcha), DARWIN treats that as an outage, not as "nothing
found", so a business is never judged website-less from an empty search.

When one runs out of searches, rejects its key or is down, DARWIN says so in the
day's log and moves on to the next one for the rest of the day. Only when none of
them can answer does the search pause.

After adding a key, restart JARVIS (`npm run local` reads `.env.local` when it
starts; on Vercel, add it under Environment Variables and redeploy). The start-up
lines list the web searches found ("DARWIN web search: Serper ✓"), and DARWIN's
daily-search settings show them under Verification sources. If today's search had
already stopped (say Tavily ran out), it carries on by itself with the new search —
no need to wait for tomorrow.

**Web searches last the whole month.** Spent freely, the monthly allowances would
be used up in a few days, leaving nothing for the rest of the month. Instead:
- each search with a monthly allowance gets a daily share: what's left ÷ days left;
- the allowances are `DARWIN_BRAVE_MONTHLY` (default 2000),
  `DARWIN_SEARCH_MONTHLY_CREDITS` (Tavily, default 800) and
  `DARWIN_SERPER_MONTHLY` (default 2500) — set them to your plans' sizes, or `0`
  to turn pacing off for that one;
- SearXNG has no allowance, so with it DARWIN is never limited by search;
- with `GOOGLE_PLACES_API_KEY` set, a business Google already settled doesn't
  use a web search at all, unless its phone or email is still missing.

**50 leads by 2:00 PM.** The day's search has a deadline, `DARWIN_DAILY_DEADLINE`
(default `14:00`, in `DARWIN_DAILY_TZ`). If the configured area runs out before the
target, DARWIN widens the search by itself instead of stopping:
1. It adds more kinds of business, 27 in total. Each is one DARWIN can search precisely.
2. It searches further out: first 12 km (or double your radius), then 25 km.

It never pads the count with unverified businesses. A search that started before
the deadline stops there and reports what it found and why it fell short. A search
that only started after the deadline, for example because the PC was off all
morning, runs to the end. The daily budget allows up to 600 map requests (Geoapify's
free tier is 3,000 a day).

**Google Sheet.** With Google connected, each verified lead is added once to a
Google Sheet named **DARWIN Leads** in your Drive. The sheet is created on the first
lead, isn't shared with anyone, and gets a new copy if you delete it. The DAILY TARGET
card has a GOOGLE SHEET button.

It survives restarts and refreshes: progress lives in `DarwinDailyRun`, checked businesses in `DarwinCandidate`, and leads in `DarwinLead`. Each new day starts a new run; earlier leads and reports are kept.

**Automatic outreach email.** DARWIN emails every new lead that has a public
email address, with no draft to approve. It's on by default. Turn it off in the
⚙ daily-search settings or with `DARWIN_AUTO_EMAIL=off`. It needs Google
connected (Settings → Integrations); the email goes from your own Gmail.

The email is a short, honest introduction from Infinity Web & Apps. It is
written only from what DARWIN verified:
- it says "you don't have a website yet" only for leads verified as having none;
- it includes your phone number and Instagram;
- it ends with "reply stop" to opt out.

Safeguards:
- **Once per address, ever.** A second lead with the same address is skipped.
- **Only uncontacted leads.** Leads you've already contacted are skipped, and
  so are leads marked not interested or "do not email".
- **Real addresses only.** Addresses are never guessed, and no-reply addresses
  are skipped.
- **Limits.** At most `DARWIN_AUTO_EMAIL_DAILY_CAP` (40) emails in 24 hours,
  at least `DARWIN_AUTO_EMAIL_GAP_SEC` (45) seconds apart.
- **Stops if Gmail refuses.** On a quota or sign-in error it stops and tries
  again later. Nothing is marked "sent" unless Gmail confirms it.
- **One attempt per lead.** A lead whose email fails is shown as failed and not
  retried.

The daily job sends the emails, so DARWIN doesn't need to be open. The ring shows
"N emailed today · M waiting". Many businesses without a website list no email
at all. Those can't be emailed, so reach them by phone.

**25 emailed by 6:00 PM (email goal).** Alongside the leads goal, DARWIN looks for
`DARWIN_EMAIL_TARGET` (default 25, max 40, 0 turns it off) new no-website businesses
**that have an email address**. It emails each one as it's found, and all of them
by `DARWIN_EMAIL_DEADLINE` (default `18:00`). Change the number any time under
"EMAIL GOAL PER DAY" in the ⚙ settings; today's run picks it up straight away and
re-opens if it had already finished.
- **Where the address comes from.** It comes from the map listing, or from public pages the web search
  (`SEARCH_API_KEY`) finds that name the business. That includes directory listings,
  social pages, and pages mentioning its area. An address is never guessed or built
  from the name. It is taken only if it appears twice, or on a page clearly about
  that business. A directory's own mailbox (support@justdial.com…) never counts.
- **Still no website.** An email at the business's own domain (not Gmail and so on)
  gets that domain checked. If a live site is there, the business has a website and
  is dropped.
- **The search keeps going** after the leads goal is met, until enough businesses with
  an email are found. It stops with enough time to send the last emails before the
  deadline, around 5:30 PM for 25 at a 45-second gap.
- **Each email is written for that business**: its kind of business, its area, and
  its Google rating when that's verified and good. It's sent from your Gmail
  under the safeguards above.
- **Honest shortfall.** If fewer are found, the report says how many and why.
  For example, the others had no public email, or no web search is set up.

The email goal needs automatic email on, Google connected, and ideally a web
search (`SEARXNG_URL`, `BRAVE_SEARCH_API_KEY`, `SEARCH_API_KEY` or `SERPER_API_KEY`). Without the web search, only emails on the map listing count, and
those are rare. Keep `DARWIN_AUTO_EMAIL_DAILY_CAP` at least as high as the goal.

Settings (optional):
- `DARWIN_DAILY=off`
- `DARWIN_DAILY_TZ`
- `DARWIN_DAILY_START` (`06:00`)
- `DARWIN_DAILY_DEADLINE` (`14:00`)
- `DARWIN_DAILY_REQUIRE_PHONE` (`on`)
- `DARWIN_DAILY_TARGET` (`50`)
- `DARWIN_SEARCH_MONTHLY_CREDITS` (`800`; `0` = no pacing): how many Tavily
  credits DARWIN spreads over each month
- `DARWIN_BRAVE_MONTHLY` (`2000`) and `DARWIN_SERPER_MONTHLY` (`2500`): the same
  for Brave and Serper
- `DARWIN_DAILY_LOCATIONS` and `DARWIN_DAILY_CATEGORIES` (comma- or line-separated; also editable in DARWIN)
- **Every area of Bangalore.** By default the daily search covers 75 areas: the
  centre and out to Yelahanka, Whitefield, Electronic City, Sarjapur and Kengeri.
  - Each area has a fixed centre, so no location lookup can fail.
  - Each area is searched within 3 km by default (then double that).
  - Each day starts just after the last area the previous day reached, so the
    whole city gets covered in turn.
  - Turn it off in DARWIN's daily settings (or `DARWIN_ALL_BANGALORE=false`) to
    search only your own locations.
- **Search now.** Say "DARWIN, search for leads now" (in DARWIN or JARVIS), or press
  **START NOW** / **SEARCH MORE NOW** on the daily ring.
  - Before today's search has started, it starts it.
  - After today's search has finished, it searches again for another full batch
    (today's target more), carrying on from the next areas of Bangalore.
  - A search that's already running just keeps going.
- **Keeps going until the target.** If the day's leads aren't all found by
  2 PM, the search logs it and keeps going for the rest of the day, through more
  areas and then a wider radius. A search still short at midnight is closed with
  what it found, and the next day carries on. `DARWIN_KEEP_GOING=false` restores
  the hard 2 PM stop.
  - Extra catch-up runs happen at 12 PM, 4 PM and 8 PM IST on Vercel, on top of
    6 AM and 9 AM. `npm run local` checks every 5 minutes.
  - DARWIN still never invents leads. If Geoapify's daily limit or the
    verification budget runs out, the day ends short and the report says why.
- DARWIN only generates leads from **cafes, restaurants and gyms** — the daily search, its auto-widening, manual searches and the AI tool all refuse other kinds of business. `DARWIN_ONLY_CATEGORIES` changes the list (`all` lifts the limit). Leads already saved in other categories are left as they are.
- `DARWIN_DAILY_STRICT` (`on`)
- `DARWIN_EMAIL_TARGET` (`25`) and `DARWIN_EMAIL_DEADLINE` (`18:00`)

Without Google Places or web search, strict mode can't confirm the absence of a website. Those businesses are reported as "unclear" rather than counted.

## DARWIN: Instagram + No Website Leads

A second, separate daily task. It starts **only after the daily lead search is marked
COMPLETE**, never alongside it. It never changes, delays or reduces the daily target, and
its leads are never mixed into the daily list.

**What it looks for:** businesses with an **active Instagram account** and **no official
website**. These already market themselves online, but have no site. It searches cafes,
restaurants, gyms, salons, spas, clothing stores, clinics, coaching centres, yoga
studios, hotels, bakeries, real-estate agencies, photographers, event planners, beauty
parlours and jewellery stores, in the areas today's daily search covered.

**How each business is checked:**
1. **A real business:** found in the map listings (OpenStreetMap via Geoapify), with its
   real name, address and phone. These are skipped:
   - businesses already in DARWIN's daily list or this list (same listing, phone, or
     name at the same spot);
   - businesses the daily search found with a website;
   - anything this task looked at before.
2. **Instagram = VERIFIED**, only when all three are proven:
   - **the account exists:** instagram.com serves the profile, or search engines index
     Instagram's own profile page for it;
   - **it carries the business's name:** in the handle or the profile name;
   - **it belongs to this business:** the business's own map listing links it, or the
     profile names its area or shows its phone.

   Otherwise it's NOT VERIFIED, and the business is left out.
3. **Website = NO OFFICIAL WEBSITE FOUND:** the same checks as the daily search (listing,
   domains under its name, a web search for an official site), confirmed by an
   independent web search. A listing whose "website" is its Instagram page counts as
   Instagram, not as a website. If the website check can't finish, the business is left
   out.
4. **Only VERIFIED + NO OFFICIAL WEBSITE FOUND is saved**, to its own list, with:
   - name, category, location, phone, Instagram username and URL;
   - both verification results, with the evidence;
   - Instagram activity (followers and posts, when public — otherwise "Counts not
     public", never guessed);
   - lead score, source, date found, contact status, follow-up status and notes.
5. **Score (0–100):** followers, posts, a public phone (mobile scores higher), kinds of
   business that gain most from a website, and a clear business identity. High
   potential = 60+ with a phone.

**Where to see it:**
- On DARWIN's map, the **Instagram + No Website** pill under the daily target.
- In the **CRM**, the **INSTAGRAM + NO WEBSITE** tab:
  - the summary: businesses found, Instagram verified, no website verified,
    contactable, high-potential, duplicates removed and unverified excluded;
  - the verified leads, with contact and follow-up status and notes you can edit.
  - **RUN NOW** works on today's task straight away, but only once the daily target is
    complete.

**Searches:** it needs a web search to verify accounts, ideally SearXNG
(`npm run searxng`, unlimited). With paid-allowance searches it only uses what's left of
**today's** share after the daily search, and its searches count toward each search's
monthly pacing. It makes at most 80 map requests a day.

Settings (optional):
- `DARWIN_INSTAGRAM=off` turns it off.
- `DARWIN_INSTAGRAM_TARGET` (default `20`) sets the leads a day.

## Instagram on your PC

Vercel doesn't copy "Sensitive" values such as `INSTAGRAM_ACCESS_TOKEN` to your PC.
To avoid needing the token in `.env.local`:
- When your Vercel JARVIS uses a working Instagram token (for example when EV
  opens), it saves the connection to your JARVIS database. That's the same place
  Google and the other connections are kept. It only saves after Instagram
  confirms the token works.
- JARVIS on your PC (`npm run local`) reads that saved connection. Open EV once
  on Vercel and Instagram shows as connected on the PC too.
- A renewed token on Vercel replaces the saved one the next time it's used.
- A Facebook-style token (not starting with `IG`) no longer needs
  `INSTAGRAM_BUSINESS_ID`: EV looks up the Instagram business account itself.

If Instagram still isn't connected, EV says exactly why (no token here, or no
business account for the token).

**Publishing from your PC.** Instagram downloads the post and Reel itself, from a
public https address, and your PC's JARVIS runs at `localhost`. The media is kept in
your shared database, so your Vercel app serves the very same files:
- Your Vercel JARVIS saves its own address when you open EV there. This is just
  the address; no secret is stored.
- When you publish from your PC, EV gives Instagram the Vercel address for the
  media.
- Setting `APP_URL` in `.env.local` to your Vercel address works too.

Reels are capped at about 2.5 Mbit/s (under 4 MB for 12 s). A Vercel function
can't send more than 4.5 MB.

## Google Workspace (DARWIN and JARVIS)

Connecting Google (Settings → Integrations) gives JARVIS and DARWIN:
- Gmail and Calendar;
- **Drive, Docs and Sheets**, through the `google_workspace` tool;
- **Contacts**, read-only.

With it they can:
- find files and read Docs, Sheets, Slides and text files;
- create new Docs and Sheets;
- add rows to a Sheet;
- look people up in your Contacts.

They can't delete, overwrite or share anything. Sending email still needs your
approval, except DARWIN's automatic outreach if it's on. DARWIN also uses this for
the DARWIN Leads sheet.

**Reconnect to allow the new permissions.** If Google was connected before this
update, disconnect it and connect again. Until then, Drive, Sheets and Contacts
requests say so, and Gmail and Calendar keep working. In your Google Cloud project,
enable the Google Drive API, the Google Sheets API and the People API. While the
app's OAuth consent screen is in "Testing", add your account as a test user;
Google shows a warning for the Drive permission until the app is verified.

## Which brain each agent uses

| Agent  | Setting             | Default  | Meaning                                  |
| ------ | ------------------- | -------- | ---------------------------------------- |
| JARVIS | `JARVIS_PROVIDER`   | `groq,gemini` | Groq, Gemini as backup              |
| EV     | `EV_PROVIDER`       | `groq,gemini` | Groq, Gemini as backup              |
| DARWIN | `DARWIN_PROVIDER`   | `groq,gemini` | Groq, Gemini as backup              |
| MIKE   | `MIKE_PROVIDER`     | `groq,gemini` | Groq, Gemini as backup              |
| RUBIN  | `RUBIN_PROVIDER`    | `groq,gemini` | Groq, Gemini as backup              |
| ASTON  | `ASTON_PROVIDER`    | `groq,gemini` | Groq, Gemini as backup              |
| FRIDAY | `FRIDAY_PROVIDER`   | `claude,groq,gemini` | Claude on your PC when connected, then Groq, then Gemini |
| ULTRON | `ULTRON_AI_PROVIDER` (edith/.env) | `openrouter,ollama` | OpenRouter (`OPENROUTER_API_KEY`, model `OPENROUTER_MODEL`), with this PC's Ollama as the backup (model: `ULTRON_OLLAMA_MODEL`, else `OLLAMA_MODEL`, else `qwen2.5:3b`) |

`JARVIS_PROVIDER=ollama` puts JARVIS back on your PC brain (then `npm run local`
starts the brain gateway again), and `ULTRON_AI_PROVIDER=ollama` keeps ULTRON on
this PC only.

An old `ULTRON_AI_PROVIDER=groq,gemini` line in `edith/.env` (a previous default)
is turned off automatically, with a note. Any other `ULTRON_AI_PROVIDER` line is
treated as your choice and kept; ULTRON says at startup which setting is in effect.

A provider id (or comma list, tried in that order) means those providers and
nothing else — if they're all offline or out of quota, the agent says so
instead of quietly answering with another model.
`auto` restores the old behaviour: every configured provider, fastest first,
with automatic fallback.

### Claude on your PC as every agent's brain (your Claude plan, no API key)

The **Claude bridge** (`edith/claude-bridge.mjs`) lets the Claude app on your
PC — Claude Code, signed in with your Claude account — think for JARVIS,
DARWIN, RUBIN, EV, MIKE and ASTON. Each step runs `claude -p` once with
Claude's own tools switched off (no files, no shell, no MCP servers, an empty
folder): Claude decides what to say and which of JARVIS's tools to call; JARVIS
runs the tools, exactly as with Groq/Gemini.

1. **Install Claude Code** on the PC (claude.com/claude-code), open a terminal,
   run `claude` and sign in with your Claude account.
2. **JARVIS on the PC** (`start-jarvis.cmd` / `npm run local`): add to
   `.env.local`, then restart:
   ```
   CLAUDE_FOR_ALL_AGENTS=1
   CLAUDE_MODEL=sonnet        # or opus / haiku
   ```
   The bridge starts by itself (`[claude]` lines) and every agent answers with
   Claude first.
3. **Online JARVIS** (Vercel — your phone app): on the PC, in the `edith`
   folder, run `npm run claude` and keep the window open (needs
   `JARVIS_URL=https://your-app.vercel.app` in `edith/.env`). It prints a key;
   add `CLAUDE_BRIDGE_KEY=<that key>` and `CLAUDE_FOR_ALL_AGENTS=1` in Vercel →
   Environment Variables, then redeploy. The bridge reaches Vercel through a
   free Cloudflare tunnel and re-registers every 2 minutes.

Only some agents? Leave `CLAUDE_FOR_ALL_AGENTS` out and put `claude` first in
that agent's list, e.g. `DARWIN_PROVIDER=claude,groq,gemini`.

Good to know:
- Usage counts against your Claude plan's limits. When a limit is hit, or the
  PC is off/asleep, each agent uses its own list (Groq → Gemini) automatically.
- Each step takes ~5–15 s (Claude Code starts per request), so voice replies
  are slower than on Groq; up to 2 run at once (`CLAUDE_MAX_PARALLEL`).
- It can't see images; screen reading keeps using a vision model.
- ULTRON keeps its own brain (OpenRouter → Ollama).
- This uses your personal Claude subscription for your own assistant. For a
  product used by other people, Anthropic's supported route is the API
  (`AI_API_KEY`).
- Troubleshooting: `CLAUDE_BRIDGE_DEBUG_DIR=<folder>` saves each request and
  Claude's raw answer.


## MIKE — market intelligence

> **Note:** this agent no longer has its own console screen. Talk to it in its
> chat (`/dashboard/chat/mike`) — see "Chat with the agents" below. The engine
> described here is unchanged.

MIKE (**Market Intelligence & Knowledge Engine**) is JARVIS's trading-analysis
specialist: a decision-support system that analyses real market data and tells
you when the evidence lines up — and, just as often, that it doesn't. It never
claims an accuracy figure, never promises profit and never places a trade.

**Open it:** say or type *"Activate Mike"* in JARVIS (or pick **MIKE** in the
nav, `/dashboard/mike`). Speech recognition often hears "Mike" as "mic",
"Mick" or "Myke" — *"activate mic"* works too (and from DARWIN and ULTRON),
while microphone phrases like "turn on the mic" or "unmute mic" never open
MIKE. Say *"back to JARVIS"* or *"deactivate mic"* to leave.
MIKE powers up with its own sequence: JARVIS opens an iris onto MIKE's floor,
then the core ignites, market data streams in from every edge, the rings draw
themselves, the boot log reports how the market feeds really came up, and the
panels fly into place. Click or press any key to skip; with "reduce motion"
turned on in your OS it's skipped automatically.

**Data (no key needed):**

| Market | Source | Shown as |
|---|---|---|
| Crypto | Binance public market data (Yahoo `BTC-USD` if Binance is blocked in your region) | `LIVE` |
| Indices, stocks, forex, commodities, ETFs, futures | Yahoo Finance chart feed | `DELAYED` (free feed, may lag), `MARKET CLOSED` or `STALE` |

If a feed can't be reached MIKE shows **LIVE DATA UNAVAILABLE** and makes no
analysis. News context is optional: with `SEARCH_API_KEY` (Tavily) MIKE reads
the last 3 days of headlines and shows them separately as *EXTERNAL
INFORMATION*; without it the analysis is price data only and says so.

**Live chart of any market:** say *"Mike, pull up the Tesla chart"*, *"show me
Reliance on the daily"*, *"open the Bitcoin chart"* — or ask JARVIS
(*"JARVIS, show me the gold chart"* opens MIKE straight onto it). Names are
looked up across every exchange Yahoo Finance covers (NSE/BSE, NYSE/NASDAQ,
LSE, indices, forex, futures, ETFs) plus crypto; the chart's search box does
the same. Crypto streams **tick by tick** from Binance's public WebSocket
(`LIVE STREAM`); other markets have no free streaming feed, so they refresh
every 10 seconds and stay labelled `DELAYED` / `MARKET CLOSED`. If the stream is
blocked where you are, the chart says so and falls back to polling. Scroll to
zoom, hover for OHLC, toggle indicators, and press **Analyze** for a full
MIKE analysis of what's on screen.

**What an analysis does**

1. Fetches the setup timeframe plus up to three higher timeframes and one lower
   (e.g. 15M → 1D, 4H, 1H, 15M, 5M).
2. Analyses each: HH/HL/LH/LL structure, break of structure / change of
   character, support/resistance, liquidity zones, EMA 20/50/200, SMA, RSI,
   MACD, ATR, ADX, Bollinger Bands, VWAP, OBV, Stochastic, Fibonacci — and the
   market regime (trend strength, volatility, breakout, reversal).
3. Runs 8 independent confirmations (structure, trend, momentum, volume,
   volatility, support/resistance, multi-timeframe, news context).
4. Scores **confidence 0–100** as a transparent weighted sum of those checks
   (90+ very strong · 80+ strong · 70+ moderate · 60+ weak · below 60 no-trade
   zone). Confidence measures evidence quality — **it is not a win probability**.
5. Either builds a trade sheet (entry zone, structural stop, 3 targets, R:R,
   invalidation, position size) or says **NO HIGH-CONVICTION SETUP** with the
   reasons (timeframe conflict, weak momentum, poor R:R, abnormal volatility,
   stale data, …).

Position size comes only from your risk settings and the stop distance —
never from confidence. Correlated open setups halve the risk and the daily
limit caps it. Set the account size in **Risk settings** (shield icon).

**Also in MIKE:** a market scanner with a live market panel and ticker; a
**backtester** that replays strategies bar by bar with no look-ahead
(next-bar entries, conservative stops, fees) and labels everything
*BACKTEST RESULTS*; a **signal journal** that records every analysis,
resolves setups from the candles that followed (MFE/MAE, outcome) and adds a
self-audit without ever editing the original; and **alerts** (price levels,
breakouts, volume spikes, RSI, trend reversals, new validated setups) that
only notify you. Alerts are checked while MIKE is open, every 5 minutes by
`npm run local`, and once a day by the Vercel cron (`/api/cron/mike`).

**Voice:** "Mike, scan the market" · "Mike, analyze Bitcoin on the 4 hour" ·
"Mike, find high-confidence setups" · "Mike, explain this chart" ·
"Mike, why is this a no-trade?" · "Mike, compare BTC and ETH" ·
"Mike, backtest this strategy". JARVIS can also ask MIKE directly
("how are the markets?") and gets a structured summary.

> Trading involves substantial risk. Analytical confidence does not guarantee profit.

Env (all optional): `MIKE_PROVIDER` (default `groq,gemini` — Groq, Gemini as backup), `MIKE_VOICE_ID`,
`SEARCH_API_KEY` for news. The new `MikeSignal` / `MikeAlert` tables come with
migration `0011_mike`: your next Vercel deploy applies it (the PC uses the same
database). With a separate local database, run `npm run db:migrate`.


## RUBIN — sales & CRM

> **Note:** this agent no longer has its own console screen. Talk to it in its
> chat (`/dashboard/chat/robin`) — see "Chat with the agents" below. The engine
> described here is unchanged.

*RUBIN was called ROBIN before. "Robin" still works as a voice command, old
`/dashboard/robin` links open RUBIN, and the old `ROBIN_*` settings names still
work. The internal code keeps the `robin` name, for example `/api/robin`.*

RUBIN turns DARWIN's leads into qualified prospects and paying clients. Work
starts after DARWIN finds a business; RUBIN never searches for leads itself:

```
DARWIN → RUBIN → NEW CONTACT → CONTACTED → QUALIFIED → INTERESTED → FOLLOW-UP (+ DEMO) → PROPOSAL SENT (+ NEGOTIATION) → WON / REJECTED → CLIENT
```

**Open it.** Say or type "Rubin", "Activate Rubin", "Open Rubin" or "Start
Rubin". RUBIN answers "Rubin is online. Ready to manage your sales pipeline."
"Rubin, show me today's follow-ups" opens RUBIN and runs the command there.
"Close Rubin", "Deactivate Rubin" or "Get me back to JARVIS" returns to JARVIS.
JARVIS can also relay questions: "JARVIS, ask Rubin how many qualified leads I
have" gets the answer "Rubin reports …".

**The command center** (`/dashboard/rubin`). It is built around one living
holographic core, not a grid of cards. Everything on it is the real CRM,
refreshed every 15 seconds:
- **RUBIN AI core**, at the centre of the screen. Concentric and rotating
  rings, a radial scanning beam, orbiting data particles, waveforms either side,
  a glass highlight and soft bloom. It reacts to what RUBIN is doing:
  - IDLE: slow rotation, breathing glow.
  - LISTENING: the rings expand and contract with your voice.
  - ANALYZING: a radar sweep and fast data particles.
  - PROCESSING (the AI brain is thinking): high-speed rings, a scan line and
    streaming data.
  - FOLLOW-UP: communication waves and notification particles orbiting the core.
  - COMPLETE: an energy pulse and a brief check mark, then back to idle.
  - ERROR: a controlled amber warning pulse, only while the error lasts.
  Click the core (or **COMMAND RUBIN**) to open the command interface, then type
  or use the mic.
- **CRM orbit.** The pipeline curves under the core in eight stages: New
  Contact → Contacted → Qualified → Interested → Follow-Up → Proposal Sent →
  Won, with a Rejected branch. Follow-Up includes demos; Proposal Sent includes
  negotiating; Rejected covers lost, not interested and do-not-contact.
  DARWIN's leads that score well start in Qualified, because Rubin qualifies
  them on arrival. Logging a call then moves them to Contacted.
  - The line between stages carries flowing data.
  - On each line sits the lead that needs you most in the next stage. Hover it
    for its business name, stage and contact status. Drag it onto any stage to
    move it: it travels along the arc, the counter updates, a surge of light
    runs into the stage, and the core reacts. "Undo" puts it back.
  - Click a stage to expand it. You get every lead in it (most in need of you
    first), with search, filters (high priority, follow-up due, reachable, no
    follow-up set) and per-lead actions (schedule a follow-up, move, open). You
    can also drag rows onto the arc.
- **Floating glass panels**, wired into the core:
  - Left: Qualified Leads (+ today), Follow-Ups Today (and overdue),
    Proposals, and Active Conversations (leads you've talked to in the last
    14 days).
  - Right: Conversion Rate (won ÷ all leads), Follow-Up Rate (completed ÷ due,
    last 30 days), Won Leads, and Pending Actions (overdue and today's
    follow-ups, today's demos, unsent draft quotations).
  - Click a panel to open what's behind it. "—" means there isn't enough data
    yet.
- **Live activity** streams along the bottom as it happens.
- **Funnel** and **Revenue** (top-right icons) open as floating views: how far
  leads got, and potential value per stage vs. actual revenue at Won.
- **Other tools** (top-right icons): follow-ups (today, overdue, upcoming),
  demos, quotations, clients (with payments), analytics, settings, and adding a
  lead by hand.
- **Screen sizes.** Desktops get the full experience. Laptops keep the core as
  the main visual. On narrower screens the side panels fold into PIPELINE and
  PERFORMANCE buttons. On phones the core stays centred, the stages scroll
  sideways beneath it, and an expanded stage opens as a bottom sheet.
- Motion respects `prefers-reduced-motion`.

**DARWIN → RUBIN.** With auto-import on (the default), DARWIN's leads come over
on their own. That happens after each daily search tick, after a manual DARWIN
search, and whenever RUBIN is open. You get a note such as "12 new leads
received from Darwin".
- Duplicates are merged into the existing record rather than added again. A
  match on DARWIN record, phone, email, or name plus area counts as a duplicate.
- Emails DARWIN really sent are carried into the lead's contact history.
- Turn auto-import off in RUBIN's settings. "Check DARWIN for leads" then imports
  on demand.

**Qualification.** Each lead is ranked High, Medium, Low or Needs Review from
the facts on record. These include website status, which contact channels it has
(phone, WhatsApp, email, Instagram), Google reviews, category fit and location.
- Every point comes with its reason, for example "High Priority because: • No
  website • Phone available …".
- The ranking only organises your work. It is never a prediction that someone
  will buy.
- You can override any priority.

**Contact tracking.** RUBIN never contacts anyone.
- CALL opens your phone's dialer. Afterwards RUBIN asks "How did the call go?":
  No answer, Busy, Wrong number, Spoke with owner, Interested, Not interested,
  Call later, Wants demo, or Wants quotation. You can add notes and a next
  follow-up.
- WhatsApp, Instagram and email open the app. You then record what happened.
- A message you log is "logged", never "delivered". Only an API confirmation
  (Gmail) counts as sent.

**Lead numbers.** Every lead has its own short number: #1, #2, #3 … in the order
leads arrived, and new leads take the next one.
- The number shows on the orbit bubbles, the stage lists, the lead panel and the
  follow-ups.
- Use it anywhere you'd use the name: "open lead 7", "follow up with 7 tomorrow
  at 4", "move number 12 to interested", "make 5 a client". "lead seven" works
  by voice too.

**Follow-up notes.** Every follow-up keeps your notes.
- "Follow up with 7 tomorrow at 4, note: wants an online menu" (or "… about the
  menu") saves the note with it.
- Without a note, Rubin asks "Any notes for it?", and whatever you say next is
  saved.
- "Done with 7, he wants a quote next week" completes the follow-up with that
  note. A plain "mark the follow-up with 7 done" makes Rubin ask how it went.
- "Note for 7: call after 6 pm" adds a note to lead 7's next follow-up, or to the
  lead itself when none is scheduled.
- **"How many follow-ups do we have?"** gives the breakdown: overdue, today and
  coming up. Each follow-up is read out with its lead number, the time and the
  note you gave, and the list opens on screen. "Which follow-ups are overdue?"
  and "today's follow-ups" narrow it down.

**Reminder emails.** Before each follow-up and demo is due (an hour before by
default), Rubin emails you a reminder.
- It's sent from your connected Gmail to your own address; it never goes to a
  lead.
- Each reminder has the lead number and name, what to do (call, WhatsApp,
  meeting…), when, the phone number, your notes, and a link that opens the lead.
- Several things coming up at once go out as one email. Each follow-up and demo
  is reminded once. Something already more than 2 hours overdue isn't reminded.
- Turn it off, change the timing (15 min to 1 day before) or send reminders to
  another address under RUBIN → Settings → Reminder emails.
- Rubin checks for reminders:
  - every minute with `npm run local`;
  - every 2 minutes while JARVIS is open in a browser;
  - on each request to `GET /api/cron/robin` (with `Authorization: Bearer
    <CRON_SECRET>`).
- Vercel's free plan only runs scheduled jobs once a day. If you only use the
  Vercel site, keep JARVIS open, or have a free pinger such as cron-job.org call
  `/api/cron/robin` every 5 minutes.
- Google must be connected in JARVIS Settings for the emails to go out.

**Your commands come first.** RUBIN talks like a friend and does what you tell
it straight away, with no "are you sure?". Your command is the approval, whether
you give it by voice, by click or by dragging a card. That includes WON, LOST,
DO NOT CONTACT, accepting a quotation, converting to a client and emailing a
quotation.
- Say **"undo"** to put the last stage move back. The full history is always kept.
- RUBIN never makes those decisions on its own: DARWIN imports, qualification and
  logged calls never mark a lead won or lost.
- RUBIN asks a question only when it can't tell what you mean: which lead when
  several match, or a missing time or price.
- It still never invents numbers or prices and never claims a message was
  delivered.

**Quotations.** Set your services and prices under RUBIN → Settings. Prices start
empty; RUBIN never invents or changes a price. A quotation includes discount,
tax (GST %), validity and payment terms, and it is a professional A4 PDF. Send
it yourself ("I sent it") or email the PDF from your Gmail after confirming.
When it is accepted, RUBIN offers to make them a client ("make ABC Café a
client" also works). The client keeps the lead's whole history.

**Voice commands** (handled instantly; anything else goes to RUBIN's AI brain on
JARVIS's AI router):
- "show me today's follow-ups"
- "show my highest-priority leads"
- "show qualified leads"
- "show leads that haven't been contacted"
- "show all quotations"
- "show my CRM" / "show the sales pipeline" / "show my potential revenue"
- "show won clients"
- "mark ABC Café as interested"
- "move ABC Café to quotation sent"
- "mark this lead as not interested"
- "schedule a follow-up with ABC Café tomorrow at 4 PM"
- "book a demo with Prime Clinic on Friday at 11"
- "open ABC Café"
- "how many clients did I win this month?"
- "show me my conversion rate"
- "what's my day?"
- "make ABC Café a client"
- "undo"

If a name matches several leads, RUBIN asks which one. A morning sales
briefing plays the first time RUBIN opens each day; it can be turned off in
Settings. Demo reminders arrive 30 minutes before, in RUBIN, and as a browser
notification if you've allowed those.

**Data.** Everything lives in Postgres (migration `0013_robin`). Your next Vercel
deploy applies it; with a separate local database, run `npm run db:migrate`. The
tables:
- leads, score history, stage history
- activities, calls and messages, follow-ups, demos
- quotations and their items
- clients, payments
- services, settings, notifications, audit log

Every change records who made it: you, voice, RUBIN, DARWIN or a webhook.

Env (all optional):
- `RUBIN_PROVIDER` (default `groq,gemini`)
- `RUBIN_VOICE_ID` (ElevenLabs voice). Leave it unset to let Rubin use its own
  voice. The first time RUBIN opens with `ELEVENLABS_API_KEY` set, it designs a
  voice with ElevenLabs Voice Design and saves it to your ElevenLabs account. The
  default description is a warm, friendly young male voice with a light Indian
  English accent. To change it, describe a different voice in RUBIN → ⚙ Settings →
  RUBIN'S VOICE and press "Create a new voice". Until the designed voice exists, or
  if your plan can't design voices, Rubin speaks with the stock voice "Eric".
- `RUBIN_WEBHOOK_SECRET` turns on `POST /api/robin/webhook`, which other systems
  can use to send a new lead or a reply. Requests are signed with
  HMAC-SHA256: `x-robin-signature: sha256=<hex of "timestamp.body">` and
  `x-robin-timestamp`, and must be no more than 5 minutes old.

## ASTON — website & app demos

Say *"Create a premium website for a cafe called Brew & Bloom in Indiranagar"*
(or *"Get ASTON to build an app demo for this gym"*). JARVIS writes a brief and
hands it to **ASTON** as a tracked task (Agent tasks). ASTON:

1. writes the content (sections, menu, FAQ, walkthrough notes) with its AI
   (`ASTON_PROVIDER`, default Groq → Gemini);
2. builds a complete responsive page (or a phone-app prototype) from it —
   working navigation, demo-safe forms, accessible, reduced-motion aware;
3. runs **real checks** on the page (structure, every link target, labels,
   phone/WhatsApp links, valid scripts, size, WCAG colour contrast…). A build
   that fails is kept as a failed version and is **never** offered;
4. saves it as a new **version** with a private preview link `/p/<token>`.

Contact details (phone, email, address, hours, Instagram) come **only** from
what you said or the CRM lead — never from the model. Anything missing is shown
as a dashed *placeholder* and listed in the demo notes.

When it's done JARVIS says *"ASTON has finished … would you like me to open
it?"* — it never opens anything by itself. Then:

- **"Yes, open it"** / **Open preview** — shows it (in JARVIS, or a new tab);
- **"Walk me through it"** — JARVIS scrolls the real page section by section
  while explaining it, checks it at phone width, then asks whether to change
  anything or approve;
- **"Make it darker / add a booking button…"** or **Request changes** — a new
  version; earlier versions stay viewable;
- **Approve** — recorded only. Nothing is ever deployed or published.

Previews are sandboxed: the page's scripts run in their own isolated origin
(they can't reach JARVIS or your session), can't connect anywhere and forms
send nothing. *New preview link* revokes the old one. All demos:
**Systems → ASTON demos** (`/dashboard/aston`); ASTON's chat: *"open ASTON"*.

## FRIDAY — 3D models, renders & the agentic workspace

Tell JARVIS *"Friday, model the EDITH smart glasses"* or *"make a 3D model of a
coffee grinder"*, or open **FRIDAY** (`/dashboard/friday`, or say *"open Friday"*).
Friday's brain writes a structured model plan (millimetres; front faces −Y,
+X = right in the front view, +Z = up). **Blender** builds the real geometry
from it (`scripts/friday/build.py`). Then Friday saves `model.blend`, exports
`model.glb`, and renders ten views: front, rear, left, right, top and bottom
(orthographic), front and rear three-quarter, a detail close-up, and an
exploded/internal view.

**Nothing is called done until it's checked.** Every file must exist, the GLB
must be a valid glTF binary, and every render must be a decodable, non-blank
image of the right size. Progress comes from Blender's own report lines. Cancel
a task and Blender itself stops.

**Specs.** Friday searches your notes and memory. What they say, and what you
said, is listed as *verified*. Everything else is listed as an *assumption*,
and parts your specs don't establish are marked *conceptual*. A hit on "EDITH"
alone isn't enough to count, because that was also ULTRON's old name.

**Versions.** Every change ("make the frame thinner", "change the material to
matte black") is a new version. Earlier versions are never touched. A view
whose model and settings didn't change is copied instead of re-rendered.

```
FridayProjects/<project>/project_metadata.json
FridayProjects/<project>/versions/v001/{plan.json, model.blend, model.glb, renders/*.png, manifest.json}
```

**Exports:** BLEND, GLB, glTF, PNG, JPEG and STL. These are visual concepts,
not engineering-ready CAD.

### Two modes

- **Chat (the default).** A normal chatbot: "PROJECT: FRIDAY".
- **`activate agentic view`** opens the full-screen workspace. It has:
  - the status strip;
  - the tool rail: New/Open Project, Model Library, Render Gallery,
    Components, Gesture Controls, Export;
  - the 3D viewer, with view cube, presets, perspective/ortho, material, solid
    and wireframe shading, exploded view, section cut, part selection,
    material preview and full screen;
  - the inspector;
  - the command console.
- **`deactivate agentic view`** (or Esc, or ✕) goes back to chat. The
  conversation, project and version are kept.

Natural phrasings work too: *"open the 3D workspace"*, *"back to chat"*.
Talking about the phrase doesn't switch modes (*"what does activate agentic
view do?"*). Mode switches and instant view commands never go to the AI. View
commands include *"top view"*, *"wireframe"*, *"explode it"*, *"section view"*
and *"reset view"*.

### Hand control

Turn it on under **Gesture Controls**. The camera is only requested then, and
it's released when you turn it off or leave the agentic view. Frames are
processed in the browser and never uploaded.

| Gesture | Effect |
|---|---|
| Open palm, move | Rotate |
| Pinch, move up/down | Zoom |
| Two hands pinching, apart/together | Scale |
| Fist, move | Pan |
| Both palms, hold | Pause/resume |
| Thumbs-up, hold | Reset |

How it stays steady:
- confidence, activation and release thresholds;
- pinch hysteresis;
- One-Euro smoothing;
- no jump when a hand is picked up again;
- neutral when no hand is visible;
- calibration.

The FPS and latency readouts are measured. Latency runs from the camera's
capture time to the hand result, or is labelled "processing" when the browser
doesn't give a capture time. Priority: a spoken or typed view command wins
briefly, then hands. The mouse works whenever no hand gesture is active.

### Setup

Install **Blender** on the PC that runs JARVIS:
[blender.org/download](https://www.blender.org/download/), or on Windows run
`winget install BlenderFoundation.Blender`. Friday finds it on PATH or in the
usual install folders. Set `FRIDAY_BLENDER=<path to blender.exe>` if it's
somewhere else. Without Blender, Friday says so plainly and models nothing. On
Vercel there's no Blender: model on your PC (`npm run local`).

Optional settings:

| Setting | Default | What it does |
|---|---|---|
| `FRIDAY_PROJECTS_DIR` | `./FridayProjects` | Where projects are saved |
| `FRIDAY_RENDER_SCALE` | 1 | 1 = 1600×1200; lower it for faster renders |
| `FRIDAY_RENDER_SAMPLES` | 64 | Render samples |
| `FRIDAY_RENDER_ENGINE` | Cycles | Set to `eevee` to use EEVEE |
| `FRIDAY_GPU` | GPU auto-detected | `0` = CPU only |
| `FRIDAY_VOICE_ID` | | Friday's voice |

## ASTON's website studio — real websites, written live, tested in a browser

Say *"JARVIS, build a premium gym website with membership plans and a working
enquiry form"*, or type it into ASTON's chat or **Systems → ASTON demos →
Website studio** (`/dashboard/aston/studio`). JARVIS opens the studio
straight away. The code appears on the left **as it's written**, with the live
website on the right. Use the Desktop, Tablet and Mobile buttons to see the
site at its real width.

The stages, as the studio shows them:

1. **Understanding / planning.** ASTON reads the brief and plans:
   - the sitemap and each page's sections;
   - a full design system (colours, fonts, type scale, spacing, grid,
     breakpoints, motion, image treatment, form states);
   - forms, features, artwork and acceptance criteria.

   Facts (phone, prices, names) come only from your brief. Anything missing
   becomes a visible placeholder.
2. **Designing.** It writes `css/styles.css`, `js/main.js` and the SVG
   artwork. The artwork is placeholder art until you supply real images.
3. **Coding.** It writes each page as real HTML, two at a time.
4. **Running.** The site is served at its preview address, `/s/<link>/`, in a
   sandbox. Its scripts can't reach JARVIS or your session.
5. **Testing.** Microsoft Edge or Chrome, already on your PC, opens the site
   at desktop, tablet and mobile sizes and checks:
   - every page loads, with no JavaScript errors or failed requests;
   - images and fonts load;
   - no sideways scrolling at any size;
   - links and in-page anchors lead somewhere, the navigation works, and every
     button does something;
   - the mobile menu opens and closes with Escape;
   - keyboard focus is visible;
   - content stays visible with reduced motion;
   - forms: an empty submit is blocked, a valid one is saved to the database,
     and a booked slot can't be booked twice;
   - it takes screenshots.
6. **Refining.** Failures go back to the brain with the exact evidence, and
   the site is tested again (two rounds at most).
7. **Ready for review.** The summary shows what passed, and anything still
   failing is listed, never hidden.

**Design directions.** There are 13: editorial luxury, premium personal brand,
modern SaaS, corporate, e-commerce, restaurant & hospitality, clinic &
healthcare, fitness, real estate, creative agency, education, dark cinematic
and minimalist product showcase. The brief decides which one; editorial
luxury is not the default.

**Forms work.** Every `<form data-aston-form>` sends to JARVIS's handler
(`/api/aston/forms/<link>`), which checks every field again on the server and
saves the submission. Submissions show under **Forms** in the studio, and
bookings can't double-book a slot. The browser tests' own submissions are
marked as tests and deleted afterwards. Payments, logins and similar are
listed as integrations still to configure, by setting name only; they are
never faked.

**Changes keep history.** *"Make the typography more editorial"*, *"create a
separate story page"* or *"fix all mobile layout issues"* (by voice, in the
studio's change box, or to JARVIS) makes a new version folder copied from the
last one. Earlier versions are never overwritten.

```
AstonProjects/<project>/project_metadata.json   (state, preview, tests, tasks, deployment, env var NAMES only)
AstonProjects/<project>/versions/v001/site/…    (the website)
AstonProjects/<project>/versions/v001/tests/…   (report.json + screenshots)
```

**Deploying.**
- **Prepare deploy** runs the production checks (tests, secrets left in the
  files, form endpoint, integrations) and makes a zip.
- **Deploy** publishes to Vercel only when you confirm, and only when
  `VERCEL_TOKEN` (optionally `VERCEL_TEAM_ID`) is set. The URL shown is the
  one Vercel returned.
- A deployed site's forms send to JARVIS at `APP_URL` (or `ASTON_FORMS_URL`).
  This must be a public https address, such as your JARVIS on Vercel.

Settings: `ASTON_PROJECTS_DIR` (where projects are saved), `ASTON_BROWSER`
(a Chromium-based browser's path, if Edge or Chrome isn't found).

## JARVIS OMEGA — the intelligence workspaces

Four connected screens share one look (the OMEGA interface) and one navigation bar: **JARVIS Home**, **Business Intelligence**, **Agent Command Nexus** and **Activity Center** (its badge is the real number of things waiting for you).

- **JARVIS Home** keeps the conversational console. On top of it: a state strip (IDLE → LISTENING → THINKING → ROUTING → EXECUTING → RESPONDING) lit from JARVIS's real voice/agent state (ROUTING while it hands work to an agent), and an agent constellation with each agent's real status.
- **Agent Command Nexus** (`/dashboard/nexus`): JARVIS's neural core with DARWIN, RUBIN, EVIE (EV), ASTON, FRIDAY, MIKE and RUBEN around it. States come only from real records — delegated tasks (a queued task is "ready · queued", never "working"), each agent's own runs (studio builds, FRIDAY builds, EV's daily content, DARWIN's daily search), brain configuration (offline when none) and integrations. Pathways light only on real task signals (dispatch, return, failure, approval, dependency hand-offs) streamed from the task records. Click an agent for its workspace: current task and steps, queue, recent work, errors, integrations and its real capabilities (read from its tools; anything that sends, publishes or deploys needs your approval). The orchestration timeline shows every task with queue/run time, approval checkpoints and dependencies, with filters and retry/cancel. The command bar talks to the real JARVIS, which delegates through the same task engine. RUBEN runs as a separate desktop app and doesn't report its status, so it shows "not reported".
- **Approval & Activity Center** (`/dashboard/activity`): tasks paused for approval, DARWIN's outreach drafts, EV's content waiting to be published, proposals from EVIE, failed tasks and finished tasks to review — each with what it proposes, the effect and the permission. Approve / revise / reject / retry; nothing happens just by opening the page, and every decision (including failed ones) is recorded in the decision log.
- **Business Intelligence** (`/dashboard/intel`): a holographic globe (Natural Earth land outlines) with markers only where a story names a place (city- or country-level, never inferred); a live stream ranked by a transparent impact score (relevance and urgency include AI judgement, evidence and recency are measured; weights adjustable under Topics & alerts), each story with source, original link, publication and retrieval time, verification (official / corroborated / single source) and "also reported by" for duplicates; saved stories and a source filter; the video wall (YouTube, when `YOUTUBE_API_KEY` is set); the opportunity radar (each opportunity cites its sources, with target customers, suggested service, next action, confidence and follow-up state); "Send to JARVIS for approval" turns a story or opportunity into a proposal. Briefings skip stories the previous briefing already covered and show what changed and when sources last synced.

## MIKE's Trading Intelligence — weekly review of your trading playbook

**Dashboard → MIKE's chat → Trading Intelligence** (`/dashboard/trading`), or ask "generate my weekly trading analysis", "how is my breakout strategy doing", "did I break any risk rules".

- **Reads your playbook's own records** (the [trading-playbook](https://github.com/harshavardhangowda525-spec/trading-playbook-) app): its 84-day ETF plan, strategies A–D, saved backtests, paper sessions, trading journal, risk settings. Read-only — JARVIS never writes to it or keeps a hand-made copy. Connect it with the `PLAYBOOK_*` settings in `.env.example` (the playbook's Supabase). If the playbook runs in LOCAL MODE, load its backup (playbook Settings → Export) on the page instead.
- **Every Sunday 18:00 IST** it reviews the week just ending (Monday–Sunday IST): strategy results with "Insufficient data" under 30 trades, a risk audit where every finding lists its evidence, discipline and learning progress, a comparison with earlier weeks, and next week's plan. Missed Sundays are caught up; running twice never makes a second report. **Generate Weekly Analysis** remakes it now and keeps the old version as a revision.
- **Never invents numbers:** the written review is checked against your records — an AI text that mentions a number that isn't there is discarded for the rule-based write-up. Missing data shows "No data", never 0. Backtests are labelled historical simulation, paper trades historical paper trading. No real orders, no brokerage credentials, Indian-listed ETFs only.
- Exports as CSV and PDF; notifications (WhatsApp/email) only on the channels you switch on.

## Business Environment Command Center

**`/dashboard/intel`** (or "open the command center", "today's business briefing", "any opportunities?", "is OpenAI live?").

- **Real sources only:** publisher feeds (TechCrunch, Engadget, Inc42, YourStory, The Register, MIT Technology Review, MediaNama, The Hacker News, GitHub, Google, OpenAI), Google News searches for your topics (AI tools, smart glasses, web/app development, Indian SMBs, payments, cyber, policy…; edit them under Topics & alerts), Tavily when `SEARCH_API_KEY` is set, and official YouTube channels when `YOUTUBE_API_KEY` is set. Each item keeps its publisher, date and link; results are cached (refresh every 15 minutes at most).
- **Analysis for Infinity Web & Apps** — What happened / Why it matters / Business impact / Opportunity / Risk / Recommended action / Source confidence. It reads only the headline and summary and says so; confidence is computed from how many publishers carry the story.
- **Live intelligence:** a video shows LIVE only when YouTube reported it live at the check time shown; nothing autoplays.
- **Opportunity detector:** each opportunity cites real items, and its score comes from a fixed rule (relevance, confidence, recency, evidence, ease) — not from the AI.
- **Briefings:** daily at 08:00 IST and a weekly review on Sunday 19:00 IST, with [n] citations (an AI summary citing anything that isn't in the sources is discarded). Internal CRM/lead numbers are in the drawer, not on the main screen.
- Commands work by typing or the mic: "show AI", "live now", "search smart glasses", "opportunities", "brief me", "weekly review", "refresh".

## Daily marketing plan & ASTON's teleprompter

Every morning a cloud schedule (Vercel Cron, hourly 04:30–10:30 India time —
your PC can be off; `npm run local` also checks) makes **one** plan for the
day and saves it **before** any notification goes out:

- niche of the day (not repeated within a week; favours niches your CRM has
  leads for) and why, problems, what to pitch;
- phone-call, Instagram DM and WhatsApp scripts, follow-ups;
- a content idea and a Reel brief (hook, scenes, on-screen text, caption, CTA);
- the day's checklist and a short sales lesson.

No invented statistics, no "you have no website" claims, no CRM data in it.
If writing fails it retries at the next check (3 attempts) and the error is
shown — *Try again* makes it now.

Open it: **Systems → Teleprompter**, *"open the teleprompter"*, or the share
link `/tp/<token>` on your phone (works without signing in; *New link* /
*Switch link off* revoke it). The teleprompter has big text, A−/A+, speed,
play/pause auto-scroll, section jumps, mirror mode, and keeps the screen on.
Keys: space, ↑/↓ speed, +/− size, ←/→ section. **History** shows earlier days.

**Settings** (in the teleprompter): on/off, *ready by* time (India time), and
"plan ready" notifications — off until you switch them on:

| Channel | Needs | Reported as |
|---|---|---|
| WhatsApp | `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_NOTIFY_TO`, approved template `WHATSAPP_PLAN_TEMPLATE` ({{1}} niche, {{2}} link) | "accepted by WhatsApp — delivery not confirmed" |
| Email | Google connected (Gmail) | "accepted by Gmail" |

Each plan is announced once. *Send a test now* sends today's message to you so
you can confirm the setup.

## JARVIS delegates work to the agents (Agent tasks)

Tell JARVIS what you want done, by voice or text, and it hands the work to the
agent that can do it as a **tracked task**:

- "Find 50 gyms in Bangalore without a website" goes to DARWIN.
- "Prepare outreach for today's qualified leads" goes to RUBIN.
- "Plan this week's Instagram posts" goes to EV.
- "How is NIFTY looking this week?" goes to MIKE.

**How it works**
- **JARVIS writes a brief for the agent, not your sentence.** The brief covers:
  - the objective and expected outcome;
  - what's already known;
  - requirements and constraints;
  - the output, and checkable "done when" points;
  - anything that needs your approval.

  Defaults it assumed are marked as assumptions. Work for several agents
  becomes one task each, chained in order: a later task waits for the earlier
  ones and receives their results.
- **Every task has an id and a record:** the agent, the status, when it was
  created, started and finished, every real step, the result and any error.
  Statuses: Assigned, Running, Waiting for approval, Completed, Failed,
  Cancelled.
- **"Completed" means proven:** the agent has to confirm every "done when"
  point, with no failed step. A reply alone isn't enough, and anything else is
  Failed, with the reason.
- **It runs on the server,** using the agent's own brain and tools, so a refresh
  or a closed tab doesn't lose it.
  - If JARVIS restarts mid-task, the task is picked up and run again. It gives
    up after 3 interruptions.
  - `npm run local` also checks for waiting tasks every minute.
- **Cancel, retry, approve:** cancel stops a running task at its next step and
  keeps what it had. Retry runs a failed or cancelled task again with the same
  brief. A task waiting for approval carries on once you approve it. Sending
  messages, publishing and contacting anyone always waits for you.
- **JARVIS announces each finished task once,** on screen and by voice, with a
  link to its details. Active tasks show in a small card on JARVIS's screen.
- **See everything at Agent tasks** (`/dashboard/jobs`, in the left menu or the
  Systems menu): the brief, the progress with times, the result, and **Open in
  the agent's chat** (each run is also saved as a chat in that agent's history).
- **Ask JARVIS:** "how's the gym search going?", "what are the agents doing?",
  "cancel that task", "retry it".

## DARWIN CRM — the one CRM

There is one CRM, and DARWIN owns it. Open it in any of these ways:
- JARVIS's left menu → **CRM**, or the **Systems** menu → **DARWIN CRM**;
- `/dashboard/crm`;
- say "open CRM", "open DARWIN CRM" or "show my leads";
- **Open CRM** in DARWIN's or RUBIN's chat.

RUBEN's "Open CRM" shows the same screen and the same records. There is no
second copy anywhere: every lead DARWIN discovers goes straight into it, and
so does every lead you import or add.

**The screen**
- A light, compact layout in navy and blue that works on a phone (cards) and on
  a desktop (table).
- **Search** by name, phone, email, Instagram, website, city or `#number`.
- **Filters:** status, niche, location, website (has one / verified none /
  unknown), next follow-up (due, overdue, today, next 7 days, none) and source.
- **Each row:** business, phone, website, Instagram, source, status and the
  next action.
- **The lead panel:**
  - contact details, with phone, WhatsApp, email and links;
  - status change (Converted and Rejected ask first) and editing;
  - logging a call, scheduling a follow-up, marking follow-ups done, and notes;
  - **verification evidence:** where DARWIN found the business, the website
    check and its reasons, and where the phone came from;
  - the full history.
- Anything that isn't known says **Unknown**. A missing website is "unknown"
  unless DARWIN verified there is none.

**Statuses:** Not contacted · Contacted · Interested — Follow Up · Demo
Scheduled · Proposal Sent · Ready to Purchase · Converted · Rejected. A status
is set by you or by a recorded event, such as a logged call, a scheduled demo
or a sent quotation. It is never guessed.

**Generate leads:** pick a niche, location and how many. DARWIN searches the
real listings, skips businesses you already have, saves new ones straight into
the CRM, and shows what happened: discovered, added, duplicates skipped,
filtered out, provider errors and runtime. If the provider fails, you see why.

**Import your existing CRM (for example your Lovable app):**
1. Lovable keeps its data in Supabase. Open your project's Supabase dashboard →
   **Table Editor** → your leads table → **Export → CSV**. (Google Sheets: File →
   Download → CSV; Excel: Save As → CSV.)
2. In the CRM, click **Import** and choose the file.
3. Check the preview:
   - which column is which (fix any that are wrong);
   - your statuses and what each becomes (unclear ones like "Purple" must be
     chosen);
   - leads that are already in the CRM (skipped, never overwritten);
   - rows without a business name.
4. Click **Import 5 as a test**, check those leads, then import the rest.
   Importing the same file again adds nothing.

Leads you've already worked keep their status (rows with no status default to
**Contacted**), their notes and their next follow-up date. Nothing is sent to
anyone. A backup is taken before every import.

**Backups & clearing (⋯ menu)**
- **Back up now**, **Download** (a JSON file) and **Restore**. Restoring brings
  back records that are missing and never changes existing ones. A safety
  backup is taken first, and the 20 newest backups are kept.
- **Clear DARWIN's discovered leads** shows exactly what would be removed, and
  only clears after you confirm those counts.
  - A backup is taken first.
  - DARWIN still remembers those businesses, so they don't come back as new.
  - Their verification evidence stays on the CRM leads.
  - Optionally, you can also remove CRM leads DARWIN added that you never
    touched. Leads with any history are always kept.

**API** (signed in; RUBEN's own server answers the same):
- `GET /api/crm` lists leads, with the filters and counts;
- `POST /api/crm` adds a lead;
- `GET` / `PATCH /api/crm/:id` reads or changes one lead;
- `POST /api/crm/generate` runs a discovery;
- `POST /api/crm/import` with `action: "preview" | "import"`;
- `/api/crm/backups` and `/api/crm/clear` handle backups and clearing.

## Chat with the agents (DARWIN, RUBIN, EV, MIKE)

JARVIS stays voice-first in its own console. Every other agent is a chat, like
ChatGPT or Gemini — there are no separate agent consoles any more. To open one:
- **say or type it to JARVIS:** "open DARWIN", "activate Mike", "Rubin", "open
  EV". "Rubin, show today's follow-ups" opens RUBIN's chat and asks it straight
  away. The hand gestures (→ DARWIN, ↓ RUBIN, ↑ EV) open the chats too;
- from JARVIS's own screen, click the **Systems** button (the grid icon, top
  right) and pick the agent under **Agent chats**;
- on any other page, pick it in the left menu;
- or go to `/dashboard/chat/darwin`, `…/robin`, `…/ev` or `…/mike`.

- **Replies stream in** as they're written, with Markdown: lists, tables, code
  with **Copy**, and links. **Stop** halts a reply and keeps what was said;
  **Retry** asks again; **Copy** copies the answer.
- **History:** each agent keeps its own saved chats (left menu, **+ New chat**,
  ✕ to delete). Existing chats stay JARVIS's.
- **Same brain as before:** each agent uses its own instructions, tools and
  permissions on the server (`/api/agent`). Sending emails or messages still
  asks for your OK as it always did.
- **Hand a result to another agent:** **Send to…** under an answer opens the
  other agent's chat with it filled in. You read it and press Send, so nothing
  moves between agents without you.
- **Dictate:** the 🎤 button types what you say into the box.
- **Voice mode:** the waveform button opens a full-screen conversation with a
  glowing orb. The orb drifts when idle, breathes while listening, sparks while
  thinking and ripples while speaking. It talks to the same chat and history.
  Tap the orb to talk or to interrupt; **Mute** pauses listening; **End** or
  Esc goes back.
- **Voice needs a speech key:** `ELEVENLABS_API_KEY` or `GROQ_API_KEY`. Without
  one, typing still works and voice mode says what's missing.
- **EV's Today's content:** the day's post + Reel waiting for your approval opens
  from **Today's content** at the top of EV's chat (or "show today's content" to
  JARVIS). Approve, reject or change it there, or by voice in JARVIS ("approve
  today's content"). Nothing is published without your approval.
- **The old console addresses** (`/dashboard/darwin`, `/dashboard/rubin`,
  `/dashboard/robin`, `/dashboard/mike`) and reminder-email links now open the
  agent's chat. DARWIN's map, RUBIN's pipeline screen and MIKE's live chart
  screen were removed; MIKE gives prices and analysis in the chat, and RUBEN's
  desktop island has the CRM.

## Starting on Windows by double-click

In the `jarvis-ai-agent-` folder, double-click **`start-jarvis.cmd`** to start
JARVIS, or **`start-rubin.cmd`** to start RUBEN. Each one:

- finds Node.js, or installs it with winget if it's missing;
- puts Node.js back on your PATH if Windows lost it (this fixes
  "'npm' is not recognized");
- installs the packages the first time;
- then starts.

## RUBEN desktop island — the CRM on top of your screen

RUBEN (RUBIN) can also run as a small app on your laptop: a thin blue outline,
shaped like a pill, that floats above your other windows. There is no
dashboard, sidebar or full window. It's a real desktop window (Electron) that
stays on top of other apps, not a browser tab. It runs on its own, reading
your CRM straight from its database.

**Start it.** RUBEN runs on its own; JARVIS doesn't need to be running.

```
npm run rubin
```

- The first run installs Electron (about 100 MB, once).
- Each run builds RUBEN's own screen and backend from this code. That takes a
  few seconds, and only after an update.
- RUBEN connects straight to your CRM database, using the same `D1_URL` / `D1_KEY`
  from `.env.local` that JARVIS uses. Your keys (`GROQ_API_KEY`,
  `ELEVENLABS_API_KEY`) come from `.env.local` too. They're given to RUBEN
  only while it runs and are never saved anywhere else.
- If several accounts share that database, set `RUBIN_USER_EMAIL=you@…` in
  `.env.local` to pick yours.
- To run RUBEN through JARVIS the old way, use `npm run rubin -- --with-jarvis`.

**Close it completely.** Use any of these:

- `npm run rubin -- --quit`
- the tray icon (a blue circle near the clock; click **^** if it's hidden) → **Quit RUBEN**
- ⚙ in the CRM → **Quit RUBEN**

Closing the CRM pop-up only shrinks RUBEN back to the outline.

**What it looks like**

| State | What you see |
|---|---|
| Idle | Only the outline |
| Listening | It widens, and bars follow your voice |
| Processing | A light travels around the outline |
| Speaking | A waveform that follows RUBEN's voice |
| Working | A small "Working" bar, for slower commands |
| Notification | A short message such as "FOLLOW-UP · Iron Temple Gym (today, 4:00 pm)", shown for about 6 seconds. Click it to see the follow-ups |
| JARVIS offline / locked / signed out | A grey outline that says so. Offline, it keeps retrying on its own |

**The CRM opens only when you ask.** Click the outline, say "Open CRM" (or
"Hey Rubin, open CRM"), or press Ctrl+Shift+Space.

Other commands work without opening it. "Hey Rubin, open Notepad" or "Hey
Rubin, which clients need follow-up today?" are answered out loud and in the
outline.

**Use it**

- **Open the pop-up:**
  - click the outline;
  - press **Ctrl+Shift+Space**;
  - click the tray icon;
  - or say **"Open CRM"** (needs the wake phrase, below).
- **Close it:** say "Close CRM", press **Esc**, or click ✕. It goes back to the outline.
- **Talk:** press **Ctrl+Shift+R**, right-click the outline, or press the mic
  button in the pop-up. Speak; RUBEN stops listening when you pause. Your words
  appear once they're recognised, and then the answer.
- **Type:** there is a text box at the bottom of the pop-up.
- **Move it:** drag the outline. It stays inside the screen and out from under
  the taskbar, works across several monitors and display scaling, and
  remembers where you left it. If that monitor is unplugged, it comes back to
  the main screen.

**The CRM.** Opening the island grows a glass surface out of the outline that
shows **DARWIN's CRM**, the same screen and records as JARVIS's CRM page (see
"DARWIN CRM — the one CRM"). RUBEN keeps no CRM of its own. "Show my interested
leads" filters it, "open Iron Temple Gym" opens that lead, and "which clients
need follow-up today?" shows the follow-ups that are due.

Everything is read from the database. A change shows the server's real
answer, either "Saved — …" or the reason it wasn't saved. Closing (✕, Esc,
"Close CRM" or Ctrl+Shift+Space) shrinks the glass back into the outline.
RUBEN keeps running, and the dashboard reopens where you left it. On a small
laptop screen the dashboard shrinks to fit.

Voice and typed commands drive the same dashboard. A list command fills the
list, "open …" opens the lead, and follow-up questions switch to Follow-ups:

| You say | You get |
|---|---|
| "Show my interested prospects" | Interested (follow up) leads |
| "Find leads ready to purchase" | Leads at the new **Ready to purchase** stage |
| "Which clients need follow-up today?" / "Find clients who need follow-up" | Today's and overdue follow-ups |
| "Open the details for this business" | The contact card of the lead you're on (click any row for the same) |
| "Mark this lead as interested" / "…as ready to purchase" | The change and a confirmation |
| "Mark this lead as rejected" | First asks *Mark … as Rejected?* Nothing changes until you say "yes" or press **Yes** |
| "Prepare a pitch for this gym" | A pitch written by RUBIN's AI from the lead's real details, with Copy |
| "Summarize today's client interactions" | What was actually logged today |
| "Schedule a follow-up for tomorrow" | A follow-up for the lead you're on, at the time you said |
| "Close CRM" | Back to the outline |

Every other RUBIN command works as well, for example "follow up with 7 on
Friday", "add a note…", "show lead 12" and "briefing".

**What RUBEN won't do**

- It never sends a message to anyone. Email and WhatsApp only open your own
  mail app or WhatsApp, and you press Send.
- It never shows made-up leads or a success it didn't get from JARVIS.
- If something fails, you see the real error and nothing is changed.
- "Won", "Rejected" and "Do not contact" always ask for your "yes" first.

**"Hey Rubin" (on by default).** RUBEN listens for "Hey Rubin" or "Open CRM"
even while the island is collapsed or hidden from the tray. Say "Hey Rubin" on
its own and it opens and listens. Say "Hey Rubin, open Spotify" or "Hey
Rubin, which clients need follow-up today?" and it does that straight away.

- Only short phrases, under about 4½ seconds, are sent to speech-to-text to
  check for the wake words. Longer talk around you is never sent.
- Each short phrase still uses a little voice credit.
- Turn it off with ⚙ in the pop-up or from the tray menu.

**Without JARVIS running on this PC.** `npm run rubin` reads `APP_URL` from
`.env.local`, which is your online JARVIS with the same database. Whenever the
JARVIS on this PC isn't answering, RUBEN uses the online one instead. The tray
shows which one it's using.

- The first time on the online JARVIS, you sign in there once.
- The online JARVIS must be deployed with this version (it needs `/island`).
- Without `APP_URL`, set it with `npm run rubin -- --cloud-url https://your-jarvis.vercel.app`.

**Apps on this PC.** RUBEN can open and control your apps (Windows):

| You say | RUBEN does |
|---|---|
| "Open Spotify" / "Launch Calculator" | Opens the installed app |
| "Switch to Chrome" / "Go to WhatsApp" | Brings that window to the front |
| "Minimise Word" / "Maximise Excel" / "Restore Notepad" | Exactly that |
| "Show desktop" | Minimises everything |
| "What apps are open?" | Lists them |
| "Close Notepad" | **Asks first**, then asks the app to close. The app still asks you to save |
| "Type hello world in Notepad" | **Asks first**, showing the exact text, then types it there |
| "Press Ctrl+S in Word" / "Press Enter in WhatsApp" | **Asks first**, then presses it. Pressing Enter can send a message, and the question says so |

If an app doesn't open:

- **After an update, start RUBEN again with `npm run rubin`.** The copy
  already running in the tray notices the new code and restarts itself.
- **The first app command asks "Let RUBEN open and control apps?"** It
  appears in front of the island. If you clicked **Not now**, turn it on in
  the tray menu with **Let RUBEN open and control apps**.
- **Say the app's name as it appears in the Start menu.** If no app and no
  lead has that name, RUBEN says so and suggests the closest app names.
- **Check RUBEN's log.** `%APPDATA%\RUBEN\rubin.log` lists each app command
  and what happened.

How it stays safe:

- The first time you use an app command, RUBEN asks once whether it may control
  apps. Change your answer any time in the tray menu with **Let RUBEN open and
  control apps**.
- **Asking first** means a Windows dialog from RUBEN itself, with Cancel as the
  default. Only your click on **Yes, do it** carries the action out. A spoken
  "yes" doesn't, and neither can the web page.
- RUBEN types only if that app really came to the front. It never types into
  whatever else has focus.
- RUBEN opens only installed apps, using ULTRON's app list, and controls only
  windows that are open right now.
- There is no mouse control, and nothing runs on its own.
- CRM phrases still go to the CRM: "Open ABC Cafe" opens the lead if no app has
  that name, and "Close CRM" closes the CRM.

**Settings**

- In ⚙ in the pop-up:
  - which microphone to use;
  - wake phrase;
  - spoken replies;
  - start RUBEN when you sign in to Windows.
- The JARVIS address, shortcuts and position are kept in RUBEN's
  `settings.json`, in `%APPDATA%\RUBEN` on Windows. The island page
  can't change the address or the shortcuts.
- If another app already uses a shortcut, RUBEN prints a warning. Change the
  shortcut in that file.

**Notes**

- **Microphone access:** RUBEN asks for the microphone only for JARVIS's own
  pages, and for audio only.
- **Speech:**
  - speech-to-text uses ElevenLabs. Without `ELEVENLABS_API_KEY` it uses Groq's
    Whisper with the `GROQ_API_KEY` JARVIS already has;
  - RUBEN's voice uses ElevenLabs. Without it, replies use the computer's own
    voice;
  - typing always works.
- **Low resource use:** when idle the island runs no animation loop. It checks
  JARVIS for due follow-ups once a minute.
- **Reduced motion:** the island honours your system's "reduce motion"
  setting.
- **Keyboard:** everything works from the keyboard: Tab, Enter and Esc.
- **RUBIN in JARVIS** ("Activate Rubin") opens RUBIN's chat; the DARWIN →
  RUBIN lead hand-over is unchanged.
- **Opening `/island` in a browser:** it works as a preview and says so. Only
  the desktop app floats above other apps.
