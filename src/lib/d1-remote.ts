/**
 * Cloudflare D1 from anywhere (Vercel, the laptop): a stand-in for the D1 binding that Prisma's D1 adapter
 * talks to, sending each statement to the small jarvis-db Worker (D1_URL, secret D1_KEY) that runs it on D1.
 * Only what the adapter uses is here: prepare().bind().raw() / .run(), and exec().
 */

type Arg = unknown;
// bytes arrive from the adapter as lists of numbers; the Worker reads { $b: base64 } as bytes
const enc = (v: Arg) => (Array.isArray(v) ? { $b: Buffer.from(v as number[]).toString("base64") } : v instanceof Uint8Array ? { $b: Buffer.from(v).toString("base64") } : v);
const RETRY_MS = [400, 1200, 3000];

export class D1GatewayError extends Error {}

// the real fetch, kept at load: code (and tests) that swap the global fetch must never catch database calls
const realFetch: typeof fetch = globalThis.fetch.bind(globalThis);

export function remoteD1(url: string, key: string, fetchImpl: typeof fetch = realFetch) {
  const base = url.replace(/\/+$/, "");
  async function call(path: string, body: object): Promise<{ rows?: unknown[][]; meta?: { changes: number; last_row_id: number } }> {
    for (let attempt = 0; ; attempt++) {
      let r: Response;
      try {
        r = await fetchImpl(`${base}${path}`, {
          method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
          body: JSON.stringify(body), cache: "no-store", signal: AbortSignal.timeout(30_000),
        });
      } catch (e) {
        // the request never reached D1 (network blip): safe to send again
        if (attempt >= RETRY_MS.length) throw new D1GatewayError(`Can't reach the database (${(e as Error).message})`);
        await new Promise((res) => setTimeout(res, RETRY_MS[attempt]));
        continue;
      }
      const j = (await r.json().catch(() => null)) as { ok?: boolean; error?: string; rows?: unknown[][]; meta?: { changes: number; last_row_id: number } } | null;
      if (j?.ok) return j;
      if ((r.status >= 500 || r.status === 429) && attempt < RETRY_MS.length) { await new Promise((res) => setTimeout(res, RETRY_MS[attempt])); continue; }
      // D1's own message ("D1_ERROR: UNIQUE constraint failed: …") so Prisma maps it to the right error code
      throw new Error(j?.error ?? `D1 gateway answered ${r.status}`);
    }
  }
  return {
    prepare(sql: string) {
      let args: Arg[] = [];
      const stmt = {
        bind(...a: Arg[]) { args = a; return stmt; },
        async raw() { return (await call("/", { sql, args: args.map(enc) })).rows ?? []; },
        async run() { return { meta: (await call("/", { sql, args: args.map(enc), run: true })).meta ?? { changes: 0, last_row_id: 0 } }; },
        async all() { const [cols, ...rows] = await stmt.raw() as [string[], ...unknown[][]]; return { results: rows.map((r) => Object.fromEntries((cols ?? []).map((c, i) => [c, r[i]]))) }; },
        async first() { return (await stmt.all()).results[0] ?? null; },
      };
      return stmt;
    },
    async exec(sql: string) { await call("/exec", { sql }); return { count: 1, duration: 0 }; },
    async batch(stmts: { sql: string; args: Arg[] }[]) { await call("/batch", { items: stmts.map((s) => ({ sql: s.sql, args: s.args.map(enc) })) }); return []; },
  };
}
