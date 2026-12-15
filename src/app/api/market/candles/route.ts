import { fail, ok } from "@/lib/api";
import { marketSymbol } from "@/lib/market/analysis";
import { marketCandles } from "@/lib/market/candles";
import { marketViewer } from "@/lib/market/viewer";

export const dynamic = "force-dynamic";

/** Candles for the market page's live chart (polled every few seconds). */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const s = marketSymbol(u.searchParams.get("symbol"));
  const v = await marketViewer(s.symbol, u.searchParams.get("k"), req.headers.get("host"));
  if (!v.allowed) return fail("Authentication required.", 401);
  try { return ok(await marketCandles(s.symbol, u.searchParams.get("tf"), { kiteUserId: v.userId })); }
  catch (e) { return fail(String((e as Error).message).slice(0, 200), 502); }
}
