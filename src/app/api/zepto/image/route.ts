import { getCurrentUser } from "@/lib/auth/session";
import { zeptoImageHost } from "@/lib/zepto-bill";

export const dynamic = "force-dynamic";

/** Zepto product photo, served same-origin so the receipt pop-up can cut the product out of its white background. Zepto's image hosts only. */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  const u = new URL(req.url).searchParams.get("u") ?? "";
  if (!user || !zeptoImageHost(u)) return new Response(null, { status: 404 });
  try {
    const r = await fetch(u, { redirect: "error", signal: AbortSignal.timeout(8000) });
    const type = r.headers.get("content-type") ?? "";
    const size = Number(r.headers.get("content-length") ?? 0);
    if (!r.ok || !/^image\/(png|jpe?g|webp|gif|avif)/i.test(type) || size > 5_000_000) return new Response(null, { status: 404 });
    const body = await r.arrayBuffer();
    if (body.byteLength > 5_000_000) return new Response(null, { status: 404 });
    return new Response(body, { headers: { "Content-Type": type, "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" } });
  } catch {
    return new Response(null, { status: 404 });
  }
}
