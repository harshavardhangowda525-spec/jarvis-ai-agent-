/**
 * The orb's pop-ups: after JARVIS does something on the laptop, a card for that job comes up beside
 * the orb (Meet scheduled, WhatsApp, CRM, Quotation, Gmail, Payments…). Built from the tool's own
 * result — only what it actually did. Pure (tested).
 */
export interface Popup { kind: string; head: string; accent: string; title?: string; rows?: { k: string; v: string }[]; items?: string[] }

type Obj = Record<string, unknown>;
const o = (x: unknown): Obj => (x && typeof x === "object" && !Array.isArray(x) ? (x as Obj) : {});
const str = (x: unknown, max = 120): string => {
  if (x === null || x === undefined) return "";
  const s = typeof x === "string" ? x : typeof x === "number" || typeof x === "boolean" ? String(x) : "";
  return s.replace(/\s+/g, " ").trim().slice(0, max);
};
const rows = (...r: [string, unknown][]) => r.map(([k, v]) => ({ k, v: str(v) })).filter((x) => x.v);
const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const when = (iso: unknown, tz: string) => {
  const d = new Date(String(iso ?? ""));
  return isNaN(d.getTime()) ? "" : d.toLocaleString("en-IN", { timeZone: tz, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
};
/** The interesting bits of one CRM row, whatever its columns are called. */
const rowLine = (r: Obj) => {
  const pick = (re: RegExp) => { const k = Object.keys(r).find((c) => re.test(c)); return k ? str(r[k], 60) : ""; };
  return [pick(/^(name|full_?name|business_?name|company|title|lead_?name|contact_?name)$/i), pick(/stage|status/i), pick(/follow.?up|next.?(date|action)|due/i)].filter(Boolean).join(" · ");
};

const ACC = { meet: "#34d399", whatsapp: "#25d366", crm: "#67e8f9", quote: "#a78bfa", gmail: "#f87171", pay: "#fbbf24", calls: "#60a5fa" };

export function popupFor(name: string, input: unknown, data: unknown, tz = "Asia/Kolkata"): Popup | null {
  const i = o(input), d = o(data);
  switch (name) {
    case "google_calendar":
      if (i.action !== "create") return null;
      return { kind: "meet", head: d.meet ? "MEET SCHEDULED" : "EVENT SCHEDULED", accent: ACC.meet, title: str(d.title ?? i.title),
        rows: rows(["When", when(i.start, tz) || i.start], ["Invited", list(d.invited).map((x) => str(x)).join(", ")], ["Meet", d.meet]),
        items: d.meet ? ["Opens on this laptop 2 min before it starts"] : undefined };
    case "whatsapp_send":
      return { kind: "whatsapp", head: "WHATSAPP", accent: ACC.whatsapp, title: str(i.name) || `+${str(d.to)}`, rows: rows(["Message", str(i.text, 200)], ["Status", d.note]) };
    case "whatsapp_inbox":
      return { kind: "whatsapp", head: "WHATSAPP · NEW", accent: ACC.whatsapp, title: d.loggedIn === false ? "WhatsApp isn't linked" : `${list(d.inbox).length} unread chats`,
        items: list(d.inbox).slice(0, 5).map((m) => `${str(o(m).chat, 30)}: ${str(o(m).text, 70)}`) };
    case "whatsapp_connect":
      return { kind: "whatsapp", head: "WHATSAPP", accent: ACC.whatsapp, title: "Scan the QR to link", items: ["Phone → WhatsApp → Settings → Linked devices → Link a device"] };
    case "compass": case "compass_crm": case "crm_leads": case "crm_update": case "crm_add": case "robin_leads": case "robin_lead": case "robin_update_stage": case "robin_followups": case "robin_schedule_followup": case "robin_note": {
      const action = str(i.action) || name.replace(/^(crm|robin)_/, "").replace(/_/g, " ");
      const many = list(d.rows ?? d.followUps ?? d.leads ?? d.followups ?? (Array.isArray(data) ? data : null));
      const one = o(d.added ? list(d.added)[0] ?? d.added : d.after ? list(d.after)[0] : d.lead ?? d.row ?? (many.length ? null : d));
      return { kind: "crm", head: /compass/.test(name) ? "COMPASS CRM" : "CRM", accent: ACC.crm,
        title: action === "add" ? "Added" : action === "update" ? "Updated" : action === "delete" ? "Deleted" : many.length ? `${many.length} ${/follow/i.test(action + name) ? "follow-ups" : "records"}` : action,
        items: many.length ? many.slice(0, 6).map((r) => rowLine(o(r))).filter(Boolean) : [rowLine(one)].filter(Boolean),
        rows: action === "update" || action === "add" ? rows(...(Object.entries(o(i.values)).slice(0, 4) as [string, unknown][])) : undefined };
    }
    case "quotation_whatsapp":
      return { kind: "whatsapp", head: "WHATSAPP · QUOTATION", accent: ACC.whatsapp, title: `${str(d.quotation)} → ${str(d.lead)}`, rows: rows(["To", d.to], ["Total", d.total]), items: [str(d.note, 100)].filter(Boolean) };
    case "quotation_prepare":
    case "robin_prepare_quotation":
      return { kind: "quote", head: "QUOTATION · DRAFT", accent: ACC.quote, title: `${str(d.number)} · ${str(d.lead)}`, rows: rows(["Total", d.total], ["Status", d.status]), items: list(d.items).slice(0, 5).map((x) => str(x, 80)) };
    case "robin_quotation_decision":
      return { kind: "quote", head: "QUOTATION", accent: ACC.quote, title: `${str(d.quotation)} · ${str(d.lead)}`, rows: rows(["Decision", d.status], ["Total", d.total]) };
    case "gmail":
      if (i.action === "send") return { kind: "gmail", head: "GMAIL · SENT", accent: ACC.gmail, title: str(d.to ?? i.to), rows: rows(["Subject", i.subject]) };
      if (i.action === "list" || i.action === "search") {
        const msgs = list(d.messages ?? data);
        return { kind: "gmail", head: "GMAIL", accent: ACC.gmail, title: `${msgs.length} emails`, items: msgs.slice(0, 5).map((m) => `${str(o(m).from, 28)}: ${str(o(m).subject, 60)}`) };
      }
      return null;
    case "razorpay_payment_link":
      return { kind: "pay", head: "PAYMENT LINK", accent: ACC.pay, title: str(d.url, 80), rows: rows(["Amount", i.amount ? `₹${Number(i.amount).toLocaleString("en-IN")}` : ""], ["For", i.description ?? i.customer_name]) };
    case "razorpay_summary":
      return { kind: "pay", head: "PAYMENTS", accent: ACC.pay, title: "Razorpay", rows: Object.entries(d).filter(([, v]) => typeof v === "string" || typeof v === "number").slice(0, 5).map(([k, v]) => ({ k: k.replace(/_/g, " "), v: str(v) })) };
    case "call_business": case "call_me":
      return { kind: "calls", head: "CALLING", accent: ACC.calls, title: str(d.calling ?? i.name ?? "you"), rows: rows(["Number", d.number], ["About", str(i.purpose ?? i.about, 140)]) };
    default:
      return null;
  }
}

/** "Summarise that call": the reply as a Call-summary pop-up (the bullet lines become its to-dos). Pure. */
export function summaryPopup(command: string, reply: string): Popup | null {
  if (!/\b(summar(y|ise|ize)|recap|what did we (just )?(discuss|talk)|what do i (have to|need to) do)\b/i.test(command)) return null;
  const lines = reply.split(/\n+/).map((l) => l.trim());
  const items = lines.filter((l) => /^([-*•]|\d+[.)])\s+/.test(l)).map((l) => l.replace(/^([-*•]|\d+[.)])\s+/, "").replace(/\*\*/g, "").slice(0, 110)).slice(0, 7);
  return { kind: "summary", head: "CALL SUMMARY", accent: "#67e8f9", title: lines.find((l) => l && !/^([-*•]|\d+[.)])\s/.test(l))?.replace(/\*\*/g, "").slice(0, 140) || "Summary", items };
}
