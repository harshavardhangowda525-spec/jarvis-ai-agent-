import { z } from "zod";
import { randomBytes, randomUUID, createHash } from "node:crypto";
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
  const changes: Record<string, any[]> = {};
  const partial = !bot && !get && b?.returnChanges === true && (resource === "leads" || path === "bulk");
  const track = (table: string, row: any) => {
    if (partial && (table !== "audit_logs" || owner)) (changes[table === "audit_logs" ? "audit" : table] ??= []).unshift(row);
    return row;
  };
  const add = async (t: string, lead: string | null, info: any) =>
    track(t, (
      await q(
        "insert into " + t + "(org,lead,info) values($1,$2,$3) returning *",
        [org, lead, json(info)],
      )
    )[0]);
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
    // One consistent snapshot and one pooler round trip. Only static SQL identifiers.
    const tables = [
      "leads",
      "clients",
      "followups",
      "meetings",
      "quotations",
      "payments",
      "activities",
      "lead_status_history",
      "projects",
    ];
    const parts = tables.map(
      (t) =>
        "coalesce((select json_agg(x order by x.created_at desc) from " +
        t +
        " x where org=$1),'[]') as " +
        t,
    );
    if (path === "state") {
      parts.push(
        "coalesce((select info from user_settings where org=$1),'{}') as settings",
        "coalesce((select json_agg(x) from (select id,lead,info,created_at from documents where org=$1)x),'[]') as documents",
        "coalesce((select json_agg(x) from custom_fields x where org=$1),'[]') as custom_fields",
      );
      if (owner)
        parts.push(
          "coalesce((select json_agg(x) from (select id,created_at,info-'before'-'after'-'related' as info from csv_imports where org=$1 order by created_at desc)x),'[]') as csv_imports",
          "coalesce((select json_agg(x) from (select * from audit_logs where org=$1 order by created_at desc limit 100)x),'[]') as audit",
          "coalesce((select json_agg(x) from (select id,created_at,info-'data' as info from webhook_events where org=$1 order by created_at desc limit 100)x),'[]') as events",
          "coalesce((select json_agg(x) from (select id,created_at,info,revoked from api_tokens where org=$1)x),'[]') as tokens",
        );
    }
    Object.assign(d, (await q("select " + parts.join(","), [org]))[0]);
    if (path === "state" && !bot) {
      if (owner) {
        d.service = env.INFINITY_CRM_SERVICE_ID;
        d.webhook = !!env.WEBHOOK_URL;
      }
      return d;
    }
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
  if (resource === "notes" && key) {
    const a = await one("activities", key);
    check(a.info.type === "Note" && a.lead === b.lead, "Invalid note");
    check(
      +new Date(a.updated_at) === +new Date(b.version),
      "This note changed. Refresh before editing.",
      409,
    );
    const delta =
      b.pinned !== undefined
        ? { pinned: z.boolean().parse(b.pinned) }
        : {
            note: z.string().trim().min(1).max(5000).parse(b.note),
            editedAt: new Date().toISOString(),
          };
    await audit(b.pinned !== undefined ? "note.pin" : "note.edit", a.lead);
    return (
      await q(
        "update activities set info=info||$3::jsonb,updated_at=clock_timestamp() where org=$1 and id=$2 returning *",
        [org, key, json(delta)],
      )
    )[0];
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
    track(t, r);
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
    if (v.info.notes !== prev?.info.notes)
      v.info.noteUpdatedAt = new Date().toISOString();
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
    track("leads", r);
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
  if (resource === "leads") {
    const saved = await save(b, key ? await one("leads", key) : undefined);
    return partial ? { id: saved.id, changes } : saved;
  }
  if (path === "bulk") {
    for (const id of new Set(z.array(z.uuid()).max(500).parse(b.ids)))
      await save({ stage: b.stage, info: b.info }, await one("leads", id));
    return partial ? { ok: true, changes } : { ok: true };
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
        goals:z.object({clients:z.number().int().positive(), revenue:z.number().positive(),start:z.iso.date(),deadline:z.iso.date()}).refine(g=>g.start<=g.deadline,"Deadline must follow start date").optional(),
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
    const mode = z.enum(["skip", "merge", "update"]).parse(b.mode);
    const input = z.array(z.any()).max(2000).parse(b.rows);
    // The organization lock and transaction above cover planning and all bulk writes.
    const list = await rows("leads");
    const paid = new Map(
      (await rows("payments", "lead,sum(amount) as n", "group by lead")).map(
        (p) => [p.lead, Number(p.n)],
      ),
    );
    const pending = new Map<string, Set<number>>();
    function remember(id: string, due: any) {
      if (!pending.has(id)) pending.set(id, new Set());
      pending.get(id)!.add(+new Date(due));
    }
    for (const f of await rows(
      "followups",
      "lead,due",
      "and completed is null",
    ))
      remember(f.lead, f.due);
    const before: Record<string, any> = {},
      after: Record<string, any> = {},
      related: Record<string, string[]> = {};
    const changes = new Map<string, any>(),
      errors: any[] = [];
    const tables = [
      "clients",
      "projects",
      "activities",
      "followups",
      "lead_status_history",
      "webhook_events",
    ] as const;
    const batch: Record<string, any[]> = Object.fromEntries(
      tables.map((t) => [t, []]),
    );
    function enqueue(
      t: (typeof tables)[number],
      lead: string,
      info: any,
      due?: string,
    ) {
      const r = { id: randomUUID(), lead, info, due };
      batch[t].push(r);
      return r;
    }
    function event(type: string, lead: string, data: any) {
      if (env.WEBHOOK_URL) enqueue("webhook_events", lead, { type, data });
    }
    let created = 0,
      updated = 0,
      skipped = 0;
    for (const [i, raw] of input.entries()) {
      const fail = (error: string) => errors.push({ row: i + 2, error });
      const parse = schema.safeParse(raw);
      if (!parse.success || raw.error) {
        fail(String(raw?.error || parse.error?.message));
        continue;
      }
      const item = { ...raw, info: { ...raw.info } };
      const matches = list.filter((l) => identity(l, parse.data));
      if (matches.length > 1) {
        fail("Ambiguous identity");
        continue;
      }
      const old = matches[0];
      if (old && mode === "skip") {
        skipped++;
        continue;
      }
      if (old && mode === "merge") {
        if (old.info.custom && item.info.custom)
          item.info.custom = { ...item.info.custom, ...old.info.custom };
        for (const k of Object.keys(item.info))
          if (k !== "custom" && old.info[k] !== undefined && old.info[k] !== "")
            delete item.info[k];
        delete item.stage;
        delete item.value;
        item.name = old.name;
      }
      if (old?.stage === 10) item.stage = 10;
      const merged = schema.safeParse({
        ...old,
        ...item,
        info: { ...old?.info, ...item.info },
      });
      if (!merged.success) {
        fail(merged.error.message);
        continue;
      }
      const v = merged.data,
        id = old?.id || randomUUID();
      if (old?.info.custom && item.info.custom)
        v.info.custom = { ...old.info.custom, ...item.info.custom };
      v.info.normalized = phone(v.info.phone);
      if (
        old?.stage === 10 &&
        Number(v.info.agreed ?? v.value) < (paid.get(id) || 0)
      ) {
        fail("Agreed value cannot be lower than collected payments");
        continue;
      }
      if (item.due) {
        if (!z.iso.datetime({ offset: true }).safeParse(item.due).success) {
          fail("Invalid follow-up date");
          continue;
        }
        if (pending.get(id)?.has(+new Date(item.due))) delete item.due;
        else if (mode === "update" && pending.has(id)) {
          fail("Existing follow-up differs. Reschedule it first or use merge.");
          continue;
        }
      }
      if (!(id in before)) before[id] = old || null;
      const r = { ...v, id };
      changes.set(id, r);
      if (old) {
        updated++;
        list[list.indexOf(old)] = r;
      } else {
        created++;
        list.push(r);
      }
      if (old?.stage !== v.stage) {
        enqueue("lead_status_history", id, {
          from: old?.stage,
          to: v.stage,
          actor,
        });
        enqueue("activities", id, {
          type: old ? "Stage changed" : "Lead created",
          note: stages[v.stage],
          actor,
          bot,
        });
        if (v.stage === 10) {
          enqueue("clients", id, {});
          enqueue("projects", id, {});
          event("lead.converted", id, { id });
          event("client.created", id, { id });
        }
      }
      if (Number(v.info.progress) === 100 && Number(old?.info.progress) !== 100)
        event("project.completed", id, { id });
      event(old ? "lead.updated" : "lead.created", id, { id, stage: v.stage });
      if (item.due) {
        remember(id, item.due);
        const f = enqueue("followups", id, { note: "Follow-up" }, item.due);
        enqueue("activities", id, {
          type: "Follow-up scheduled",
          note: "Follow-up · " + item.due,
          actor,
          bot,
        });
        event("followup.scheduled", id, { ...f, org });
      }
    }
    const records = [...changes.values()];
    const source =
      "jsonb_to_recordset($2::jsonb) as x(id uuid,name text,stage int,value numeric,info jsonb)";
    for (const update of [true, false]) {
      const part = records.filter((r) => !!before[r.id] === update);
      if (!part.length) continue;
      const saved = await q(
        update
          ? "update leads l set name=x.name,stage=x.stage,value=x.value,info=x.info,updated_at=clock_timestamp() from " +
              source +
              " where l.org=$1 and l.id=x.id returning l.id,l.updated_at"
          : "insert into leads(org,id,name,stage,value,info) select $1,id,name,stage,value,info from " +
              source +
              " returning id,updated_at",
        [org, json(part)],
      );
      check(
        saved.length === part.length,
        "Import conflict. Refresh and retry.",
        409,
      );
      for (const l of saved) after[l.id] = l.updated_at;
    }
    // Use only IDs actually assigned by this import. One batch audit avoids thousands of Realtime refreshes.
    for (const t of tables) {
      related[t] = batch[t].map((r) => r.id);
      if (!batch[t].length) continue;
      const extra =
        t === "followups" ? ",due" : t === "webhook_events" ? ",dedup" : "";
      const value = t === "webhook_events" ? ",id::text" : extra;
      await q(
        "insert into " +
          t +
          "(org,id,lead,info" +
          extra +
          ") select $1,id,lead,info" +
          value +
          " from jsonb_to_recordset($2::jsonb) as x(id uuid,lead uuid,info jsonb,due timestamptz)",
        [org, json(batch[t])],
      );
    }
    const summary = { created, updated, skipped, errors, file: b.file };
    await add("csv_imports", null, { ...summary, before, after, related });
    return summary;
  }
  if (path === "rollback") {
    const batch = await one("csv_imports", b.id),
      { before, after, related } = batch.info;
    check(!batch.info.reverted, "Already reverted");
    const ids = Object.keys(before);
    const idSet = "(select jsonb_array_elements_text($2::jsonb)::uuid)";
    const current = await q(
      "select id,updated_at from leads where org=$1 and id in " + idSet,
      [org, json(ids)],
    );
    check(
      current.length === ids.length &&
        current.every(
          (l) => +new Date(l.updated_at) === +new Date(after[l.id]),
        ),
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
    ]) {
      const newer = await q(
        "select 1 from " +
          t +
          " where org=$1 and lead in " +
          idSet +
          " and greatest(created_at,updated_at)>(select created_at from csv_imports where org=$1 and id=$3) limit 1",
        [org, json(ids), batch.id],
      );
      check(!newer.length, "Later activity prevents rollback", 409);
    }
    for (const t of [
      "webhook_events",
      "activities",
      "followups",
      "lead_status_history",
      "projects",
      "clients",
    ])
      if (related[t]?.length)
        await q("delete from " + t + " where org=$1 and id in " + idSet, [
          org,
          json(related[t]),
        ]);
    await q("delete from leads where org=$1 and id in " + idSet, [
      org,
      json(ids.filter((k) => !before[k])),
    ]);
    await q(
      "update leads l set name=x.name,value=x.value,stage=x.stage,info=x.info,updated_at=x.updated_at from jsonb_to_recordset($2::jsonb) as x(id uuid,name text,value numeric,stage int,info jsonb,updated_at timestamptz) where l.org=$1 and l.id=x.id",
      [org, json(Object.values(before).filter(Boolean))],
    );
    await q(
      `update csv_imports set info=info||'{"reverted":true}' where org=$1 and id=$2`,
      [org, b.id],
    );
    return { ok: true };
  }
  throw new Fault("Unknown endpoint", 404);
}
