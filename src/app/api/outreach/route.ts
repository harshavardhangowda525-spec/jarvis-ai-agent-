import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { ok, fail, handleError } from "@/lib/api";
import { approveOutreach, draftOutreach, listOutreach, skipOutreach, OutreachError } from "@/lib/outreach/service";
import { instagramStatus, askInstagramOpen } from "@/lib/outreach/instagram";
import { whatsappStatus, askToOpen } from "@/lib/whatsapp/web";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** The outreach page: drafts and what was sent, both accounts' status. */
export async function GET() {
  try {
    const user = await requireUser();
    const [list, wa, ig] = await Promise.all([listOutreach(user.id), whatsappStatus(user.id).catch(() => null), instagramStatus(user.id).catch(() => null)]);
    return ok({ ...list, whatsapp: wa && { online: wa.online, loggedIn: wa.loggedIn }, instagram: ig });
  } catch (e) { return handleError(e); }
}

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("draft"), channel: z.enum(["whatsapp", "instagram"]), count: z.number().int().min(1).max(40).optional(), pitch: z.string().max(400).optional() }),
  z.object({ action: z.literal("approve"), ids: z.array(z.string()).max(200).optional(), all: z.boolean().optional(), channel: z.enum(["whatsapp", "instagram"]).optional(), edits: z.record(z.string().max(1000)).optional() }),
  z.object({ action: z.literal("skip"), ids: z.array(z.string()).min(1).max(200) }),
  z.object({ action: z.literal("connect"), channel: z.enum(["whatsapp", "instagram"]) }),
]);

export async function POST(req: Request) {
  try {
    const user = await requireUser();
    const b = Body.parse(await req.json());
    if (b.action === "draft") return ok(await draftOutreach(user.id, b));
    if (b.action === "approve") return ok(await approveOutreach(user.id, b));
    if (b.action === "skip") return ok(await skipOutreach(user.id, b.ids));
    return ok(b.channel === "whatsapp" ? await askToOpen(user.id) : await askInstagramOpen(user.id));
  } catch (e) { return e instanceof OutreachError ? fail(e.message) : handleError(e); }
}
