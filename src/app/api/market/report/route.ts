import { fail, ok } from "@/lib/api";
import { marketSymbol } from "@/lib/market/analysis";
import { marketReport, myPosition } from "@/lib/market/report";
import { marketViewer } from "@/lib/market/viewer";

export const dynamic = "force-dynamic";

/** Fresh numbers for the open market page (it refreshes itself). Market data; your position only for you. */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const s = marketSymbol(u.searchParams.get("symbol"));
  const v = await marketViewer(s.symbol, u.searchParams.get("k"), req.headers.get("host"));
  if (!v.allowed) return fail("Authentication required.", 401);
  try {
    const r = await marketReport(s.symbol, fetch, { kiteUserId: v.userId });
    return ok({ ...r, position: v.userId ? await myPosition(v.userId, s.symbol, r) : null });
  } catch (e) {
    return fail(String((e as Error).message).slice(0, 200), 502);
  }
}
