import { requireUser } from "@/lib/auth/session";
import { ok, fail, handleError } from "@/lib/api";
import { access } from "@/lib/integrations/grants";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * A short-lived Spotify token for the player built into the dashboard (Spotify's Web Playback SDK):
 * the dashboard itself becomes a Spotify device called "JARVIS", so music plays without the Spotify app.
 * Only for you, signed in, in your own browser.
 */
export async function GET() {
  try {
    const user = await requireUser();
    const token = await access(user.id, "spotify").catch(() => null);
    if (!token) return fail("Spotify isn't connected.", 404);
    return ok({ token });
  } catch (e) { return handleError(e); }
}
