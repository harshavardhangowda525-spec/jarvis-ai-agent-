import { createHmac } from "node:crypto";
import * as webpush from "web-push";
import { transaction, env } from "./db";
import { accounts, day } from "./model";
export const sign = (s: string, t: string, body: string) =>
  createHmac("sha256", s)
    .update(t + "." + body)
    .digest("hex");
export async function dispatch() {
  await transaction(async (q) => {
    for (const { id: org } of await q("select id from organizations")) {
      const rows = (t: string) =>
        q("select * from " + t + " where org=$1", [org]);
      const s = (await rows("user_settings"))[0]?.info || {};
      const devices = await q(
        "select p.* from push_subscriptions p join profiles u on u.id=p.subscriber and u.org=p.org where p.org=$1",
        [org],
      );
      async function queue(l: string, k: string, type: string, push: boolean) {
        const table = push ? "notifications" : "webhook_events";
        if (!push && !env.WEBHOOK_URL) return;
        for (const dev of push ? devices : [null])
          await q(
            "insert into " +
              table +
              "(org,lead,dedup,info) values($1,$2,$3,$4) on conflict(dedup) do nothing",
            [
              org,
              l,
              k + type + (dev?.id || ""),
              JSON.stringify({ type, device: dev?.id, data: { key: k } }),
            ],
          );
      }
      for (const f of await q(
        "select * from followups where org=$1 and completed is null and due<=now()+interval '24 hours'",
        [org],
      )) {
        const left = (+new Date(f.due) - Date.now()) / 60000,
          k = f.id + ":" + new Date(f.due).toISOString();
        if (left <= 0) await queue(f.lead, k, "followup.due", false);
        if (left <= -1) await queue(f.lead, k, "followup.overdue", false);
        const min = (s.minutes || ["1440", "60", "15", "0"])
          .map(Number)
          .sort((a: number, b: number) => a - b)
          .find((n: number) => n >= left);
        if (min !== undefined && left > -15 && (min === 0 || left > 0))
          await queue(
            f.lead,
            k,
            min ? "Follow-up within " + min + " min" : "Follow-up due",
            true,
          );
      }
      for (const l of accounts({
        leads: await rows("leads"),
        payments: await rows("payments"),
      })) {
        const { deadline, renewal } = l.info;
        if (deadline && deadline < day() && l.balance > 0) {
          await queue(l.id, l.id + deadline, "payment.overdue", false);
          if (s.payments)
            await queue(l.id, l.id + deadline + day(), "Payment overdue", true);
        }
        if (
          s.renewals &&
          renewal &&
          renewal >= day() &&
          renewal <= day(Date.now() + 7 * 86400000)
        )
          await queue(l.id, l.id + renewal, "Renewal within 7 days", true);
      }
    }
  });
  let sent = 0,
    failed = 0;
  for (const table of ["notifications", "webhook_events"]) {
    const batch = await transaction((q) =>
      q(
        `update ${table} set info=info||jsonb_build_object('next',now()+interval '5 minutes') where id in (select id from ${table} where info->>'sent' is null and coalesce((info->>'attempt')::int,0)<6 and coalesce((info->>'next')::timestamptz,now())<=now() order by created_at limit 20 for update skip locked) returning *`,
      ),
    );
    await Promise.all(
      batch.map(async (r) => {
        const a = Number(r.info.attempt || 0) + 1;
        let result: any = {
          attempt: a,
          next: new Date(Date.now() + 60000 * 2 ** a),
        };
        try {
          if (table === "notifications") {
            const [d] = await transaction((q) =>
              q(
                "select p.* from push_subscriptions p join profiles u on u.id=p.subscriber and u.org=p.org where p.org=$1 and p.id=$2",
                [r.org, r.info.device],
              ),
            );
            if (r.info.type.startsWith("Follow-up")) {
              const key = r.info.data.key;
              const [f] = await transaction((q) =>
                q(
                  "select due from followups where org=$1 and id=$2 and completed is null",
                  [r.org, key.slice(0, 36)],
                ),
              );
              if (
                !f ||
                new Date(f.due).toISOString() !== key.slice(37) ||
                +new Date(f.due) < Date.now() - 900000
              ) {
                await transaction((q) =>
                  q("delete from notifications where id=$1", [r.id]),
                );
                return;
              }
            }
            if (!d) throw Error();
            await webpush.sendNotification(
              { endpoint: d.endpoint, keys: d.info.keys },
              JSON.stringify({ title: r.info.type, lead: r.lead, id: r.id }),
              {
                TTL: 600,
                timeout: 8000,
                vapidDetails: {
                  subject: env.VAPID_SUBJECT!,
                  publicKey: env.VAPID_PUBLIC_KEY!,
                  privateKey: env.VAPID_PRIVATE_KEY!,
                },
              },
            );
          } else {
            if (
              !env.INFINITY_CRM_WEBHOOK_SECRET ||
              !env.WEBHOOK_URL?.startsWith("https://")
            )
              throw Error();
            const body = JSON.stringify({
                id: r.id,
                event: r.info.type,
                lead: r.lead,
                data: r.info.data,
                at: r.created_at,
              }),
              t = String(Math.floor(Date.now() / 1000));
            const res = await fetch(env.WEBHOOK_URL, {
              method: "POST",
              redirect: "error",
              body,
              signal: AbortSignal.timeout(8000),
              headers: {
                "Content-Type": "application/json",
                "Idempotency-Key": r.id,
                "X-Timestamp": t,
                "X-Signature": sign(env.INFINITY_CRM_WEBHOOK_SECRET, t, body),
              },
            });
            result.status = res.status;
            if (!res.ok) throw Error();
          }
          result.sent = new Date();
          sent++;
        } catch (e: any) {
          failed++;
          result.status = e.statusCode || result.status || "delivery failed";
          if (table === "notifications" && [404, 410].includes(e.statusCode))
            await transaction((q) =>
              q("delete from push_subscriptions where org=$1 and id=$2", [
                r.org,
                r.info.device,
              ]),
            );
        }
        await transaction((q) =>
          q(
            "update " +
              table +
              " set info=info||$1::jsonb,updated_at=now() where id=$2",
            [JSON.stringify(result), r.id],
          ),
        );
      }),
    );
  }
  return { sent, failed };
}
