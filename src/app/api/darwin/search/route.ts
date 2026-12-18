import { manualPost } from "@/lib/prospects/manual";
import { NextRequest } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { ok, fail, handleError, rateLimit } from "@/lib/api";
import { findNewLeads } from "@/lib/darwin/discovery";
import { GeoapifyError, geoapifyHttpStatus } from "@/lib/darwin/geoapify";
import type { LeadFilter } from "@/lib/darwin/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const schema = z.object({
  category: z.string().trim().max(80).optional(),
  location: z.string().trim().min(1).max(120),
  radiusKm: z.number().min(0.5).max(50).optional(),
  limit: z.number().int().min(1).max(60).optional(),
  hasWebsite: z.boolean().optional(),
  noWebsite: z.boolean().optional(),
  needsPhone: z.boolean().optional(),
});

/** Legacy form endpoint — now the same Geoapify discovery as /api/darwin/find-new-leads. */
export async function POST(req: NextRequest) {
  try {
    const user = await requireUser();
    const rl = rateLimit(`darwin-find:${user.id}`, 10, 60_000);
    if (!rl.allowed) return fail(`Too many searches — try again in ${rl.retryAfter}s.`, 429);
    const b = schema.parse(await req.json());
    const filter: LeadFilter = b.noWebsite && !b.hasWebsite ? "no_website" : b.hasWebsite && !b.noWebsite ? "has_website" : b.needsPhone ? "phone" : "all";
    try {
      const scope = {
        userId: user.id, category: b.category || "businesses", location: b.location,
        limit: Math.min(b.limit ?? 20, 50), filter, radiusKm: b.radiusKm,
      };
      return ok(await findNewLeads(scope, await manualPost(req, user.id, "discovery", scope)));
    } catch (err) {
      if (err instanceof GeoapifyError) return fail(err.message, geoapifyHttpStatus(err.kind), { kind: err.kind });
      throw err;
    }
  } catch (err) {
    return handleError(err);
  }
}
