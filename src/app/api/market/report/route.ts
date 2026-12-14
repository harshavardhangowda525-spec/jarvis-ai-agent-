import { getCurrentUser } from "@/lib/auth/session";
import { env } from "@/lib/env";
import { fail, ok } from "@/lib/api";
import { marketSymbol } from "@/lib/market/analysis";
import { marketKeyOk, marketReport } from "@/lib/market/report";

export const dynamic = "force-dynamic";

/** Fresh numbers for the open market page (it refreshes itself every minute). Market data only. */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const s = marketSymbol(u.searchParams.get("symbol"));
  if (!marketKeyOk(s.symbol, u.searchParams.get("k"), env.authSecret)) {
    const user = await getCurrentUser().catch(() => null);
    if (!user) return fail("Authentication required.", 401);
  }
  try {
    return ok(await marketReport(s.symbol));
  } catch (e) {
    return fail(String((e as Error).message).slice(0, 200), 502);
  }
}
