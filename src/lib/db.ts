/**
 * Prisma client singleton with graceful degradation.
 *
 * The database is Cloudflare D1 (SQLite), reached through the small jarvis-db Worker (D1_URL + D1_KEY):
 * see d1-remote.ts. If those are unset the app must not crash at import time. We expose `getDb()`, which
 * throws a typed error only when actually used, and `isDbConfigured` for callers that want to check first.
 */
import "server-only";
import { PrismaClient } from "@prisma/client";
import { PrismaD1 } from "@prisma/adapter-d1";
import { env } from "./env";
import { remoteD1 } from "./d1-remote";
import { lists } from "./db-lists";
import { blobs } from "./db-blobs";

const extend = (c: PrismaClient) => (c.$extends(blobs) as unknown as PrismaClient).$extends(lists);
/** The client the app uses: Prisma, with the former list fields typed as lists. */
export type Db = ReturnType<typeof extend>;
const globalForPrisma = globalThis as unknown as { prisma: Db | undefined };

export const isDbConfigured = env.d1Url.length > 0 && env.d1Key.length > 0;

export class DbNotConfiguredError extends Error {
  constructor() {
    super("Database is not configured. Set D1_URL and D1_KEY.");
    this.name = "DbNotConfiguredError";
  }
}

/** Prisma's "table/column … does not exist" — the database missed an update (scripts/d1-sync.mjs adds it). */
export const isSchemaError = (e: unknown) => {
  const code = (e as { code?: string })?.code;
  return code === "P2021" || code === "P2022" || /no such (table|column)|does not exist in the current database/i.test(String((e as Error)?.message ?? ""));
};

function createClient(): Db {
  const adapter = new PrismaD1(remoteD1(env.d1Url, env.d1Key) as never);
  const base = new PrismaClient({
    adapter,
    log: [{ emit: "event", level: "error" }, ...(process.env.NODE_ENV === "development" ? [{ emit: "stdout" as const, level: "warn" as const }] : [])],
  });
  base.$on("error", (e) => console.error("prisma:error", e.message));
  // the former list fields come back as real lists (D1 stores them as JSON)
  return interactiveAsSteps(extend(base));
}

/**
 * D1 has no transactions: Prisma's adapter already runs a batch `$transaction([...])` as separate queries, but
 * refuses the interactive form `$transaction(async (tx) => …)`. Run that one the same way — the callback gets
 * the client itself and its queries run one after another — so the code that uses it keeps working.
 */
function interactiveAsSteps(db: Db): Db {
  return new Proxy(db, {
    get(target, prop, recv) {
      if (prop === "$transaction") {
        const batch = Reflect.get(target, prop, recv) as (a: unknown, o?: unknown) => Promise<unknown>;
        return (arg: unknown, opts?: unknown) => (typeof arg === "function" ? (arg as (tx: Db) => Promise<unknown>)(target) : batch.call(target, arg, opts));
      }
      return Reflect.get(target, prop, recv);
    },
  });
}

/**
 * Returns the shared Prisma client, or throws DbNotConfiguredError when the database is not configured.
 * Route handlers catch this and return a clean 503 rather than a stack trace.
 */
export function getDb(): Db {
  if (!isDbConfigured) throw new DbNotConfiguredError();
  globalForPrisma.prisma ??= createClient();
  return globalForPrisma.prisma;
}

/** Lightweight connectivity probe for the health/status endpoints. */
export async function pingDb(): Promise<boolean> {
  if (!isDbConfigured) return false;
  try {
    await getDb().$queryRaw`SELECT 1`;
    return true;
  } catch {
    return false;
  }
}
