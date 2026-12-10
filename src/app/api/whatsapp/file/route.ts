import { callerUser } from "@/lib/calls/device-auth";
import { fail, handleError } from "@/lib/api";
import { renderQuotationPdf } from "@/lib/robin/quotes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** The document a queued WhatsApp carries (the laptop fetches it with its device key and attaches it). */
export async function GET(req: Request) {
  try {
    const user = await callerUser(req);
    const id = new URL(req.url).searchParams.get("quotation");
    if (!id || id.length > 60) return fail("Which file?", 400);
    const { bytes, filename } = await renderQuotationPdf(user.id, id);
    return new Response(Buffer.from(bytes), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "private, no-store" } });
  } catch (e) { return handleError(e); }
}
