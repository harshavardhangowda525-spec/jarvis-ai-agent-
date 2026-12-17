import { z } from "zod";
import { callerUser } from "@/lib/calls/device-auth";
import { ok, fail, handleError } from "@/lib/api";
import { checkSpecs } from "@/lib/instagram/core";
import { approve, cancelNext, changeCaption, getSettings, intake, queue, retry, setMode, takeIntakeRequests, tick } from "@/lib/instagram/service";
import { overview } from "@/lib/instagram/insights";
import { breakdown, ideaAction } from "@/lib/instagram/trends";
import { endExperiment, startExperiment } from "@/lib/instagram/review";
import { askWhy } from "@/lib/instagram/ask";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** The Instagram Manager's queue (yours, or the laptop's). */
export async function GET(req: Request) {
  try {
    const user = await callerUser(req);
    const u = new URL(req.url);
    if (u.searchParams.get("view") === "overview") {
      const days = Math.min(Math.max(Number(u.searchParams.get("days")) || 30, 1), 365);
      const [o, s] = await Promise.all([overview(user.id, { days }), getSettings(user.id)]);
      return ok({ ...o, profile: s.profile });
    }
    return ok(await queue(user.id));
  }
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
  z.object({ action: z.literal("profile"), profile: z.object({ handle: z.string().max(60), website: z.string().max(200), whatsapp: z.string().max(30), bookingLink: z.string().max(200), price: z.string().max(80), offer: z.string().max(200), customers: z.string().max(200), languages: z.array(z.string().max(30)).max(5), brandColours: z.array(z.string().max(20)).max(6), competitors: z.array(z.string().max(40)).max(20), hashtags: z.array(z.string().max(40)).max(30) }).partial() }),
  z.object({ action: z.literal("ask"), question: z.string().min(1).max(500), topic: z.string().max(60).optional(), days: z.number().int().min(1).max(365).optional() }),
  z.object({ action: z.literal("idea"), id: z.string().max(40).optional(), reply: z.enum(["save", "skip", "another", "shorter", "why", "remind", "production", "posted"]) }),
  z.object({ action: z.literal("experiment"), op: z.enum(["start", "end"]), result: z.string().max(1000).optional() }),
  z.object({ action: z.literal("swipe"), url: z.string().max(500).optional(), note: z.string().max(1000).optional(), transcript: z.string().max(20000).optional(), fileName: z.string().max(200).optional() }),
]);
const LAPTOP_ONLY = new Set(["intake", "tick", "requests", "swipe"]);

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
      case "profile": { const s = await setMode(id, { profile: b.profile }); return ok({ profile: s.profile }); }
      case "ask": return ok({ answer: await askWhy(id, b.question, b.topic, b.days) });
      case "idea": return ok(await ideaAction(id, b.reply, b.id));
      case "experiment": return ok(b.op === "start" ? await startExperiment(id) : { ended: await endExperiment(id, b.result ?? "ended by you") });
      case "swipe": return ok({ pattern: await breakdown(id, b) });
    }
  } catch (e) {
    if (e instanceof Error && /can't (cancel|change)|has no caption/.test(e.message)) return fail(e.message);
    return handleError(e);
  }
}
