import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createHmac, timingSafeEqual } from "node:crypto";
import { ZodError } from "zod";
import { transaction, env, local } from "../../../lib/db";
import { action, check, Fault, hash } from "../../../lib/actions";
import { dispatch } from "../../../lib/dispatch";
export const runtime = "nodejs";
const eq = (a: string, b?: string) =>
  !!b && timingSafeEqual(Buffer.from(hash(a)), Buffer.from(hash(b)));
const mac = (t: string) =>
  createHmac("sha256", env.SESSION_SECRET!).update(t).digest("hex");
async function handler(
  req: NextRequest,
  ctx: { params: Promise<{ path: string[] }> },
) {
  const path = (await ctx.params).path.join("/"),
    get = req.method === "GET";
  const reply = (data: any, status = 200) =>
    NextResponse.json(data, {
      status,
      headers: { "Cache-Control": "no-store" },
    });
  try {
    if (local)
      check(
        /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.get("host") || ""),
        "Loopback only",
        403,
      );
    const token =
      req.headers.get("authorization")?.replace(/^Bearer /, "") || "";
    if (path === "config")
      return reply({
        local,
        url: env.SUPABASE_URL,
        key: env.SUPABASE_PUBLISHABLE_KEY,
        ref: env.SUPABASE_PROJECT_REF,
        vapid: env.VAPID_PUBLIC_KEY,
      });
    if (path === "dispatch") {
      check(!get && eq(token, env.CRON_SECRET), "Unauthorized", 401);
      return reply(await dispatch());
    }
    const bot = path.startsWith("v1/");
    if (!get)
      check(
        req.headers.get("content-type")?.startsWith("application/json") &&
          (!req.headers.get("origin") ||
            new URL(req.headers.get("origin")!).host ===
              req.headers.get("host")),
        "Invalid origin",
        403,
      );
    const bucket = hash(
      (req.headers.get("x-real-ip") || "shared") +
        ":" +
        (path === "login" ? "login" : bot ? "bot" : "app"),
    );
    const [limit] = await transaction((q) =>
      q(
        "insert into limits values($1,1,now()+interval '1 minute') on conflict(bucket) do update set hits=case when limits.expires<=now() then 1 else limits.hits+1 end,expires=case when limits.expires<=now() then now()+interval '1 minute' else limits.expires end returning hits",
        [bucket],
      ),
    );
    check(
      limit.hits <= (path === "login" ? 10 : 240),
      "Slow down for one minute",
      429,
    );
    const raw = get ? "" : await req.text();
    check(raw.length < 8000000, "Payload too large");
    const b = raw ? JSON.parse(raw) : {};
    let uid = "";
    if (!bot && local) {
      if (path === "login" && !get) {
        check(
          eq(b.password || "", env.LOCAL_PASSWORD),
          "Invalid password",
          401,
        );
        const r = reply({ ok: true }),
          t = String(Date.now() + 28800000);
        r.cookies.set("session", t + "." + mac(t), {
          httpOnly: true,
          sameSite: "strict",
          path: "/",
          maxAge: 28800,
        });
        return r;
      }
      if (path === "logout") {
        const r = reply({});
        r.cookies.delete("session");
        return r;
      }
      const [t, s] = (req.cookies.get("session")?.value || "").split(".");
      check(Number(t) > Date.now() && eq(s, mac(t)), "Sign in required", 401);
    } else if (!bot) {
      check(token, "Sign in required", 401);
      const { data } = await createClient(
        env.SUPABASE_URL!,
        env.SUPABASE_PUBLISHABLE_KEY!,
      ).auth.getUser(token);
      check(data.user, "Session expired", 401);
      uid = data.user.id;
    }
    const result = await transaction(async (q) => {
      let user;
      if (bot) {
        check(
          token &&
            eq(
              req.headers.get("x-service-id") || "",
              env.INFINITY_CRM_SERVICE_ID,
            ),
          "Invalid credentials",
          401,
        );
        const [row] = await q(
          "select * from api_tokens where digest=$1 and revoked is null",
          [hash(token)],
        );
        check(row, "Invalid token", 401);
        user = { ...row, role: "jarvis", scopes: row.info.scopes };
        await q("insert into audit_logs(org,info) values($1,$2)", [
          row.org,
          JSON.stringify({ bot: true, event: path, actor: row.id }),
        ]);
      } else
        [user] = await q(
          local
            ? "select * from profiles where role='owner' limit 1"
            : "select * from profiles where id=$1",
          local ? [] : [uid],
        );
      check(user, "Membership required", 403);
      return action(q, user, bot ? path.slice(3) : path, b, get);
    });
    if (get && path.startsWith("documents/"))
      return new Response(new Uint8Array(result.body), {
        headers: {
          "Content-Type": "application/octet-stream",
          "Content-Disposition": "attachment",
          "Cache-Control": "no-store",
        },
      });
    return reply(result);
  } catch (e: any) {
    if (e instanceof Fault) return reply({ error: e.message }, e.status);
    if (e instanceof ZodError)
      return reply(
        {
          error: e.issues
            .map((i) => i.path.join(".") + " " + i.message)
            .join(", "),
        },
        400,
      );
    if (e.code === "23505")
      return reply({ error: "Duplicate business, phone or email" }, 409);
    console.error("CRM request failed", e.code || e.name);
    return reply(
      { error: "Request failed. Check server configuration and logs." },
      500,
    );
  }
}
export { handler as GET, handler as POST, handler as PATCH };
