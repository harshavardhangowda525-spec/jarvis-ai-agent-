import "server-only";
import { getCurrentUser } from "@/lib/auth/session";
import { env } from "@/lib/env";
import { kiteUser } from "@/lib/kite";
import { marketKeyOk } from "./report";

/**
 * Who's looking at the market page: market data needs a signed-in user OR the day key; YOUR Zerodha
 * data (live price via your login, your holdings) only for a signed-in user, or the key on the laptop itself.
 */
export async function marketViewer(symbol: string, key: string | null, host: string | null): Promise<{ allowed: boolean; userId: string | null }> {
  const user = await getCurrentUser().catch(() => null);
  if (user) return { allowed: true, userId: user.id };
  if (!marketKeyOk(symbol, key, env.authSecret)) return { allowed: false, userId: null };
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(String(host ?? ""));
  return { allowed: true, userId: local ? await kiteUser() : null };
}
