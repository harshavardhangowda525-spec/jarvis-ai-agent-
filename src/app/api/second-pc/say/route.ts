import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { ok, handleError } from "@/lib/api";
import { sayToSecondPc } from "@/lib/second-pc/hub";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** "… on my second laptop" from the dashboard, without a trip through the AI. reply null = let the brain answer. */
export async function POST(req: Request) {
  try {
    await requireUser();
    const { text } = z.object({ text: z.string().trim().min(1).max(2000) }).parse(await req.json());
    return ok({ reply: await sayToSecondPc(text) });
  } catch (e) { return handleError(e); }
}
