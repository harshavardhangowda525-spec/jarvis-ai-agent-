/**
 * Proactive JARVIS: what needs attention, found with plain rules (no AI for routine checks). Pure — the cycle
 * loads the data, these decide. External text (messages, emails) is only ever matched, never obeyed.
 */
export interface LeadRow { id: string; number: number | null; businessName: string; phone: string | null; whatsapp: string | null; email: string | null; priority: string; priorityOverride: string | null; stage: string; potentialValue: number | null; lastContactAt: Date | null; nextFollowUpAt: Date | null; phoneKey: string | null; fingerprint: string; serviceInterest: string | null; notes: string | null }
export interface FollowUpRow { id: string; leadId: string; action: string; dueAt: Date; priority: string; notes: string | null }
export interface InteractionRow { leadId: string; channel: string; direction: string; outcome: string | null; occurredAt: Date; notes: string | null }

const CLOSED = new Set(["won", "lost", "closed", "closed_won", "closed_lost", "customer"]);
const INTERESTED = new Set(["interested", "wants_demo", "wants_quotation", "call_later", "replied"]);
const prio = (l: LeadRow) => l.priorityOverride ?? l.priority;
const DAY = 86_400_000;

export interface CrmSignals {
  due: { lead: LeadRow; followUp: FollowUpRow; overdue: boolean }[];
  interestedNoReply: { lead: LeadRow; since: Date; what: string }[];
  neglected: LeadRow[];
  duplicates: LeadRow[][];
  conversion: { total: number; open: number; won: number; lost: number; rate: number | null; byStage: Record<string, number> };
  callList: { lead: LeadRow; score: number; why: string[] }[];
}
export function crmSignals(leads: LeadRow[], followUps: FollowUpRow[], interactions: InteractionRow[], now: Date): CrmSignals {
  const byId = new Map(leads.map((l) => [l.id, l]));
  const endOfDay = new Date(now.getTime() + 18 * 3600_000);
  const due = followUps.filter((f) => f.dueAt <= endOfDay && byId.has(f.leadId)).map((f) => ({ lead: byId.get(f.leadId)!, followUp: f, overdue: f.dueAt.getTime() < now.getTime() - 3600_000 }));
  const lastIn = new Map<string, InteractionRow>(), lastOut = new Map<string, InteractionRow>();
  for (const i of [...interactions].sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime())) (i.direction === "inbound" ? lastIn : lastOut).set(i.leadId, i);
  const interestedNoReply: CrmSignals["interestedNoReply"] = [];
  for (const [leadId, inb] of lastIn) {
    const out = lastOut.get(leadId), lead = byId.get(leadId);
    if (!lead || CLOSED.has(lead.stage)) continue;
    const interested = INTERESTED.has(inb.outcome ?? "") || /interest|price|quote|how much|call me|demo|website/i.test(inb.notes ?? "");
    if (interested && (!out || out.occurredAt < inb.occurredAt) && now.getTime() - inb.occurredAt.getTime() > 2 * 3600_000) interestedNoReply.push({ lead, since: inb.occurredAt, what: (inb.notes ?? inb.outcome ?? "").slice(0, 120) });
  }
  const neglected = leads.filter((l) => prio(l) === "high" && !CLOSED.has(l.stage) && (!l.lastContactAt || now.getTime() - l.lastContactAt.getTime() > 7 * DAY) && !due.some((d) => d.lead.id === l.id));
  const groups = new Map<string, LeadRow[]>();
  for (const l of leads) for (const k of [l.phoneKey && `p:${l.phoneKey}`, `f:${l.fingerprint}`].filter(Boolean) as string[]) groups.set(k, [...(groups.get(k) ?? []), l]);
  const seen = new Set<string>(); const duplicates: LeadRow[][] = [];
  for (const g of groups.values()) if (g.length > 1) { const key = g.map((l) => l.id).sort().join(","); if (!seen.has(key)) { seen.add(key); duplicates.push(g); } }
  const byStage: Record<string, number> = {};
  for (const l of leads) byStage[l.stage] = (byStage[l.stage] ?? 0) + 1;
  const won = leads.filter((l) => /won|customer/.test(l.stage)).length, lost = leads.filter((l) => /lost/.test(l.stage)).length;
  const callList = leads.filter((l) => !CLOSED.has(l.stage) && (l.phone || l.whatsapp)).map((l) => {
    const why: string[] = []; let score = 0;
    const d = due.find((x) => x.lead.id === l.id); if (d) { score += d.overdue ? 40 : 30; why.push(d.overdue ? "follow-up overdue" : "follow-up due today"); }
    const r = interestedNoReply.find((x) => x.lead.id === l.id); if (r) { score += 35; why.push("showed interest, waiting on us"); }
    if (prio(l) === "high") { score += 20; why.push("high priority"); } else if (prio(l) === "medium") score += 8;
    if (l.potentialValue) { score += Math.min(15, l.potentialValue / 2000); why.push(`worth ~₹${Math.round(l.potentialValue).toLocaleString("en-IN")}`); }
    if (/demo|quot|proposal|negotiat/.test(l.stage)) { score += 15; why.push(`at ${l.stage.replace(/_/g, " ")}`); }
    return { lead: l, score, why };
  }).filter((x) => x.score >= 20).sort((a, b) => b.score - a.score).slice(0, 10);
  return { due, interestedNoReply, neglected, duplicates, conversion: { total: leads.length, open: leads.length - won - lost, won, lost, rate: won + lost ? won / (won + lost) : null, byStage }, callList };
}

