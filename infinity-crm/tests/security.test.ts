import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { action } from "../lib/actions";
test("real migration, RLS, role and cross-organization denials", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      "create role anon;create role authenticated;create schema auth;create function auth.uid() returns uuid language sql as $$select 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'::uuid$$;",
    );
    await db.exec(readFileSync("supabase/migrations/001_crm.sql", "utf8"));
    await db.exec(
      "insert into profiles select auth.uid(),id,'editor',now() from organizations;insert into organizations(name) values('second');insert into audit_logs(org) select id from organizations;insert into leads(org,name) select id,name from organizations",
    );
    const q = async (s: string, p?: any[]) =>
      (await db.query(s, p)).rows as any[];
    const [profile] = await q("select * from profiles");
    const [other] = await q("select id from leads where org<>$1", [
      profile.org,
    ]);
    await assert.rejects(
      action(q, profile, "leads/" + other.id, {}, true),
      /unavailable/,
    );
    await assert.rejects(
      action(
        q,
        { ...profile, role: "viewer" },
        "leads",
        { name: "demo" },
        false,
      ),
      /Read only/,
    );
    await db.exec("set role authenticated");
    assert.equal((await q("select * from audit_logs")).length, 1);
    await assert.rejects(q("select * from leads"), /permission denied/);
    await db.exec("set role anon");
    await assert.rejects(q("select * from audit_logs"), /permission denied/);
    await db.exec("reset role");
    await db.exec(readFileSync("supabase/server-role.sql","utf8"));
    await db.exec("set role infinity_server");
    const created=await action(q,profile,"leads",{name:"Role check"},false);
    assert.equal(created.org,profile.org);
    await assert.rejects(q("delete from audit_logs"),/permission denied/);
  } finally {
    await db.close();
  }
});
