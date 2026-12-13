import { execFileSync } from "node:child_process";

/**
 * Keys you saved with `setx` (Windows → HKCU\Environment) only reach programs started AFTER a new window opens.
 * JARVIS reads them straight from Windows instead, so it never matters which window started it.
 * Only fills keys that are missing; does nothing off Windows. Checked once per key.
 */
const tried = new Set<string>();
export function loadWindowsUserEnv(names: string[], env: NodeJS.ProcessEnv = process.env, platform = process.platform): void {
  if (platform !== "win32") return;
  for (const name of names) {
    if (env[name]?.trim() || tried.has(name)) continue;
    tried.add(name);
    try {
      const out = execFileSync("reg", ["query", "HKCU\\Environment", "/v", name], { encoding: "utf8", windowsHide: true, timeout: 3000 });
      const m = out.match(new RegExp(`${name}\\s+REG_(?:EXPAND_)?SZ\\s+(.+)`));
      if (m) env[name] = m[1].trim();
    } catch { /* not saved */ }
  }
}
export const COMPASS_KEYS = ["INFINITY_CRM_URL", "INFINITY_CRM_TOKEN", "INFINITY_CRM_SERVICE_ID"];
/** The Sarvam agent that calls YOU (alerts, Zepto arrival, renewals) — saved with setx works too. */
export const CALL_ME_KEYS = ["SARVAM_ME_APP_ID", "SARVAM_ME_APP_VERSION"];
