import "server-only";
import { asAdmin, resolveProject, PortalError } from "./service";
import { completeWithFallback } from "@/lib/ai/complete";
import { getLiveBrain } from "@/lib/ai/brain";
import { agentConfigs } from "@/lib/ai/agent";
import { buildItems, milestonesFor, pickClient, PROJECT_TYPES, proposalNumber, type ItemAsk, type ProjectType } from "./proposal-rules";

/**
 * JARVIS on the Client Portal, part two:
 * - a proposal for a client, written into the portal as a DRAFT (clients never see drafts — you
 *   review it in the portal and send it yourself). Prices come ONLY from your portal price list
 *   (pricing_services) or a price you said; nothing is invented.
 * - a demo link (e.g. ASTON's preview) published on a client's project, after you said yes.
 */

type Svc = { id: string; category: string; name: string; description: string | null; unit: string | null; min_price: number | null; max_price: number | null; default_price: number | null };
type Client = { id: string; business_name: string; owner_name: string; email: string; phone: string | null; business_category: string | null };

export async function portalPriceList(): Promise<Svc[]> {
  return asAdmin((tx) => tx<Svc[]>`select id, category, name, description, unit, min_price, max_price, default_price from pricing_services where is_active order by category, position`);
}

const SYSTEM = `You write the text of a software/website proposal for Infinity Web & Apps (an Indian web & app studio) to a small-business client.
Return ONLY JSON with these keys: executive_summary, requirements, recommended_solution, objectives, design_requirements, content_requirements, acceptance_criteria, timeline (strings, plain text with \\n\\n between paragraphs; **bold** allowed), features, deliverables, pages_screens, exclusions, assumptions, client_responsibilities (arrays of short strings).
Rules: professional British English; specific to this business; never invent prices, discounts, dates, statistics, client facts or promises not in the brief; do not mention any amount — pricing is shown separately. Timeline as an estimate in working days, "subject to timely content and approvals".`;

type Text = Record<string, string | string[]>;
async function writeText(userId: string, brief: object, timeoutMs = 90_000): Promise<Text | null> {
  const pick = agentConfigs("jarvis", await getLiveBrain(userId).catch(() => null));
  if (!pick.configs.length) return null;
  const out = await completeWithFallback(pick.configs, SYSTEM, JSON.stringify(brief), { maxTokens: 4000, timeoutMs });
  const m = out.match(/\{[\s\S]*\}/);
  try { return m ? (JSON.parse(m[0]) as Text) : null; } catch { return null; }
}
const arr = (v: unknown) => (Array.isArray(v) ? v.map(String).filter(Boolean).slice(0, 40) : []);
const str = (v: unknown) => (typeof v === "string" ? v.slice(0, 8000) : "");

export type DraftAsk = { client: string; title: string; projectType?: ProjectType; brief: string; items?: ItemAsk[]; total?: number | null; validDays?: number; terms?: string; textTimeoutMs?: number };

/** What the proposal would contain (client, priced items, total) — nothing is written. Shown to you for a yes first. */
export async function previewPortalProposal(ask: DraftAsk) {
  const [clients, services] = await Promise.all([
    asAdmin((tx) => tx<Client[]>`select id, business_name, owner_name, email, phone, business_category from client_profiles where archived_at is null and not is_sample order by updated_at desc limit 200`),
    portalPriceList(),
  ]);
  const client = pickClient(ask.client, clients);
  if (!client) throw new PortalError(`I couldn't find "${ask.client}" among your portal clients.${clients.length ? ` Clients: ${clients.slice(0, 10).map((c) => c.business_name).join(", ")}.` : ""} They're not a client in your portal yet — add them in the portal (it needs their email), then I'll put the proposal in.`);
  if (Array.isArray(client)) throw new PortalError(`Which client — ${client.map((c) => c.business_name).join(", ")}?`);
  const priced = buildItems(ask.items ?? [], services, ask.total ?? null, ask.title);
  if (!priced.items.length) throw new PortalError(priced.problem ?? "Tell me the price, or which services from your price list to include — I won't invent prices.");
  const total = priced.items.reduce((sum, i) => sum + i.amount, 0);
  return { client: client.business_name, title: ask.title, items: priced.items, total, milestones: milestonesFor(total), notes: priced.notes };
}

