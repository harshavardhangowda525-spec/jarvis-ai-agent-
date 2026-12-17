import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { requireUser } from "@/lib/auth/session";
import { ok, fail, handleError } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const VIDEO = /\.(mp4|mov|m4v|webm|mkv|avi)$/i;
/** A safe file name (no paths). Pure. */
const safeName = (n: string) => (path.basename(n).replace(/[^\w.\- ]+/g, "-").replace(/^[.\-\s]+/, "").slice(0, 120) || "video.mp4");

/** Drag-and-drop / paste a finished video on the Instagram page → it lands in the laptop's Inbox folder (same path as dropping it there). */
export async function POST(req: Request) {
  try {
    await requireUser();
    if (process.env.VERCEL) return fail("Uploading videos works with JARVIS running on your laptop (start-jarvis.cmd) — or drop the file in Jarvis\\Instagram\\Inbox.", 400);
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return fail("No video was attached.");
    if (!VIDEO.test(file.name)) return fail("That isn't a video file (mp4, mov, m4v, webm, mkv, avi).");
    if (file.size > 1024 * 1024 * 1024) return fail("That video is over 1 GB.");
    const inbox = path.join(process.env.IG_FOLDER || path.join(os.homedir(), "Jarvis", "Instagram"), "Inbox");
    fs.mkdirSync(inbox, { recursive: true });
    let name = safeName(file.name), target = path.join(inbox, name);
    for (let i = 2; fs.existsSync(target); i++) { const p = path.parse(name); target = path.join(inbox, `${p.name} (${i})${p.ext}`); }
    // written under a temporary name, renamed when complete — the watcher never sees a half-copied file
    const tmp = `${target}.part`;
    await pipeline(Readable.fromWeb(file.stream() as never), fs.createWriteStream(tmp));
    fs.renameSync(tmp, target);
    return ok({ saved: path.basename(target), note: "JARVIS picks it up within a minute." }, { status: 201 });
  } catch (e) { return handleError(e); }
}
