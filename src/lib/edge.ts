import "server-only";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

/**
 * "open Amazon", "pull up NiftyBees chart" → its own Microsoft Edge window on the laptop, at once —
 * not JARVIS's in-app browser. Only when this server IS the laptop (Windows);
 * elsewhere it returns false and the caller opens the link the old way. EDGE_OPEN=off turns it off.
 */
export function edgeHere(env: Record<string, string | undefined> = process.env, platform: string = process.platform): boolean {
  // Vercel never runs Windows, so Windows = the laptop — even when .env.local carries VERCEL=1 from `vercel env pull`
  return platform === "win32" && !/^(0|off|false|no)$/i.test(String(env.EDGE_OPEN ?? "").trim());
}

export function safeWebUrl(url: unknown): string | null {
  const s = String(url ?? "").trim();
  if (!/^https?:\/\/[^\s"'<>]+$/i.test(s)) return null;
  try { const u = new URL(s); return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null; } catch { return null; }
}

/** Edge's command line: --app = a clean standalone window (the market page); else a normal new window. */
export function edgeArgs(url: string, app = false): string[] {
  return app ? [`--app=${url}`, "--start-maximized", "--new-window"] : ["--new-window", "--start-maximized", url];
}

let edgeExe: string | null | undefined;
function findEdge(): string | null {
  if (edgeExe !== undefined) return edgeExe;
  edgeExe = ["ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"]
    .map((k) => process.env[k] && path.join(process.env[k]!, "Microsoft", "Edge", "Application", "msedge.exe"))
    .find((p): p is string => !!p && fs.existsSync(p)) ?? null;
  return edgeExe;
}

export function openInEdge(url: string, o: { app?: boolean } = {}): boolean {
  const u = safeWebUrl(url);
  if (!u || !edgeHere()) return false;
  try {
    const exe = findEdge();
    // spawn with an argument list (no shell), so nothing in the URL is ever run as a command
    if (exe) spawn(exe, edgeArgs(u, o.app), { detached: true, stdio: "ignore" }).unref();
    else spawn("explorer.exe", [`microsoft-edge:${u}`], { detached: true, stdio: "ignore" }).unref(); // Edge's own protocol, no shell
    return true;
  } catch {
    return false;
  }
}
