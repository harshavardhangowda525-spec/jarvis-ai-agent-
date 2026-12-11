import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { RecallScreen } from "@/components/recall/recall-screen";

export const dynamic = "force-dynamic";
export const metadata = { title: "JARVIS · Yesterday" };

/** "Pull up what we did yesterday" — full screen, opened by the orb or the dashboard. */
export default async function RecallPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/recall");
  return <RecallScreen />;
}
