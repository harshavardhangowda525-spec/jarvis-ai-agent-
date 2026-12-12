import { readFileSync } from "node:fs";
import postgres from "postgres";
import { PGlite } from "@electric-sql/pglite";
import pooler from "./pooler-host.json"; // written by scripts/vercel-setup.mjs at build time
export const env = process.env,
  local = env.LOCAL_ONLY === "true";
export type Query = (s: string, p?: any[]) => Promise<any[]>;
async function connect() {
  if (local) {
    const db = new PGlite(
      process.env.NODE_TEST_CONTEXT
        ? "memory://"
        : "file://" + process.cwd() + "/.data",
    );
    if (
      !(await db.query("select to_regclass('public.leads') as x")).rows.map(
        (r: any) => r.x,
      )[0]
    ) {
      await db.exec(
        "create role anon;create role authenticated;create schema auth;create function auth.uid() returns uuid language sql as 'select null::uuid';",
      );
      await db.exec(readFileSync("supabase/migrations/001_crm.sql", "utf8"));
      await db.exec(
        "insert into profiles select gen_random_uuid(),id,'owner',now() from organizations",
      );
    }
    return <T>(fn: (q: Query) => Promise<T>) =>
      db.transaction((tx) => fn(async (s, p) => (await tx.query(s, p)).rows));
  }
  // on Vercel: the limited infinity_server login through the IPv4 pooler found at build time
  let url = env.DATABASE_URL;
  if (!url && env.INFINITY_SERVER_PASSWORD && env.SUPABASE_PROJECT_REF) {
    const host = (pooler as { host?: string }).host;
    if (host) url = `postgres://infinity_server.${env.SUPABASE_PROJECT_REF}:${encodeURIComponent(env.INFINITY_SERVER_PASSWORD)}@${host}:5432/postgres`;
  }
  if (!url) throw Error("No database configured");
  const sql = postgres(url, {
    // the app passes jsonb values already as JSON text: send them as-is (default would encode them twice)
    types: {
      json: {
        to: 114,
        from: [114, 3802],
        serialize: (x: unknown) => (typeof x === "string" ? x : JSON.stringify(x)),
        parse: (x: string) => JSON.parse(x),
      },
    } as never,
    prepare: false,
    max: 4,
    ssl: env.DB_SSL === "require" ? "require" : "verify-full",
    idle_timeout: 20,
  });
  return <T>(fn: (q: Query) => Promise<T>) =>
    sql.begin((tx) =>
      fn(async (s, p = []) => Array.from(await tx.unsafe(s, p))),
    ) as Promise<T>;
}
const globalDB = globalThis as typeof globalThis & {
  crm?: ReturnType<typeof connect>;
};
export async function transaction<T>(fn: (q: Query) => Promise<T>) {
  return (await (globalDB.crm ??= connect()))(fn);
}
