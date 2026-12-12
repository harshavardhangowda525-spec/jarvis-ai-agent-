import "server-only";
import { asAdmin, resolveProject, PortalError } from "./service";

/**
 * JARVIS on the Client Portal, part three — when you ask:
 * - milestones added to a client's project (the client sees them on their project page);
 * - a bill (invoice) for a project: shown to you first, issued only after your yes, the client notified.
 * Amounts come only from what you said or from the project's proposal payment schedule — never invented.
 */

export type MilestoneAsk = { title: string; description?: string | null; due_date?: string | null; weight?: number | null };

export async function addPortalMilestones(q: string, list: MilestoneAsk[]) {
  const items = list.map((m) => ({ ...m, title: m.title.trim().slice(0, 200) })).filter((m) => m.title);
  if (!items.length) throw new PortalError("Which milestones should I add?");
  const p = await resolveProject(q);
  return asAdmin(async (tx, a) => {
    const [{ max }] = await tx<{ max: number | null }[]>`select max(position) as max from milestones where project_id = ${p.id}`;
    const start = (max ?? -1) + 1;
    const rows = await tx<{ id: string; title: string }[]>`insert into milestones ${tx(items.map((m, n) => ({
      project_id: p.id, position: start + n, title: m.title, description: m.description?.slice(0, 2000) ?? null, status: "not_started",
      weight: Math.min(1000, Math.max(0, m.weight ?? 1)), due_date: m.due_date && /^\d{4}-\d{2}-\d{2}$/.test(m.due_date) ? m.due_date : null,
    })) as never)} returning id, title`;
    await tx`insert into audit_logs (actor_id, actor_role, action, entity_type, entity_id, project_id, data)
             values (${a.id}, 'admin', 'milestones.added_by_jarvis', 'project', ${p.id}, ${p.id}, ${tx.json({ via: "JARVIS", titles: rows.map((r) => r.title) } as never)})`;
    return { project: p.name, client: p.client, added: rows.map((r) => r.title) };
  });
}

export type BillAsk = { project: string; title?: string | null; amount?: number | null; milestone?: string | null; due_days?: number | null; description?: string | null };
type Plan = { projectId: string; project: string; client: string; title: string; label: string | null; amount: number; due: string; description: string | null; versionId: string | null };

const today = () => new Date().toISOString().slice(0, 10);
const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Work out the bill (nothing written): the amount you said, or the named milestone of the project's proposal schedule. */
export async function planPortalBill(ask: BillAsk): Promise<Plan> {
  const p = await resolveProject(ask.project);
  return asAdmin(async (tx) => {
    let amount = ask.amount && ask.amount > 0 ? Math.round(ask.amount * 100) / 100 : null;
    let label: string | null = null, versionId: string | null = null;
    if (ask.milestone) {
      const [{ client_id: clientId }] = await tx<{ client_id: string }[]>`select client_id from projects where id = ${p.id}`;
      const [v] = await tx<{ id: string; total: number; milestones: { label?: string; name?: string; value?: number; percent?: number; amount?: number }[] | null }[]>`
        select v.id, v.total, v.milestones from proposal_versions v join proposals pr on pr.id = v.proposal_id
        where pr.client_id = ${clientId} and v.status <> 'draft' order by v.created_at desc limit 1`;
      const fallback = v ? null : (await tx<{ id: string; total: number; milestones: { label?: string; name?: string; value?: number; percent?: number; amount?: number }[] | null }[]>`
        select v.id, v.total, v.milestones from proposal_versions v join proposals pr on pr.id = v.proposal_id where pr.client_id = ${clientId} order by v.created_at desc limit 1`)[0];
      const ver = v ?? fallback;
      if (!ver) throw new PortalError(`${p.client} has no proposal with a payment schedule — tell me the amount.`);
      const ms = Array.isArray(ver.milestones) ? ver.milestones : [];
      const w = norm(ask.milestone);
      const hit = ms.find((m) => norm(String(m.label ?? m.name ?? "")) === w) ?? ms.find((m) => norm(String(m.label ?? m.name ?? "")).includes(w) || w.split(" ").every((t) => norm(String(m.label ?? m.name ?? "")).includes(t)));
      if (!hit) throw new PortalError(`The proposal's schedule has: ${ms.map((m) => `${m.label ?? m.name} (${m.value ?? m.percent}%)`).join(", ") || "no milestones"}. Which one?`);
      const pct = Number(hit.value ?? hit.percent ?? 0);
      if (!amount) amount = Number(hit.amount) > 0 ? Number(hit.amount) : Math.round(Number(ver.total) * pct) / 100;
      label = String(hit.label ?? hit.name);
      versionId = ver.id;
    }
    if (!amount || amount <= 0) throw new PortalError("How much is the bill for? (Or name the payment milestone from the proposal.)");
    const title = (ask.title?.trim() || (label ? `${label} — ${p.name}` : `Invoice — ${p.name}`)).slice(0, 200);
    return { projectId: p.id, project: p.name, client: p.client, title, label, amount, due: inDays(Math.min(90, Math.max(0, ask.due_days ?? 7))), description: ask.description?.slice(0, 2000) ?? null, versionId };
  });
}

/** Issue the bill on the portal (after your yes): numbered like the portal's own, the client notified. */
export async function issuePortalBill(plan: Plan) {
  return asAdmin(async (tx, a) => {
    const year = new Date().getFullYear();
    const [c] = await tx<{ value: number }[]>`
      insert into counters (name, year, value) values ('INV', ${year}, 1)
      on conflict (name, year) do update set value = counters.value + 1 returning value`;
    const number = `IWA-INV-${year}-${String(c.value).padStart(4, "0")}`;
    const [inv] = await tx<{ id: string }[]>`
      insert into invoices (project_id, number, title, description, payment_term_label, amount, currency, status, issue_date, due_date, issued_at, created_by, proposal_version_id, kind)
      values (${plan.projectId}, ${number}, ${plan.title}, ${plan.description}, ${plan.label}, ${plan.amount}, 'INR', 'issued', ${today()}, ${plan.due}, now(), ${a.id}, ${plan.versionId}, 'project')
      returning id`;
    const members = await tx<{ id: string }[]>`
      select u.id from project_members m join users u on u.id = m.user_id where m.project_id = ${plan.projectId} and u.role = 'client' and u.disabled_at is null`;
    if (members.length) {
      await tx`insert into notifications ${tx(members.map((m) => ({ user_id: m.id, project_id: plan.projectId, type: "invoice_issued", title: `New invoice ${number}`, body: `${plan.title} — ₹${plan.amount.toLocaleString("en-IN")}, due ${plan.due}`, link: `/portal/${plan.projectId}/payments` })) as never)}`;
    }
    await tx`insert into audit_logs (actor_id, actor_role, action, entity_type, entity_id, project_id, data)
             values (${a.id}, 'admin', 'invoice.issued_by_jarvis', 'invoice', ${inv.id}, ${plan.projectId}, ${tx.json({ number, amount: plan.amount, via: "JARVIS" } as never)})`;
    return { number, notified: members.length };
  });
}
