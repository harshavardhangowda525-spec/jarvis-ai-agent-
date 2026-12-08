import { requireUser } from "@/lib/auth/session";
import { ok, handleError } from "@/lib/api";
import { cloudBrowserAvailable } from "@/lib/cloud/hyperbrowser";
import { laptopOnline } from "@/lib/desktop/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** JARVIS's two computers: is the cloud PC set up, and is the laptop's helper online? */
export async function GET() {
  try {
    const user = await requireUser();
    const laptop = await laptopOnline(user.id).catch(() => false);
    return ok({ cloud: cloudBrowserAvailable(), laptop });
  } catch (e) {
    return handleError(e);
  }
}
