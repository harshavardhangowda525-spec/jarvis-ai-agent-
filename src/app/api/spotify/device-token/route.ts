import { ok, fail, handleError } from "@/lib/api";
import { callerUser } from "@/lib/calls/device-auth";
import { access } from "@/lib/integrations/grants";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * A short-lived Spotify token for the orb's hidden speaker page on your laptop (the JARVIS helper sends its
 * laptop key). The page turns into a Spotify device called "JARVIS", so music plays without the dashboard.
 */
export async function GET(req: Request) {
  try {
    const user = await callerUser(req);
    const token = await access(user.id, "spotify").catch(() => null);
    if (!token) return fail("Spotify isn't connected.", 404);
    return ok({ token });
  } catch (e) { return handleError(e); }
}
