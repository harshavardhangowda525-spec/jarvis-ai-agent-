/**
 * Cloudflare D1 (SQLite) has no list columns, so the fields that were lists on Postgres are stored as JSON.
 * This hands them back to the code as real lists (string[] / number[]), exactly as before.
 * Generated from the schema: every former String[] / Int[] field is here.
 */
import { Prisma } from "@prisma/client";

const list = <T,>(field: string) => ({
  needs: { [field]: true } as never,
  compute: (r: Record<string, unknown>): T[] => { const v = r[field]; return Array.isArray(v) ? (v as T[]) : typeof v === "string" ? safe<T>(v) : []; },
});
function safe<T>(s: string): T[] { try { const v = JSON.parse(s); return Array.isArray(v) ? v : []; } catch { return []; } }

export const lists = Prisma.defineExtension({
  name: "d1-lists",
  result: {
  note: { tags: list<string>("tags") },
  darwinLead: { verifiedFields: list<string>("verifiedFields") },
  evDaily: { hashtags: list<string>("hashtags"), beats: list<string>("beats") },
  darwinDailyRun: { exhaustedCombos: list<string>("exhaustedCombos"), reasons: list<string>("reasons") },
  darwinCandidate: { reasons: list<string>("reasons") },
  robinLead: { darwinAliases: list<string>("darwinAliases") },
  gateCredential: { transports: list<string>("transports") },
  darwinIgRun: { exhausted: list<string>("exhausted"), reasons: list<string>("reasons") },
  darwinIgLead: { instagramEvidence: list<string>("instagramEvidence"), websiteReasons: list<string>("websiteReasons") },
  darwinIgCheck: { reasons: list<string>("reasons") },
  agentJob: { dependsOn: list<string>("dependsOn") },
  prospect: { signals: list<string>("signals"), interestedServices: list<string>("interestedServices") },
  mapsFinder: { scheduleDays: list<number>("scheduleDays"), categories: list<string>("categories"), areas: list<string>("areas") },
  callSettings: { days: list<number>("days") },
  contact: { aliases: list<string>("aliases") },
  },
});

/**
 * createMany that skips rows that already exist (SQLite has no `skipDuplicates`): a chunk goes in one
 * statement; a chunk with a duplicate is written row by row, skipping the ones that exist. Returns how many were added.
 */
export async function createManySkip(model: { createMany: (a: { data: never[] }) => Promise<{ count: number }>; create: (a: { data: never }) => Promise<unknown> }, rows: unknown[], chunk = 50): Promise<number> {
  let n = 0;
  for (let i = 0; i < rows.length; i += chunk) {
    const part = rows.slice(i, i + chunk) as never[];
    try { n += (await model.createMany({ data: part })).count; }
    catch (e) {
      if ((e as { code?: string })?.code !== "P2002") throw e;
      for (const r of part) { try { await model.create({ data: r }); n++; } catch (x) { if ((x as { code?: string })?.code !== "P2002") throw x; } }
    }
  }
  return n;
}
