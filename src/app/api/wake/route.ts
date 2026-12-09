import { requireUser } from "@/lib/auth/session";
import { ok, handleError } from "@/lib/api";
import { recordActivity } from "@/lib/activity/record";
import { normalizeMac } from "@/lib/wake/wake";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * "Jarvis, wake up — daddy's home": hands the laptop's MAC (LAPTOP_MAC) to the
 * device asking, which sends the Wake-on-LAN packet on your home Wi-Fi (the
 * JARVIS phone app does this itself). A server can't reach a sleeping laptop.
 */
export async function POST() {
  try {
    const u = await requireUser();
    const mac = normalizeMac(process.env.LAPTOP_MAC ?? "");
    void recordActivity(u.id, { category: "command", agent: "JARVIS", source: "wake", action: "Wake the laptop (\"daddy's home\")", status: mac ? "success" : "failed", result: mac ? "Magic packet handed to your phone" : "LAPTOP_MAC isn't set" });
    return ok({ mac, broadcast: (process.env.LAPTOP_BROADCAST ?? "255.255.255.255").trim(), configured: !!mac });
  } catch (e) { return handleError(e); }
}
