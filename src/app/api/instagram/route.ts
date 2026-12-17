import { z } from "zod";
import { callerUser } from "@/lib/calls/device-auth";
import { ok, fail, handleError } from "@/lib/api";
import { checkSpecs } from "@/lib/instagram/core";
import { approve, cancelNext, changeCaption, intake, queue, retry, setMode, takeIntakeRequests, tick } from "@/lib/instagram/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** The Instagram Manager's queue (yours, or the laptop's). */
export async function GET(req: Request) {
  try { return ok(await queue((await callerUser(req)).id)); }
  catch (e) { return handleError(e); }
}

const Probe = z.object({
  container: z.string().max(60).optional(), videoCodec: z.string().max(40).optional(), audioCodec: z.string().max(40).nullable().optional(),
  width: z.number().optional(), height: z.number().optional(), fps: z.number().optional(), durationSec: z.number().optional(),
  sizeBytes: z.number().int().min(0), audioHz: z.number().nullable().optional(),
});
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("intake"), fingerprint: z.string().regex(/^[a-f0-9]{64}$/), fileName: z.string().min(1).max(200), localPath: z.string().min(1).max(500), originalPath: z.string().max(500).optional(), probe: Probe, transcript: z.string().max(20000).default(""), musicLikely: z.boolean().optional(), when: z.string().max(40).optional() }),
  z.object({ action: z.literal("tick") }),
  z.object({ action: z.literal("requests") }),
  z.object({ action: z.literal("cancel"), id: z.string().max(40).optional() }),
  z.object({ action: z.literal("caption"), id: z.string().max(40).optional(), text: z.string().min(1).max(2200) }),
  z.object({ action: z.literal("approve"), id: z.string().max(40).optional(), when: z.string().max(40).optional() }),
  z.object({ action: z.literal("retry"), id: z.string().max(40).optional() }),
  z.object({ action: z.literal("settings"), mode: z.enum(["autopilot", "review"]).optional(), stopped: z.boolean().optional(), dryRun: z.boolean().optional() }),
]);
const LAPTOP_ONLY = new Set(["intake", "tick", "requests"]);

/** intake / tick / requests come from the laptop's helper; the rest are your decisions (not allowed with the laptop key). */
export async function POST(req: Request) {
  try {
    const user = await callerUser(req);
    const b = Body.parse(await req.json());
    if (req.headers.get("authorization") && !LAPTOP_ONLY.has(b.action)) return fail("Not allowed with the laptop key.", 403);
    const id = user.id;
    switch (b.action) {
      case "intake": {
        const specs = checkSpecs(b.probe); // re-checked here: the laptop's verdict isn't trusted
        const r = await intake(id, { ...b, sizeBytes: b.probe.sizeBytes, specs });
        return ok({ id: r.post.id, status: r.post.status, duplicate: r.duplicate, say: r.say }, { status: r.duplicate ? 200 : 201 });
      }
      case "tick": return ok({ say: await tick(id) });
      case "requests": return ok({ paths: await takeIntakeRequests(id) });
      case "cancel": return ok({ cancelled: (await cancelNext(id, b.id))?.fileName ?? null });
      case "caption": return ok({ updated: (await changeCaption(id, b.text, b.id))?.id ?? null });
      case "approve": { const r = await approve(id, b.id, b.when); return ok(r ? { id: r.post.id, when: r.when } : { id: null }); }
      case "retry": return ok({ id: (await retry(id, b.id))?.id ?? null });
      case "settings": { const s = await setMode(id, b); return ok({ mode: s.mode, stopped: s.stopped, dryRun: s.dryRun }); }
    }
  } catch (e) {
    if (e instanceof Error && /can't (cancel|change)|has no caption/.test(e.message)) return fail(e.message);
    return handleError(e);
  }
}
