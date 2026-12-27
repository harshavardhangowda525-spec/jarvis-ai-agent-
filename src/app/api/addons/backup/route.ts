import { z } from "zod";
import { callerUser } from "@/lib/calls/device-auth";
import { ok, handleError } from "@/lib/api";
import { backupFile, backupSaved } from "@/lib/addons/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** #5 the encrypted backup file, for the laptop to keep on its disk. */
export async function GET(req: Request) {
  try {
    const user = await callerUser(req);
    const file = await backupFile(user.id);
    return new Response(new Uint8Array(file), { headers: { "Content-Type": "application/octet-stream", "Cache-Control": "no-store" } });
  } catch (e) { return handleError(e); }
}

const Body = z.object({ bytes: z.number().int().min(0), machine: z.string().max(60) });
/** #5 the laptop saved it. */
export async function POST(req: Request) {
  try { const user = await callerUser(req); const b = Body.parse(await req.json()); await backupSaved(user.id, b.bytes, b.machine); return ok({ ok: true }); }
  catch (e) { return handleError(e); }
}