/** Write a proposal into the portal as a draft — only after you approved the preview. Returns its number and total. */
export async function draftPortalProposal(userId: string, ask: DraftAsk) {
  const [clients, services] = await Promise.all([
    asAdmin((tx) => tx<Client[]>`select id, business_name, owner_name, email, phone, business_category from client_profiles where archived_at is null and not is_sample order by updated_at desc limit 200`),
    portalPriceList(),
  ]);
  const client = pickClient(ask.client, clients);
  if (!client) throw new PortalError(`I couldn't find "${ask.client}" among your portal clients.${clients.length ? ` Clients: ${clients.slice(0, 10).map((c) => c.business_name).join(", ")}.` : ""} They're not a client in your portal yet — add them in the portal (it needs their email), then I'll put the proposal in.`);
  if (Array.isArray(client)) throw new PortalError(`Which client — ${client.map((c) => c.business_name).join(", ")}?`);
  const priced = buildItems(ask.items ?? [], services, ask.total ?? null, ask.title);
  if (!priced.items.length) throw new PortalError(priced.problem ?? "Tell me the price, or which services from your price list to include — I won't invent prices.");
  const type: ProjectType = ask.projectType && (PROJECT_TYPES as readonly string[]).includes(ask.projectType) ? ask.projectType : "website";
  const text = (await writeText(userId, { client: client.business_name, owner: client.owner_name, category: client.business_category, title: ask.title, project_type: type, brief: ask.brief, line_items: priced.items.map((i) => i.name) }, ask.textTimeoutMs).catch(() => null)) ?? {};
  const subtotal = priced.items.reduce((s, i) => s + i.amount, 0);
  const valid = new Date(Date.now() + (ask.validDays ?? 14) * 86_400_000).toISOString().slice(0, 10);
  const ms = milestonesFor(subtotal);
  const content = {
    title: ask.title, description: ask.brief.slice(0, 2000), project_type: type, project_id: null, assigned_to: null, valid_until: valid, target_launch_date: null,
    business_category: client.business_category, contact: { name: client.owner_name, email: client.email, phone: client.phone },
    executive_summary: str(text.executive_summary) || ask.brief, requirements: str(text.requirements), recommended_solution: str(text.recommended_solution),
    scope: {
      features: arr(text.features), deliverables: arr(text.deliverables), pages_screens: arr(text.pages_screens), exclusions: arr(text.exclusions), assumptions: arr(text.assumptions),
      client_responsibilities: arr(text.client_responsibilities), objectives: str(text.objectives), design_requirements: str(text.design_requirements),
      content_requirements: str(text.content_requirements), acceptance_criteria: str(text.acceptance_criteria), timeline: str(text.timeline), revisions: 2, milestones: [],
    },
    scope_details: null,
    pricing: { mode: "itemized", addons: [], custom: priced.items.map((i) => ({ name: i.name, quantity: i.quantity, unit_price: i.unitPrice, description: i.note })), package_ids: [] },
    discount: { name: null, type: "none", value: 0, rule_id: null, max_amount: null },
    externals: [], maintenance: null,
    milestones: ms.map(({ amount: _a, ...m }) => m),
    warranty: { days: 30, terms: "Bugs in the delivered scope reported within the warranty period are fixed free of charge. The warranty does not cover new features, changes to approved designs, content updates, problems caused by third-party services, hosting providers or app stores, or changes made by anyone other than Infinity Web & Apps." },
    terms: ask.terms ?? "1. Work begins after the initial advance is received and confirmed.\n2. Timelines are estimates and depend on timely feedback, content and approvals from the client.\n3. Features or changes outside the agreed scope are quoted separately.\n4. Domain, hosting, app store and other third-party fees are billed by their providers unless stated otherwise and may change.\n5. Ownership of the delivered work transfers to the client on receipt of full payment.\n6. This proposal is valid until the date shown.",
  };
  return asAdmin(async (tx, a) => {
    const year = new Date().getFullYear();
    const [c] = await tx<{ value: number }[]>`
      insert into counters (name, year, value) values ('P', ${year}, 1)
      on conflict (name, year) do update set value = counters.value + 1 returning value`;
    const number = proposalNumber(year, c.value);
    const [p] = await tx<{ id: string }[]>`
      insert into proposals (number, client_id, title, project_type, assigned_to, created_by) values (${number}, ${client.id}, ${ask.title.slice(0, 200)}, ${type}, ${a.id}, ${a.id}) returning id`;
    const [v] = await tx<{ id: string }[]>`
      insert into proposal_versions (proposal_id, client_id, version_no, status, currency, content, pricing_mode, custom_amount, subtotal, discount_type, discount_value, discount_amount,
        taxable_amount, tax_label, tax_rate, tax_amount, total, initial_payable, has_tbc_items, milestones, valid_until, created_by)
      values (${p.id}, ${client.id}, 1, 'draft', 'INR', ${tx.json(content as never)}, 'itemized', ${subtotal}, ${subtotal}, 'none', 0, 0,
        ${subtotal}, 'GST', 0, 0, ${subtotal}, ${ms[0]?.amount ?? subtotal}, false, ${tx.json(ms as never)}, ${valid}, ${a.id}) returning id`;
    await tx`insert into proposal_items ${tx(priced.items.map((i, n) => ({
      version_id: v.id, position: n, section: "custom", name: i.name.slice(0, 300), description: i.note, quantity: i.quantity, unit_price: i.unitPrice, amount: i.amount, billing: "one_time", charged: true, included_in_package: false, details: tx.json({ source: i.source } as never),
    })) as never)}`;
    await tx`insert into proposal_events (proposal_id, version_id, actor_id, actor_role, type, data) values (${p.id}, ${v.id}, ${a.id}, 'admin', 'created', ${tx.json({ via: "JARVIS" } as never)})`;
    await tx`insert into audit_logs (actor_id, actor_role, action, entity_type, entity_id, data) values (${a.id}, 'admin', 'proposal.drafted_by_jarvis', 'proposal', ${p.id}, ${tx.json({ number, via: "JARVIS" } as never)})`;
    return { number, proposalId: p.id, client: client.business_name, total: subtotal, items: priced.items, validUntil: valid, notes: priced.notes, status: "draft — not sent; review and send it in the portal" };
  });
}

