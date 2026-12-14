import { getCurrentUser } from "@/lib/auth/session";
import { openInEdge } from "@/lib/edge";

export const dynamic = "force-dynamic";

/** The dashboard asks the laptop's own server to open a link in its own Edge window. { opened: false } → open it the old way. */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ ok: false, opened: false }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { url?: unknown; app?: unknown };
  return Response.json({ ok: true, opened: openInEdge(String(body.url ?? ""), { app: body.app === true }) });
}
