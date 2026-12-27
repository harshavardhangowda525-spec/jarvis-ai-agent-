import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { ok, handleError } from "@/lib/api";
import { askBackup, keysRotated, nudge, overview } from "@/lib/addons/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** The dashboard add-ons (1–11): what the panels show. */
export async function GET() {
  try { const user = await requireUser(); return ok(await overview(user.id)); } catch (e) { return handleError(e); }
}

const Body = z.object({ action: z.enum(["nudge", "keys_rotated", "backup_now"]), id: z.string().max(100).optional() });
/** Your buttons: Nudge a quiet lead · "I rotated my keys" · back up now. */
export async function POST(req: Request) {
  try {
    const user = await requireUser();
    const b = Body.parse(await req.json());
    if (b.action === "nudge") return ok(b.id ? await nudge(user.id, b.id) : { ok: false, note: "Which lead?" });
    if (b.action === "keys_rotated") { await keysRotated(user.id); return ok({ ok: true, note: "Noted. I'll remind you again in 90 days." }); }
    await askBackup(user.id);
    return ok({ ok: true, note: "The laptop will save a backup within 5 minutes." });
  } catch (e) { return handleError(e); }
}