/** Publish a demo link on a client's project (they see it in the portal and get a notification). */
export async function publishPortalPreview(q: string, url: string, title?: string | null, notes?: string | null) {
  if (!/^https:\/\//i.test(url) || /localhost|127\.0\.0\.1/.test(url)) throw new PortalError("The demo needs a public https link the client can open (not localhost).");
  const p = await resolveProject(q);
  return asAdmin(async (tx, a) => {
    const [n] = await tx<{ v: number }[]>`select coalesce(max(version_no), 0) + 1 v from previews where project_id = ${p.id}`;
    await tx`update previews set status = 'superseded' where project_id = ${p.id} and status = 'ready_for_review'`;
    const [pv] = await tx<{ id: string }[]>`
      insert into previews (project_id, version_no, url, title, notes, status, published_by, published_at)
      values (${p.id}, ${n.v}, ${url}, ${(title || `Demo v${n.v}`).slice(0, 200)}, ${notes?.slice(0, 2000) ?? null}, 'ready_for_review', ${a.id}, now()) returning id`;
    const members = await tx<{ id: string }[]>`
      select u.id from project_members m join users u on u.id = m.user_id where m.project_id = ${p.id} and u.role = 'client' and u.disabled_at is null`;
    if (members.length) await tx`insert into notifications ${tx(members.map((m) => ({ user_id: m.id, project_id: p.id, type: "preview_ready", title: "A new preview is ready for your review", body: title || `Demo v${n.v}`, link: `/portal/${p.id}/preview` })))}`;
    await tx`insert into audit_logs (actor_id, actor_role, action, entity_type, entity_id, project_id, data)
             values (${a.id}, 'admin', 'preview.published_by_jarvis', 'preview', ${pv.id}, ${p.id}, ${tx.json({ url, via: "JARVIS" } as never)})`;
    return { project: p.name, client: p.client, version: n.v, notified: members.length };
  });
}
