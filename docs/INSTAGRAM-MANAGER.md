# Instagram Manager: setup

JARVIS posts your Reels through the **official Instagram API only**. It never opens the Instagram app or website, never asks for your Instagram password, and never likes, follows, comments or DMs on its own.

## How it works

1. You drop a finished video into `C:\Users\<you>\Jarvis\Instagram\Inbox`. The folder is created the first time `start-jarvis.cmd` runs.
2. The laptop waits until the file has stopped copying, then:
   - fingerprints it, so the same video is never posted twice
   - checks the format, and if Instagram can't take it, converts a copy into `Instagram\Ready` (the original is never touched)
   - transcribes the speech
3. JARVIS writes 3 captions and keeps the best one. It holds the post if:
   - the caption mentions a price you haven't given it
   - it mentions a discount or a guarantee
   - it names a client
   - there may be copyrighted music
4. In **autopilot**, the post is scheduled and JARVIS tells you the time. In **review**, it waits for your "approve".
5. Every minute the laptop asks JARVIS to publish whatever is due:
   - **No double posts.** The container is saved before the upload and the media id right after publishing. After a crash, a post that is already live is recorded, never re-published.
   - **Missed slots.** A slot missed while the laptop was off is moved to a new time. JARVIS tells you and doesn't dump the post late.
   - **Errors.** Temporary errors retry after 1, 2, 4, 8 and 16 minutes, then JARVIS tells you.

**The laptop must be on and awake at posting time.** Posting and the spoken updates only happen while `start-jarvis.cmd` is running.

## Voice

| Say | What happens |
|---|---|
| "What's going up on Instagram?" | The queue |
| "Cancel it" | Cancels the next post |
| "Change the caption to …" | Replaces the next post's caption |
| "Approve it" / "Post it at 7" | Schedules a post that was waiting |
| "Retry the failed post" | Tries a failed post again |
| "Review mode" / "Autopilot" | Switches between waiting for approval and posting by itself |
| "Stop all Instagram posting" | **Kill switch.** Nothing publishes until you say "resume" |
| "Dry run on" | Does everything except the real publish |
| "My price is ₹10,000, my WhatsApp is …" | Business facts JARVIS may use in captions |

**Start with dry run on** for the first video.

## Meta setup, click by click (one time, about 20 minutes)

### 1. Make your Instagram a professional account

1. In the Instagram app, open **Profile → ☰ → Settings and privacy → Account type and tools**.
2. Tap **Switch to professional account → Business**.

### 2. Link a Facebook Page

1. Still in the Instagram app, go to **Settings → Accounts Center**.
2. Add your Facebook account.
3. On Facebook, create a Page for Infinity Web and Apps if you don't have one.
4. On the Page, open **Settings → Linked accounts → Instagram → Connect**.

### 3. Create the Meta app

1. Go to https://developers.facebook.com/apps and choose **Create app**.
2. Use case: **Other**. App type: **Business**.
3. In the app, add the **Instagram** product. Choose **API setup with Facebook login**.

   Video upload ("resumable upload") needs **Facebook Login for Business**. The "Instagram login" option may not allow it.
4. Under **App roles → Roles**, make sure you are an admin.

### 4. Get a token with these permissions

- `instagram_basic`
- `instagram_content_publish`
- `instagram_manage_insights`
- `pages_show_list`
- `pages_read_engagement`
- `business_management`

Steps:

1. Open **Tools → Graph API Explorer**.
2. Pick your app, then **User token**, and tick the permissions above.
3. Click **Generate Access Token** and log in with Facebook.
4. Click the **ⓘ** next to the token, then **Open in Access Token Tool → Extend Access Token**. This gives you a long-lived token.
5. Find your Instagram business id: in the Explorer, run `me/accounts?fields=instagram_business_account`.

### 5. Put them on the laptop only (never in Vercel, never in chat)

```bash
npm run set-key -- INSTAGRAM_ACCESS_TOKEN "paste-token"
```

```bash
npm run set-key -- INSTAGRAM_BUSINESS_ID "paste-id"
```

Then restart `start-jarvis.cmd`.

**Token expiry.** A Facebook Login token runs out after about 60 days, and JARVIS warns you 7 days before. A token starting with `IG` (Instagram Login) is refreshed automatically.

### 6. Later phases (not needed now)

| What | Needs |
|---|---|
| Replying to DMs and lead tracking | `instagram_manage_messages` (App Review) |
| Hashtag research | **Instagram Public Content Access** (App Review) |
| Trend research | A YouTube Data API key |

## Settings

| Setting | Default | What it does |
|---|---|---|
| `INSTAGRAM_GRAPH_VERSION` | `v26.0` | Graph API version. Meta removes v21.0 on 2027-01-21. |
| `IG_FOLDER` | `%USERPROFILE%\Jarvis\Instagram` | Where the Inbox and Ready folders live |
| `OPERATOR_INSTAGRAM=off` | | Turns the laptop watcher off |
| `FFMPEG` / `FFPROBE` | | Paths to ffmpeg and ffprobe, if they aren't on PATH |

## Dashboard pages

- **/dashboard/instagram** — growth (7/30/90 days), lead funnel, the one bottleneck + "Start this experiment", reel grid (click for the growth curve and every metric), trend radar with sources, idea studio ("Hear it" plays the briefing), content pipeline, best-time heatmap, experiments and leads. "Ask Jarvis why" answers only from these numbers. Missing data shows "—" / "not available", never 0.
- Drag a finished video onto the page (or paste / "Add video") — it lands in `Jarvis\Instagram\Inbox` on the laptop. Uploads work on the laptop runtime only (`npm run local`), not on Vercel.
- **/dashboard/intelligence** — proactive JARVIS: prepared actions (approve / reject), updates, live activity, schedule with last runs, AI spend, autonomy levels, quiet hours, focus mode, budgets, briefing times, sales target and the PAUSE EVERYTHING button.

## Swipe file

Drop a reel you like into `Jarvis\Instagram\Swipe` (optionally with a same-name `.txt` note). JARVIS transcribes it and saves the pattern (hook, structure, why it works) to the trend radar. It is never reposted.

## Research keys (optional)

- `YOUTUBE_API_KEY` — YouTube Shorts research.
- `IG_HASHTAG_SEARCH=on` — only after Meta approves Hashtag Search in App Review (30 unique hashtags per 7 days).
- Competitor accounts and hashtags: set them on the Instagram page's setup form.
