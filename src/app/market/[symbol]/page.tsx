import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { env } from "@/lib/env";
import { marketSymbol } from "@/lib/market/analysis";
import { marketKeyOk, marketReport } from "@/lib/market/report";
import { MarketScreen } from "@/components/market/market-screen";

export const dynamic = "force-dynamic";
export const metadata = { title: "JARVIS · Market" };

/**
 * "Pull up NiftyBees chart and give me the whole analysis" — opened by JARVIS in its own Edge window.
 * ?k= is a read-only day key (market data only), so a fresh Edge window shows it without signing in.
 */
export default async function MarketPage({ params, searchParams }: { params: { symbol: string }; searchParams: { k?: string } }) {
  const s = marketSymbol(decodeURIComponent(params.symbol));
  const k = searchParams.k ?? null;
  if (!marketKeyOk(s.symbol, k, env.authSecret)) {
    const user = await getCurrentUser().catch(() => null);
    if (!user) redirect(`/login?next=/market/${s.symbol}`);
  }
  let report = null, error: string | null = null;
  try { report = await marketReport(s.symbol); } catch (e) { error = String((e as Error).message).slice(0, 200); }
  return <MarketScreen symbol={s.symbol} name={s.name} k={k} initial={report ? JSON.parse(JSON.stringify(report)) : null} error={error} />;
}
