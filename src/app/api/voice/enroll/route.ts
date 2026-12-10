import { callerUser } from "@/lib/calls/device-auth";
import { ok, fail, handleError } from "@/lib/api";
import { wavToMono16k } from "@/lib/voice/local-stt";
import { forgetVoice, learnVoice, speakerAvailable, voicePrint } from "@/lib/voice/speaker";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** "Jarvis, learn my voice": a few sentences from the laptop (WAV) → your voiceprint, kept on this laptop. */
export async function POST(req: Request) {
  try {
    await callerUser(req);
    if (process.env.VERCEL || !speakerAvailable()) return fail("Learning your voice works on the laptop's JARVIS (npm run local).", 503);
    const form = await req.formData();
    const clips = form.getAll("audio").filter((f) => typeof f !== "string").slice(0, 8) as Blob[];
    const pcm = (await Promise.all(clips.map(async (b) => wavToMono16k(Buffer.from(await b.arrayBuffer()))))).filter((x): x is Float32Array => !!x);
    const p = await learnVoice(pcm).catch((e) => { throw Object.assign(new Error((e as Error).message), { status: 400 }); });
    return ok({ samples: p.samples, threshold: p.threshold });
  } catch (e) { if ((e as { status?: number }).status === 400) return fail((e as Error).message, 400); return handleError(e); }
}

/** "Jarvis, forget my voice": back to hearing everyone. */
export async function DELETE(req: Request) {
  try { await callerUser(req); forgetVoice(); return ok({ forgotten: true }); }
  catch (e) { return handleError(e); }
}

export async function GET(req: Request) {
  try { await callerUser(req); const p = voicePrint(); return ok({ learned: !!p, samples: p?.samples ?? 0 }); }
  catch (e) { return handleError(e); }
}
