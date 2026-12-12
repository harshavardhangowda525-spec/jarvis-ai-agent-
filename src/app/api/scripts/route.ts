import { requireUser } from "@/lib/auth/session";
import { ok, fail, handleError } from "@/lib/api";
import { getDb } from "@/lib/db";
import { fromNote } from "@/lib/scripts/rules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** One saved script (?id=) as teleprompter sections, or the list of scripts. */
export async function GET(req: Request) {
  try {
    const user = await requireUser();
    const id = new URL(req.url).searchParams.get("id");
    const db = getDb();
    if (!id) return ok({ scripts: await db.note.findMany({ where: { userId: user.id, tags: { has: "script" } }, orderBy: { updatedAt: "desc" }, take: 30, select: { id: true, title: true, tags: true, updatedAt: true } }) });
    const n = await db.note.findFirst({ where: { id, userId: user.id }, select: { title: true, content: true } });
    if (!n) return fail("Script not found.", 404);
    return ok({ title: n.title, sections: fromNote(n.content) });
  } catch (e) { return handleError(e); }
}