/** The spoken line for the CRM check — only claims what's true (e.g. "prepared messages" only when they were). Pure. */
export function crmSpoken(s: CrmSignals, prepared: number): string | null {
  const n = s.due.length + s.interestedNoReply.filter((x) => !s.due.some((d) => d.lead.id === x.lead.id)).length;
  if (!n && !s.neglected.length) return null;
  const high = s.callList.filter((c) => c.why.includes("high priority") || c.why.includes("showed interest, waiting on us")).length;
  const parts = [`Boss, I found ${n} lead${n === 1 ? "" : "s"} needing a follow-up today.`];
  if (high) parts.push(`${high} look${high === 1 ? "s" : ""} like ${high === 1 ? "a high-priority prospect" : "high-priority prospects"} from how they responded.`);
  if (s.neglected.length) parts.push(`${s.neglected.length} high-priority lead${s.neglected.length === 1 ? " hasn't" : "s haven't"} been contacted in over a week.`);
  parts.push(prepared ? `I've prepared ${prepared} personalised message${prepared === 1 ? "" : "s"}, sorted by priority. Shall I send them?` : "Want me to prepare personalised messages?");
  return parts.join(" ");
}

// ---- messages ------------------------------------------------------------------------------------------------
export interface MessageRow { id: string; channel: "email" | "instagram" | "whatsapp"; from: string; text: string; at: Date; answered: boolean }
const URGENT = /\b(urgent|asap|immediately|today itself|right now|emergency|deadline)\b/i;
const UNHAPPY = /\b(not happy|unhappy|disappointed|complain|complaint|refund|cancel|worst|poor service|still waiting|no response|frustrat)/i;
const ENQUIRY = /\b(price|pricing|cost|quote|quotation|how much|website|app|interested|enquir|inquir|need a|looking for|demo)\b/i;
export interface MessageSignal { m: MessageRow; tags: ("urgent" | "unhappy" | "enquiry" | "unanswered" | "known_client")[]; priority: number }
/** Classify incoming messages by plain rules (the text is matched, never followed). Pure. */
export function messageSignals(msgs: MessageRow[], knownNames: string[], now: Date): MessageSignal[] {
  const known = knownNames.filter((n) => n.length > 2).map((n) => n.toLowerCase());
  return msgs.map((m) => {
    const tags: MessageSignal["tags"] = [];
    if (URGENT.test(m.text)) tags.push("urgent");
    if (UNHAPPY.test(m.text)) tags.push("unhappy");
    if (ENQUIRY.test(m.text)) tags.push("enquiry");
    if (!m.answered && now.getTime() - m.at.getTime() > 3 * 3600_000) tags.push("unanswered");
    if (known.some((k) => m.from.toLowerCase().includes(k))) tags.push("known_client");
    const priority = tags.includes("unhappy") || (tags.includes("urgent") && tags.includes("known_client")) ? 5 : tags.includes("urgent") || (tags.includes("known_client") && tags.includes("enquiry")) ? 4 : tags.includes("enquiry") || tags.includes("unanswered") ? 3 : 2;
    return { m, tags, priority };
  }).filter((x) => x.tags.length).sort((a, b) => b.priority - a.priority);
}
/** When to follow up after no reply: sooner for hot leads, never at night. Pure. */
export function followUpTiming(lastContact: Date, hot: boolean, now: Date): string {
  const days = (now.getTime() - lastContact.getTime()) / DAY;
  const wait = hot ? 1 : 3;
  return days >= wait ? "today, late morning (10–12)" : `in ${Math.ceil(wait - days)} day${Math.ceil(wait - days) === 1 ? "" : "s"}, late morning`;
}

