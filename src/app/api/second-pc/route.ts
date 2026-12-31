import { secondPcKey, secondPcRequest } from "@/lib/second-pc/hub";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX = 12 * 1024 * 1024;

/** The second PC's line. Only messages sealed with the key made by connect-second-pc.cmd get an answer. */
export async function POST(req: Request) {
  const no = () => new Response("", { status: 404 });
  if (!secondPcKey() || !(Number(req.headers.get("content-length")) <= MAX)) return no();
  const out = await secondPcRequest(await req.text(), req.signal);
  return out ? new Response(out, { headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" } }) : no();
}
