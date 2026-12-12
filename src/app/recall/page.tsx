import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { env } from "@/lib/env";
import { redeemTicket } from "@/lib/recall-ticket";
import { recallYesterday, recallLine } from "@/lib/recall";
import { RecallScreen } from "@/components/recall/recall-screen";

export const dynamic = "force-dynamic";
export const metadata = { title: "JARVIS · Yesterday" };

/**
 * "Pull up what we did yesterday" — full screen. Opened by the corner orb with a one-time pass
 * (?t=…, so a locked / signed-out browser window still shows it), or from the dashboard.
 */
export default async function RecallPage({ searchParams }: { searchParams: { t?: string } }) {
  const fromOrb = searchParams.t ? redeemTicket(searchParams.t, env.authSecret) : null;
  if (fromOrb) {
    const r = await recallYesterday(fromOrb);
    return <RecallScreen initial={JSON.parse(JSON.stringify({ ...r, line: recallLine(r) }))} />;
  }
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/recall");
  return <RecallScreen />;
}