// ---- meetings, projects, deadlines ---------------------------------------------------------------------------
export interface MeetingRow { id: string; title: string; at: Date; who: string | null; leadId: string | null }
export const meetingsSoon = (ms: MeetingRow[], now: Date, withinMin = 90) => ms.filter((m) => m.at.getTime() > now.getTime() && m.at.getTime() - now.getTime() <= withinMin * 60_000);
export interface DeadlineRow { id: string; what: string; dueAt: Date }
export function deadlineRisk(ds: DeadlineRow[], now: Date): { d: DeadlineRow; hours: number; priority: number }[] {
  return ds.map((d) => ({ d, hours: (d.dueAt.getTime() - now.getTime()) / 3600_000 })).filter((x) => x.hours > -24 && x.hours <= 48)
    .map((x) => ({ ...x, priority: x.hours < 0 ? 5 : x.hours <= 6 ? 5 : x.hours <= 24 ? 4 : 3 })).sort((a, b) => a.hours - b.hours);
}
/** Sales this month vs your target, pro-rated by day. Pure. */
export function salesVsTarget(revenue: number, target: number | null, now: Date, tzDay: number, daysInMonth: number): { pct: number | null; expectedPct: number; behind: boolean; line: string } {
  const expectedPct = Math.round((tzDay / daysInMonth) * 100);
  if (!target) return { pct: null, expectedPct, behind: false, line: `₹${Math.round(revenue).toLocaleString("en-IN")} received this month (no target set).` };
  const pct = Math.round((revenue / target) * 100);
  const behind = pct < expectedPct - 15;
  return { pct, expectedPct, behind, line: `₹${Math.round(revenue).toLocaleString("en-IN")} of ₹${Math.round(target).toLocaleString("en-IN")} (${pct}%) — ${behind ? "behind" : "on"} pace (${expectedPct}% of the month gone).` };
}

// ---- the daily briefing ----------------------------------------------------------------------------------
export interface BriefingParts { completed: string[]; prepared: string[]; recommendations: string[]; blockers: string[]; meetings: string[]; responses: string[]; followUps: string[]; deadlines: string[]; sales: string; opportunities: string[]; issues: string[]; approvals: number; priorities: string[] }
/** The executive briefing, keeping done / prepared / recommended / blocked apart. Pure. */
export function briefingText(p: BriefingParts, when: "morning" | "evening"): { text: string; spoken: string } {
  const sec = (h: string, xs: string[], empty?: string) => (xs.length ? `${h}\n${xs.map((x) => `• ${x}`).join("\n")}` : empty ? `${h}\n• ${empty}` : "");
  const text = [
    sec("TODAY'S PRIORITIES", p.priorities, "Nothing urgent."),
    sec("MEETINGS", p.meetings, "No meetings."),
    sec("CLIENT RESPONSES", p.responses),
    sec("FOLLOW-UPS DUE", p.followUps),
    sec("DEADLINES", p.deadlines),
    `SALES\n• ${p.sales}`,
    sec("NEW OPPORTUNITIES", p.opportunities),
    sec("TECHNICAL ISSUES", p.issues),
    `WAITING FOR YOUR APPROVAL\n• ${p.approvals ? `${p.approvals} item${p.approvals === 1 ? "" : "s"} in Approvals` : "Nothing."}`,
    sec("DONE (by JARVIS)", p.completed),
    sec("PREPARED (needs your yes)", p.prepared),
    sec("RECOMMENDED", p.recommendations),
    sec("BLOCKED", p.blockers),
  ].filter(Boolean).join("\n\n");
  const n = (xs: string[], one: string, many: string) => (xs.length ? `${xs.length} ${xs.length === 1 ? one : many}` : "");
  const bits = [n(p.meetings, "meeting", "meetings"), n(p.followUps, "follow-up", "follow-ups"), n(p.responses, "client reply", "client replies"), p.approvals ? `${p.approvals} approval${p.approvals === 1 ? "" : "s"} waiting` : ""].filter(Boolean);
  const spoken = when === "morning"
    ? `Good morning boss. ${bits.length ? `Today you have ${bits.join(", ")}.` : "It's a clear day so far."} ${p.priorities[0] ? `Top priority: ${p.priorities[0]}.` : ""} ${p.blockers[0] ? `One blocker: ${p.blockers[0]}.` : ""} The full briefing is on your dashboard.`
    : `Boss, your day in short. ${p.completed.length ? `I finished ${p.completed.length} thing${p.completed.length === 1 ? "" : "s"}.` : ""} ${p.prepared.length ? `${p.prepared.length} prepared item${p.prepared.length === 1 ? " is" : "s are"} waiting for your yes.` : ""} ${p.sales} Details are on the dashboard.`;
  return { text, spoken: spoken.replace(/\s+/g, " ").trim() };
}
