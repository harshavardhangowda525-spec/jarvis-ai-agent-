import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { marketSymbol } from "@/lib/market/analysis";
import { marketReport, myPosition } from "@/lib/market/report";
import { marketViewer } from "@/lib/market/viewer";
import { MarketScreen } from "@/components/market/market-screen";

export const dynamic = "force-dynamic";
export const metadata = { title: "JARVIS · Market" };

/**
 * "Pull up NiftyBees chart and give me the whole analysis" — opened by JARVIS in its own Edge window.
 * ?k= is a read-only day key (market data), so a fresh Edge window shows it without signing in.
 */
export default async function MarketPage({ params, searchParams }: { params: { symbol: string }; searchParams: { k?: string } }) {
  const s = marketSymbol(decodeURIComponent(params.symbol));
  const k = searchParams.k ?? null;
  const v = await marketViewer(s.symbol, k, headers().get("host"));
  if (!v.allowed) redirect(`/login?next=/market/${s.symbol}`);
  let report = null, error: string | null = null;
  try {
    const r = await marketReport(s.symbol, fetch, { kiteUserId: v.userId });
    report = { ...r, position: v.userId ? await myPosition(v.userId, s.symbol, r) : null };
  } catch (e) { error = String((e as Error).message).slice(0, 200); }
  return <MarketScreen symbol={s.symbol} name={s.name} k={k} initial={report ? JSON.parse(JSON.stringify(report)) : null} error={error} />;
}
