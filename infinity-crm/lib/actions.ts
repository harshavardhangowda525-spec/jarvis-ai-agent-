import { z } from "zod";
import { randomBytes, createHash } from "node:crypto";
import {
  schema,
  phone,
  identity,
  stages,
  accounts,
  intelligence,
  score,
  day,
  total,
} from "./model";
import { env, type Query } from "./db";
export class Fault extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export function check(
  x: unknown,
  msg = "Invalid request",
  code = 400,
): asserts x {
  if (!x) throw new Fault(msg, code);
}
export const hash = (t: string) => createHash("sha256").update(t).digest("hex");
export const scopes = [
  "leads:read",
  "leads:write",
  "finance:read",
  "reports:read",
];
const json = JSON.stringify;
const date = (s: string) => z.iso.datetime({ offset: true }).parse(s);
export async function action(
  q: Query,
  user: any,
  path: string,
  b: any,
  get: boolean,
): Promise<any> {
  const { org, role, id: actor } = user,
    owner = role === "owner",
    bot = role === "jarvis";
  const [resource, key, sub] = path.split("/");
  if (bot)
    check(
      get
        ? /^(leads(\/[a-f0-9-]+)?|priority|followups|clients\/[a-f0-9-]+|revenue|outstanding|report)$/.test(
            path,
          )
        : /^(leads(\/[a-f0-9-]+)?|activities|followups(\/[a-f0-9-]+(\/complete)?)?)$/.test(
            path,
          ),
      "Invalid endpoint",
      404,
    );
  if (bot) {
    const need = get
      ? ["revenue", "outstanding"].includes(resource)
        ? "finance:read"
        : resource === "report"
          ? "reports:read"
          : "leads:read"
      : "leads:write";
    check(
      user.scopes.includes(need) &&
        /^(leads|priority|followups|activities|clients|revenue|outstanding|report)$/.test(
          resource,
        ),
      "Scope denied",
      403,
    );
  }
  check(get || role !== "viewer", "Read only", 403);
  if (!get)
    await q("select id from organizations where id=$1 for update", [org]);
  const rows = (table: string, fields = "*", suffix = "") =>
    q("select " + fields + " from " + table + " where org=$1 " + suffix, [org]);
  const one = async (table: string, id: string) => {
    const [row] = await q(
      "select * from " + table + " where org=$1 and id=$2",
      [org, z.uuid().parse(id)],
    );
    check(row, "Record unavailable", 404);
    return row;
  };
  const add = async (t: string, lead: string | null, info: any) =>
    (
      await q(
        "insert into " + t + "(org,lead,info) values($1,$2,$3) returning *",
        [org, lead, json(info)],
      )
    )[0];
  const audit = (event: string, id?: string) =>
    add("audit_logs", id || null, { actor, event, bot });
  const log = (lead: string, type: string, note: string) =>
    add("activities", lead, { type, note, actor, bot });
  const hook = async (type: string, lead: string, data: any) => {
    if (env.WEBHOOK_URL)
      await q(
        "insert into webhook_events(org,lead,dedup,info) values($1,$2,gen_random_uuid()::text,$3)",
        [org, lead, json({ type, data })],
      );
  };
  if (get) {
    if (resource === "leads") return key ? one("leads", key) : rows("leads");
    if (resource === "priority")
      return (await rows("leads", "*", "and stage<10")).filter(
        (l) => score(l).n >= 75 || l.info.priority === "High",
      );
    if (resource === "followups")
      return (
        await rows("followups", "*", "and completed is null order by due")
      ).filter((r) => day(r.due) === day());
    if (resource === "clients") {
      const lead = await one("leads", key);
      check(lead.stage === 10, "Client unavailable", 404);
      return {
        ...lead,
        client: (
          await q("select * from clients where org=$1 and lead=$2", [org, key])
        )[0],
      };
    }
    if (resource === "documents") return one("documents", key);
    const d: any = { role, org, actor };
    for (const t of [
      "leads",
      "clients",
      "followups",
      "meetings",
      "quotations",
      "payments",
      "activities",
      "lead_status_history",
      "projects",
    ])
      d[t] = await rows(t, "*", "order by created_at desc");
    if (resource === "report") return intelligence(d);
    if (resource === "outstanding")
      return accounts(d).filter((a: any) => a.balance > 0);
    if (resource === "revenue")
      return {
        collected: total(d.payments),
        outstanding: total(accounts(d), "balance"),
        pipeline: total(
          d.leads.filter((l: any) => l.stage < 10),
          "value",
        ),
      };
    check(!bot && ["state", "export"].includes(path), "Unknown endpoint", 404);
    d.settings = (await rows("user_settings"))[0]?.info || {};
    d.documents = await rows("documents", "id,lead,info,created_at");
    if (owner) {
      d.csv_imports = await rows(
        "csv_imports",
        "id,created_at,info-'before'-'after'-'related' as info",
        "order by created_at desc",
      );
      d.audit = await rows(
        "audit_logs",
        "*",
        "order by created_at desc limit 100",
      );
      d.events = await rows(
        "webhook_events",
        "id,created_at,info-'data' as info",
        "order by created_at desc limit 100",
      );
      d.tokens = await rows("api_tokens", "id,created_at,info,revoked");
      d.service = env.INFINITY_CRM_SERVICE_ID;
      d.webhook = !!env.WEBHOOK_URL;
      if (path === "export")
        for (const t of [
          "documents",
          "contacts",
          "custom_fields",
          "services",
          "csv_imports",
          "audit_logs",
          "user_settings",
        ])
          d[t] = await rows(
            t,
            t === "documents"
              ? "id,lead,info,encode(body,'base64') as base64"
              : "*",
          );
    } else check(path !== "export", "Owner required", 403);
    return d;
  }
  async function schedule(
    id: string,
    due: string,
    note: string,
    meeting = false,
  ) {
    const t = meeting ? "meetings" : "followups";
    const [r] = await q(
      "insert into " +
        t +
        "(org,lead,due,info) values($1,$2,$3,$4) returning *",
      [org, id, date(due), json({ note: z.string().max(2000).parse(note) })],
    );
    await log(
      id,
      meeting ? "Meeting scheduled" : "Follow-up scheduled",
      note + " · " + due,
    );
    await hook(meeting ? "meeting.scheduled" : "followup.scheduled", id, r);
    return r;
  }
  async function save(input: any, prev?: any) {
    const v = schema.parse({
      ...prev,
      ...input,
      info: { ...prev?.info, ...input.info },
    });
    v.info.normalized = phone(v.info.phone);
    if (prev?.stage === 10) {
      const [paid] = await q(
        "select coalesce(sum(amount),0) as n from payments where org=$1 and lead=$2",
        [org, prev.id],
      );
      check(
        Number(v.info.agreed ?? v.value) >= Number(paid.n),
        "Agreed value cannot be lower than collected payments",
      );
    }
    if (prev?.info.custom && input.info?.custom)
      v.info.custom = { ...prev.info.custom, ...input.info.custom };

    check(
      prev?.stage !== 10 || v.stage === 10,
      "Converted clients retain their history",
    );
    if (prev && input.updated_at)
      check(
        +new Date(input.updated_at) === +new Date(prev.updated_at),
        "Record changed. Reload before editing.",
        409,
      );
    const args = [org, v.name, v.stage, v.value, json(v.info)];
    const [r] = prev
      ? await q(
          "update leads set name=$2,stage=$3,value=$4,info=$5,updated_at=clock_timestamp() where org=$1 and id=$6 returning *",
          [...args, prev.id],
        )
      : await q(
          "insert into leads(org,name,stage,value,info) values($1,$2,$3,$4,$5) returning *",
          args,
        );
    const id = r.id;
    if (prev?.stage !== r.stage) {
      await add("lead_status_history", id, {
        from: prev?.stage,
        to: r.stage,
        actor,
      });
      await log(id, prev ? "Stage changed" : "Lead created", stages[r.stage]);
      if (r.stage === 10) {
        await add("clients", id, {});
        await add("projects", id, {});
        await hook("lead.converted", id, { id });
        await hook("client.created", id, { id });
      }
    }
    if (Number(r.info.progress) === 100 && Number(prev?.info.progress) !== 100)
      await hook("project.completed", id, { id });
    await hook(prev ? "lead.updated" : "lead.created", id, {
      id,
      stage: r.stage,
    });
    await audit(prev ? "lead.updated" : "lead.created", id);
    if (input.due) await schedule(id, input.due, "Follow-up");
    return r;
  }
  if (resource === "leads")
    return save(b, key ? await one("leads", key) : undefined);
  if (path === "bulk") {
    for (const id of z.array(z.uuid()).max(500).parse(b.ids))
      await save({ stage: b.stage, info: b.info }, await one("leads", id));
    return { ok: true };
  }
  if (resource === "followups" && key) {
    const f = await one("followups", key);
    check(!f.completed, "Already completed");
    const done = sub === "complete";
    await q(
      "update followups set due=$3,completed=$4,updated_at=clock_timestamp() where org=$1 and id=$2",
      [
        org,
        key,
        done ? f.due : date(b.due),
        done ? new Date().toISOString() : null,
      ],
    );
    await log(
      f.lead,
      done ? "Completed" : "Rescheduled",
      done ? f.info.note : b.due,
    );
    if (!done)
      await hook("followup.scheduled", f.lead, { id: key, due: b.due });
    await audit(path, f.lead);
    return { ok: true };
  }
  if (
    ["activities", "followups", "meetings", "payments", "documents"].includes(
      path,
    )
  ) {
    const l = await one("leads", b.lead),
      id = l.id,
      note = z
        .string()
        .max(5000)
        .parse(b.note || "");
    await audit(path, id);
    if (path === "followups" || path === "meetings") {
      if (path === "meetings" && l.stage < 6) await save({ stage: 6 }, l);
      return schedule(id, b.due, note, path === "meetings");
    }
    if (path === "payments") {
      check(l.stage === 10, "Convert lead first");
      const amount = z.coerce
        .number()
        .positive()
        .multipleOf(0.01)
        .parse(b.amount);
      const [paid] = await q(
        "select coalesce(sum(amount),0) as n from payments where org=$1 and lead=$2",
        [org, id],
      );
      check(
        Math.round((Number(paid.n) + amount) * 100) <=
          Math.round(Number(l.info.agreed ?? l.value) * 100),
        "Amount exceeds outstanding balance",
      );
      const [r] = await q(
        "insert into payments(org,lead,amount,info) values($1,$2,$3,$4) returning *",
        [org, id, amount, json({ note, advance: !!b.advance })],
      );
      await log(id, "Payment", amount + " INR " + note);
      await hook("payment.received", id, r);
      return r;
    }
    if (path === "documents") {
      const bytes = Buffer.from(
        z.string().max(4200000).parse(b.data),
        "base64",
      );
      await q("insert into documents(org,lead,body,info) values($1,$2,$3,$4)", [
        org,
        id,
        bytes,
        json({ name: note }),
      ]);
      return { ok: true };
    }
    const type = z
      .enum([
        "Call",
        "Email",
        "DM",
        "WhatsApp",
        "Meeting",
        "Quotation",
        "Project update",
        "Note",
      ])
      .parse(b.type);
    if (type === "Quotation") {
      await add("quotations", id, { note });
      await hook("quotation.sent", id, { note });
      if (l.stage < 8) await save({ stage: 8 }, l);
    }
    if (["Call", "Email", "DM", "WhatsApp", "Meeting"].includes(type))
      await save({ info: { last: day() } }, l);
    return log(id, type, note);
  }
  if (path === "push") {
    const u = new URL(b.endpoint);
    check(
      u.protocol === "https:" &&
        /^(fcm\.googleapis\.com|([a-z0-9-]+\.)*notify\.windows\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com)$/.test(
          u.hostname,
        ) &&
        !u.port &&
        !u.username &&
        !u.password,
    );
    await q(
      "insert into push_subscriptions(org,endpoint,subscriber,info) values($1,$2,$3,$4) on conflict(endpoint) do update set info=excluded.info where push_subscriptions.subscriber=excluded.subscriber",
      [org, u.href, actor, json({ keys: b.keys })],
    );
    return { ok: true };
  }
  check(owner, "Owner required", 403);
  await audit(path);
  if (path === "settings") {
    const s = z
      .object({
        targets: z.array(z.number().int().positive()).length(3),
        prob: z.array(z.number().min(0).max(100)).length(13),
        minutes: z.array(z.enum(["1440", "60", "15", "0"])),
        payments: z.boolean(),
        renewals: z.boolean(),
        templates: z.array(z.string().max(5000)).length(5),
      })
      .parse(b);
    await q(
      "insert into user_settings(org,info) values($1,$2) on conflict(org) do update set info=excluded.info,updated_at=now()",
      [org, json(s)],
    );
    return { ok: true };
  }
  if (path === "tokens") {
    const token = randomBytes(32).toString("base64url");
    check(env.INFINITY_CRM_SERVICE_ID, "Configure service ID");
    await q(
      "update api_tokens set revoked=now() where org=$1 and revoked is null",
      [org],
    );
    if (!b.revoke)
      await q("insert into api_tokens(org,digest,info) values($1,$2,$3)", [
        org,
        hash(token),
        json({ scopes: z.array(z.enum(scopes)).min(1).parse(b.scopes) }),
      ]);
    return b.revoke ? { ok: true } : { token };
  }
  if (path === "import") {
    check(typeof b.file === "string" || b.file === undefined);

    const mode = z.enum(["skip", "merge", "update"]).parse(b.mode),
      list = await rows("leads"),
      before: any = {},
      after: any = {},
      related: any = {},
      errors: any[] = [];
    let skipped = 0,
      created = 0,
      updated = 0;
    for (const [i, item] of z
      .array(z.any())
      .max(2000)
      .parse(b.rows)
      .entries()) {
      const parse = schema.safeParse(item);
      if (!parse.success || item.error) {
        errors.push({ row: i + 2, error: item.error || parse.error?.message });
        continue;
      }
      const matches = list.filter((l) => identity(l, parse.data));
      if (matches.length > 1) {
        errors.push({ row: i + 2, error: "Ambiguous identity" });
        continue;
      }
      const old = matches[0];
      if (old && mode === "skip") {
        skipped++;
        continue;
      }
      if (old && mode === "merge") {
        if (old.info.custom && item.info.custom) {
          item.info.custom = { ...item.info.custom, ...old.info.custom };
        }

        for (const k of Object.keys(item.info))
          if (k !== "custom" && old.info[k] !== undefined && old.info[k] !== "")
            delete item.info[k];
        delete item.stage;
        delete item.value;
        item.name = old.name;
      }
      if (old && old.stage === 10) item.stage = 10;
      if (old && mode === "update" && item.due) {
        const existing = await q(
          "select due from followups where org=$1 and lead=$2 and completed is null",
          [org, old.id],
        );
        if (
          existing.length &&
          !existing.some((e) => +new Date(e.due) === +new Date(item.due))
        ) {
          errors.push({
            row: i + 2,
            error:
              "Existing follow-up differs. Reschedule it first or use merge.",
          });
          continue;
        }
      }
      if (
        old &&
        item.due &&
        (
          await q(
            "select 1 from followups where org=$1 and lead=$2 and due=$3 and completed is null",
            [org, old.id, item.due],
          )
        ).length
      )
        delete item.due;
      await q("savepoint import_row");
      try {
        const r = await save(item, old);
        await q("release savepoint import_row");
        if (!(r.id in before)) before[r.id] = old || null;
        after[r.id] = r.updated_at;
        if (old) {
          updated++;
          list[list.indexOf(old)] = r;
        } else {
          created++;
          list.push(r);
        }
      } catch (e: any) {
        await q("rollback to savepoint import_row");
        errors.push({
          row: i + 2,
          error: e instanceof Fault ? e.message : "Invalid or duplicate row",
        });
      }
    }
    for (const t of [
      "activities",
      "followups",
      "lead_status_history",
      "clients",
      "projects",
      "webhook_events",
    ])
      related[t] = (
        await q("select id from " + t + " where org=$1 and created_at=now()", [
          org,
        ])
      ).map((r) => r.id);
    const summary = { created, updated, skipped, errors, file: b.file };
    await add("csv_imports", null, { ...summary, before, after, related });
    return summary;
  }
  if (path === "rollback") {
    const batch = await one("csv_imports", b.id),
      { before, after, related } = batch.info;
    check(!batch.info.reverted, "Already reverted");
    for (const id in before) {
      const l = await one("leads", id);
      check(
        +new Date(l.updated_at) === +new Date(after[id]),
        "Later edits prevent rollback",
        409,
      );
      for (const t of [
        "activities",
        "followups",
        "meetings",
        "payments",
        "documents",
        "quotations",
      ])
        check(
          !(
            await q(
              "select 1 from " +
                t +
                " where org=$1 and lead=$2 and (created_at>$3 or updated_at>$3) limit 1",
              [org, id, batch.created_at],
            )
          ).length,
          "Later activity prevents rollback",
          409,
        );
    }
    for (const t of [
      "webhook_events",
      "activities",
      "followups",
      "lead_status_history",
      "projects",
      "clients",
    ])
      for (const id of related[t])
        await q("delete from " + t + " where org=$1 and id=$2", [org, id]);
    for (const id in before) {
      const r = before[id];
      if (!r) await q("delete from leads where org=$1 and id=$2", [org, id]);
      else
        await q(
          "update leads set name=$3,value=$4,stage=$5,info=$6,updated_at=$7 where org=$1 and id=$2",
          [org, id, r.name, r.value, r.stage, json(r.info), r.updated_at],
        );
    }
    await q(
      `update csv_imports set info=info||'{"reverted":true}' where org=$1 and id=$2`,
      [org, b.id],
    );
    return { ok: true };
  }
  throw new Fault("Unknown endpoint", 404);
}
