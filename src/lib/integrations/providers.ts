import "server-only";
import { env } from "@/lib/env";

/**
 * Extensible OAuth provider registry. An integration is "available" only when
 * its client credentials are configured; JARVIS never fakes a connection and
 * only marks a provider connected after a successful token exchange.
 *
 * Add a provider here (+ its env vars) to make it connectable — no route
 * changes required.
 */
export interface OAuthProvider {
  id: string;
  label: string;
  authorizeUrl: string;
  tokenUrl: string;
  scopes: string[];
  clientId: string;
  clientSecret: string;
  /** Extra params some providers require on the authorize request. */
  extraAuthParams?: Record<string, string>;
}

function read(name: string): string {
  const v = (process.env[name] ?? "").trim();
  return /^\[sensitive\]$/i.test(v) ? "" : v; // placeholder from `vercel env pull` = not set
}

export const OAUTH_PROVIDERS: Record<string, OAuthProvider> = {
  google: {
    id: "google",
    label: "Google (Gmail, Calendar, Drive)",
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    scopes: [
      "https://www.googleapis.com/auth/userinfo.email",
      "https://www.googleapis.com/auth/gmail.readonly",
      "https://www.googleapis.com/auth/gmail.send",
      "https://www.googleapis.com/auth/calendar",
      "https://www.googleapis.com/auth/analytics.readonly",
      // the rest of Google Workspace, for DARWIN and JARVIS: Drive (incl. Docs
      // and Sheets files), Sheets values, and your contacts (read-only)
      "https://www.googleapis.com/auth/drive",
      "https://www.googleapis.com/auth/spreadsheets",
      "https://www.googleapis.com/auth/contacts.readonly",
    ],
    // GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET; the Auth.js and "OAUTH" spellings work too
    clientId: read("GOOGLE_CLIENT_ID") || read("AUTH_GOOGLE_ID") || read("GOOGLE_OAUTH_CLIENT_ID"),
    clientSecret: read("GOOGLE_CLIENT_SECRET") || read("AUTH_GOOGLE_SECRET") || read("GOOGLE_OAUTH_CLIENT_SECRET"),
    extraAuthParams: { access_type: "offline", prompt: "consent", include_granted_scopes: "true" },
  },
  github: {
    id: "github",
    label: "GitHub",
    authorizeUrl: "https://github.com/login/oauth/authorize",
    tokenUrl: "https://github.com/login/oauth/access_token",
    scopes: ["read:user", "repo"],
    clientId: read("GITHUB_CLIENT_ID"),
    clientSecret: read("GITHUB_CLIENT_SECRET"),
  },
  slack: {
    id: "slack",
    label: "Slack",
    authorizeUrl: "https://slack.com/oauth/v2/authorize",
    tokenUrl: "https://slack.com/api/oauth.v2.access",
    scopes: ["chat:write", "channels:read"],
    clientId: read("SLACK_CLIENT_ID"),
    clientSecret: read("SLACK_CLIENT_SECRET"),
  },
  notion: {
    id: "notion",
    label: "Notion",
    authorizeUrl: "https://api.notion.com/v1/oauth/authorize",
    tokenUrl: "https://api.notion.com/v1/oauth/token",
    scopes: [],
    clientId: read("NOTION_CLIENT_ID"),
    clientSecret: read("NOTION_CLIENT_SECRET"),
    extraAuthParams: { owner: "user" },
  },
};

export interface DisplayIntegration {
  id: string;
  label: string;
  /** "oauth" = client id/secret + OAuth flow; "key" = a single API key in env. */
  kind: "oauth" | "key";
}

/** Providers exposed in the UI. OAuth ones connect via a flow; key ones are
 *  connected simply by having their API key set in the environment. */
export const DISPLAY_INTEGRATIONS: DisplayIntegration[] = [
  { id: "spotify", label: "Spotify", kind: "oauth" },
  { id: "swiggy", label: "Swiggy", kind: "oauth" },
  { id: "zepto", label: "Zepto", kind: "oauth" },
  { id: "google", label: "Google Workspace", kind: "oauth" },
  { id: "github", label: "GitHub", kind: "oauth" },
  { id: "slack", label: "Slack", kind: "oauth" },
  { id: "notion", label: "Notion", kind: "oauth" },
  { id: "instagram", label: "Instagram", kind: "oauth" },
  { id: "whatsapp", label: "WhatsApp", kind: "oauth" },
  { id: "pluslide", label: "Pluslide (AI Slides)", kind: "key" },
  { id: "magichour", label: "Magic Hour (AI Image & Video)", kind: "key" },
];

