// Runs on Vercel before the build: sets up the CRM database once (fresh Supabase project only),
// finds the project's IPv4 pooler address, and writes it for the app. Never prints secrets.
import fs from "node:fs";
import postgres from "postgres";

const env = process.env;
const ref = env.SUPABASE_PROJECT_REF;
const admin = env.DB_ADMIN_PASSWORD;
const serverPw = env.INFINITY_SERVER_PASSWORD;
const regions = ["ap-south-1", "ap-southeast-1", "ap-southeast-2", "ap-northeast-1", "ap-northeast-2", "us-east-1", "us-east-2", "us-west-1", "us-west-2", "eu-central-1", "eu-west-1", "eu-west-2", "eu-west-3", "eu-north-1", "ca-central-1", "sa-east-1"];

// Already set up (tables + infinity_server made elsewhere): just find the pooler with the limited login.
async function findHost(user, password) {
  for (const pre of ["aws-0", "aws-1"]) for (const r of regions) {
    const h = `${pre}-${r}.pooler.supabase.com`;
    const s = postgres({ host: h, port: 5432, database: "postgres", username: `${user}.${ref}`, password, ssl: "require", max: 1, connect_timeout: 8, prepare: false });
    try { await s`select 1 from public.leads limit 1`; return { s, h }; } catch { await s.end({ timeout: 1 }).catch(() => {}); }
  }
  return null;
}
if (ref && serverPw) {
  const got = await findHost("infinity_server", serverPw);
  if (got) {
    fs.writeFileSync("lib/pooler-host.json", JSON.stringify({ host: got.h }));
    console.log(`[setup] database ready via ${got.h}`);
    // Read-only account health check. No identities, credentials or auth payloads in logs.
    if (env.VERCEL_ENV === "production" && env.OWNER_EMAIL && env.SUPABASE_SERVICE_ROLE_KEY && /^[a-z0-9]{20}$/.test(ref)) {
      try {
        const owners = await got.s`select id from public.profiles where role = 'owner' limit 2`;
        if (owners.length !== 1) console.log("[auth] check workspace owner membership");
        else {
          const key = env.SUPABASE_SERVICE_ROLE_KEY;
          const response = await fetch("https://" + ref + ".supabase.co/auth/v1/admin/users/" + owners[0].id, {
            headers: {apikey:key, Authorization:"Bearer " + key}, redirect:"error", signal:AbortSignal.timeout(6000)
          });
          if (!response.ok) console.log("[auth] account lookup status", response.status);
          else {
            const user = await response.json();
            console.log("[auth] workspace owner", JSON.stringify({
              matchesConfiguredEmail: !!user.email && user.email.toLowerCase() === env.OWNER_EMAIL.trim().toLowerCase(),
              confirmed: !!user.email_confirmed_at, blocked: Date.parse(user.banned_until) > Date.now(),
              emailIdentity: user.identities?.some(i => i.provider === "email"), previousLogin: !!user.last_sign_in_at
            }));
          }
        }
      } catch { console.log("[auth] account health check unavailable"); }
    }
    await got.s.end({ timeout: 1 }).catch(() => {});
    process.exit(0);
  }
}
if (!ref || !serverPw) { console.log("[setup] SUPABASE_PROJECT_REF / INFINITY_SERVER_PASSWORD not set — skipping database setup"); process.exit(0); }
if (!admin) { console.error("[setup] couldn't reach the database with the server login, and no DB_ADMIN_PASSWORD to set it up"); process.exit(1); }

let sql = null, host = null;
for (const pre of ["aws-0", "aws-1"]) {
  for (const r of regions) {
    const h = `${pre}-${r}.pooler.supabase.com`;
    const s = postgres({ host: h, port: 5432, database: "postgres", username: `postgres.${ref}`, password: admin, ssl: "require", max: 1, connect_timeout: 8, prepare: false });
    try { await s`select 1`; sql = s; host = h; break; } catch { await s.end({ timeout: 1 }).catch(() => {}); }
  }
  if (sql) break;
}
if (!sql) { console.error("[setup] couldn't reach the database through any pooler region — check DB_ADMIN_PASSWORD"); process.exit(1); }
console.log(`[setup] database reached via ${host}`);
fs.writeFileSync("lib/pooler-host.json", JSON.stringify({ host }));

const [{ x }] = await sql`select to_regclass('public.leads') as x`;
if (!x) {
  console.log("[setup] fresh project — creating the CRM tables");
  await sql.unsafe(fs.readFileSync("supabase/migrations/001_crm.sql", "utf8"));
  await sql.unsafe(fs.readFileSync("supabase/migrations/002_realtime.sql", "utf8"));
}
const [{ n }] = await sql`select count(*)::int as n from pg_roles where rolname = 'infinity_server'`;
if (!n) {
  console.log("[setup] creating the limited infinity_server login");
  await sql.unsafe(fs.readFileSync("supabase/server-role.sql", "utf8"));
}
await sql.unsafe(`alter role infinity_server with password '${serverPw.replace(/'/g, "''")}'`);

// owner account (once OWNER_EMAIL is set): Supabase Auth user + owner membership
if (env.OWNER_EMAIL && env.SUPABASE_SERVICE_ROLE_KEY) {
  const url = `https://${ref}.supabase.co/auth/v1/admin/users`;
  const h = { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`, "Content-Type": "application/json" };
  let id = (await sql`select id from auth.users where lower(email) = lower(${env.OWNER_EMAIL}) limit 1`)[0]?.id;
  if (!id) {
    const r = await fetch(url, { method: "POST", headers: h, body: JSON.stringify({ email: env.OWNER_EMAIL, password: env.OWNER_TEMP_PASSWORD || crypto.randomUUID(), email_confirm: true }) });
    id = (await r.json().catch(() => ({})))?.id;
    console.log(id ? "[setup] owner account created" : `[setup] couldn't create the owner account (HTTP ${r.status})`);
  }
  if (id) await sql`insert into public.profiles(id, org, role) select ${id}::uuid, id, 'owner' from public.organizations where name = 'Infinity Web & Apps' on conflict do nothing`;
}
await sql.end();
console.log("[setup] done");