/** True when a KEY-based integration has its credentials set in env. */
export function isKeyIntegrationConfigured(id: string): boolean {
  if (id === "pluslide") return env.pluslideApiKey.length > 0;
  if (id === "magichour") return env.magicHourApiKey.length > 0;
  return false;
}

export function getProvider(id: string): OAuthProvider | undefined {
  return OAUTH_PROVIDERS[id];
}

export function isProviderConfigured(id: string): boolean {
  if (id === "swiggy" || id === "zepto") return true;
  if (id === "spotify") return !!(read("SPOTIFY_CLIENT_ID") && read("SPOTIFY_CLIENT_SECRET") && read("SPOTIFY_REDIRECT_URI") === spotifyRedirect);
  const p = OAUTH_PROVIDERS[id];
  return !!p && p.clientId.length > 0 && p.clientSecret.length > 0;
}

/**
 * Why a provider isn't connectable — env var NAMES only, never values: which are
 * empty, which hold Vercel's "[sensitive]" placeholder (a Sensitive value that
 * `vercel env pull` won't copy to a PC), look-alike names that were probably meant
 * (GOOGLE_CLIENTID, "GOOGLE_CLIENT_ID " …), and which server is answering.
 */
export function missingCredentials(id: string): { missing: string[]; sensitive: string[]; lookalikes: string[]; server: string } {
  const server = process.env.VERCEL ? `Vercel (${process.env.VERCEL_ENV || "unknown"} deployment)` : "this PC";
  const p = OAUTH_PROVIDERS[id];
  if (id === "spotify") return {missing:["SPOTIFY_CLIENT_ID","SPOTIFY_CLIENT_SECRET","SPOTIFY_REDIRECT_URI"].filter(n=>!read(n) || (n==="SPOTIFY_REDIRECT_URI" && read(n)!==spotifyRedirect)),sensitive:[],lookalikes:[],server};
  if (!p) return { missing: [], sensitive: [], lookalikes: [], server };
  const U = id.toUpperCase();
  const names = [`${U}_CLIENT_ID`, `${U}_CLIENT_SECRET`];
  const raw = (n: string) => (process.env[n] ?? "").trim();
  const missing = [...(p.clientId ? [] : [names[0]]), ...(p.clientSecret ? [] : [names[1]])];
  const lookalikes = Object.keys(process.env).filter((k) => {
    if (names.includes(k)) return false;
    const n = k.toUpperCase().replace(/[^A-Z]/g, "");
    return n.includes(U) && (n.includes("CLIENT") || n.includes("SECRET")) && !!raw(k);
  }).slice(0, 4);
  return { missing, sensitive: names.filter((n) => /^\[sensitive\]$/i.test(raw(n))), lookalikes, server };
}

/**
 * The site's address as the user is actually visiting it (e.g.
 * https://jarvis-ai-agent-self.vercel.app). OAuth uses THIS rather than APP_URL,
 * so the redirect always matches the domain in the address bar — a renamed
 * domain or a stale APP_URL can't cause "redirect_uri_mismatch".
 * OAUTH_REDIRECT_BASE pins it explicitly if ever needed.
 */
export function requestOrigin(req: Request): string {
  const pinned = (process.env.OAUTH_REDIRECT_BASE ?? "").trim().replace(/\/+$/, "");
  if (pinned) return pinned;
  const h = req.headers;
  const host = (h.get("x-forwarded-host") ?? h.get("host") ?? "").split(",")[0].trim();
  if (!host) return env.appUrl;
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
  const proto = (h.get("x-forwarded-proto") ?? "").split(",")[0].trim() || (local ? "http" : "https");
  return `${proto}://${host}`;
}

/** The redirect URI for a provider — register exactly this with the provider. */
export const spotifyRedirect = "http://127.0.0.1:3000/api/auth/spotify/callback";
export function callbackUrl(id: string, origin: string = env.appUrl): string {
  if (id==="spotify") return spotifyRedirect;
  if (id==="swiggy") return "http://localhost:3000/api/swiggy";
  if (id==="zepto") return "http://localhost:3000/api/zepto";
  return `${origin}/api/integrations/${id}/callback`;
}
