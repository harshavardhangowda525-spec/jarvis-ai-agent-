import { score, day, phone, stages } from "./model";
export const norm = (s: unknown) =>
  String(s ?? "")
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
export type Note = {
  id: string;
  label: string;
  text: string;
  at?: string;
  editable?: boolean;
  version?: string;
  pinned?: boolean;
};
const isNote =
  /(note|remark|message|comment|history|conversation|description|feedback|call.?summary|memo|discussion|observation|response|brief|interaction|communication|reason|follow.?up.?detail)/i;
const contact = new Set(["Call", "Email", "DM", "Meeting", "WhatsApp"]);
function group(rows: any[]) {
  const m = new Map<string, any[]>();
  for (const r of rows) {
    if (!m.has(r.lead)) m.set(r.lead, []);
    m.get(r.lead)!.push(r);
  }
  return m;
}
function readable(v: any): string {
  if (v == null) return "";
  if (typeof v === "object")
    return Object.entries(v)
      .map(([k, val]) => k + ": " + readable(val))
      .join("\n");
  return String(v).trim();
}
export function buildDirectory(d: any) {
  const activity = group(d.activities),
    followups = group(d.followups),
    clients = group(d.clients),
    extra = group(d.custom_fields || []);
  return d.leads.map((lead: any) => {
    const id = lead.id,
      info = lead.info || {},
      custom = info.custom || {};
    const events = activity.get(id) || [],
      reminders = followups.get(id) || [];
    const pending = reminders
      .filter((f) => !f.completed)
      .sort((a, b) => Date.parse(a.due) - Date.parse(b.due));
    const notes: Note[] = [];
    function field(key: string, label: string, val: any, at?: string) {
      const text = readable(val);
      if (text) notes.push({ id: key, label, text, at });
    }
    field(
      "notes",
      "Lead notes",
      info.notes,
      info.noteUpdatedAt || lead.created_at,
    );
    field("history", "Communication history", info.history, lead.created_at);
    for (const [k, v] of Object.entries(info))
      if (
        !["notes", "history", "noteUpdatedAt", "pinnedNote"].includes(k) &&
        isNote.test(k)
      )
        field("field:" + k, k, v, lead.created_at);
    for (const [k, v] of Object.entries(custom))
      if (isNote.test(k)) field("custom:" + k, k, v, lead.created_at);
    for (const row of [...(clients.get(id) || []), ...(extra.get(id) || [])]) {
      for (const [k, v] of Object.entries(row.info || {}))
        if (isNote.test(k)) field(row.id + k, k, v, row.created_at);
      if (isNote.test(row.info?.name || row.info?.label || ""))
        field(
          row.id,
          row.info.name || row.info.label,
          row.info.value,
          row.created_at,
        );
    }
    for (const a of events) {
      const type = a.info?.type || "Activity",
        text = readable(a.info?.note);
      if (
        !text ||
        [
          "Lead created",
          "Stage changed",
          "Rescheduled",
          "Completed",
          "Follow-up scheduled",
          "Meeting scheduled",
        ].includes(type)
      )
        continue;
      notes.push({
        id: a.id,
        text,
        label: type,
        at: a.info.editedAt || a.created_at,
        version: a.updated_at,
        editable: type === "Note",
        pinned: a.info.pinned === true,
      });
    }
    for (const f of reminders)
      if (f.info?.note !== "Follow-up")
        field("follow:" + f.id, "Follow-up", f.info?.note, f.created_at);
    for (const m of events.filter((a) => a.info?.type === "Meeting scheduled"))
      field(m.id, "Meeting", m.info.note?.split(" · ")[0], m.created_at);
    notes.sort((a, b) => Date.parse(b.at || "") - Date.parse(a.at || ""));
    const latest = notes[0]?.text || "";
    notes.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned));
    const location = readable(
      info.location ||
        info.area ||
        Object.entries(custom).find(([k]) =>
          /^(area|location|locality|city|neighbou?rhood)$/i.test(k.trim()),
        )?.[1] ||
        info.address,
    );
    const category = readable(info.category || custom.Industry || custom.Niche);
    const search = norm(
      [
        lead.name,
        lead.id,
        stages[lead.stage],
        ...Object.values(info).filter((v) => typeof v === "string"),
        ...Object.values(custom).map(readable),
        ...notes.map((n) => n.text),
        phone(info.phone),
        phone(info.whatsapp),
      ].join(" "),
    );
    return {
      lead,
      events,
      notes,
      pending,
      latest,
      location,
      category,
      search,
      points: score(lead).n,
      contacted: !!info.last || events.some((a) => contact.has(a.info?.type)),
    };
  }) as Entry[];
}
export type Entry = {
  lead: any;
  events: any[];
  notes: Note[];
  pending: any[];
  latest: string;
  location: string;
  category: string;
  search: string;
  points: number;
  contacted: boolean;
};
export const blank = {
  query: "",
  stage: "",
  category: "",
  location: "",
  follow: "",
  priority: "",
  source: "",
  tag: "",
  notes: "",
  sort: "Newest",
  view: "All leads",
};
export function matching(data: Entry[], f: typeof blank, now = Date.now()) {
  const today = day(now),
    tomorrow = day(now + 86400000);
  const words = norm(f.query).split(" ").filter(Boolean);
  const queryDigits = /^[+()\d .-]+$/.test(f.query) ? phone(f.query) : "";
  const rows = data.filter((r) => {
    const { lead: l, pending: p } = r,
      i = l.info;
    if (f.stage !== "" && l.stage !== Number(f.stage)) return false;
    if (f.category && norm(r.category) !== norm(f.category)) return false;
    if (
      f.location &&
      !norm(r.location + " " + (i.address || "")).includes(norm(f.location))
    )
      return false;
    if (f.source && norm(i.source) !== norm(f.source)) return false;
    if (f.tag && !norm(i.tags).includes(norm(f.tag))) return false;
    if (f.priority && norm(i.priority) !== norm(f.priority)) return false;
    if (
      (f.notes === "With notes" && !r.notes.length) ||
      (f.notes === "No notes" && r.notes.length)
    )
      return false;
    if (
      f.view === "High priority" &&
      r.points < 90 &&
      norm(i.priority) !== "high"
    )
      return false;
    if (f.view === "Uncontacted" && (r.contacted || l.stage !== 0))
      return false;
    if (f.view === "Hot" && r.points < 75) return false;
    const when = (v: string) =>
      v === "Due today"
        ? p.some((a) => day(a.due) === today)
        : v === "Tomorrow"
          ? p.some((a) => day(a.due) === tomorrow)
          : v === "Overdue"
            ? p.some((a) => Date.parse(a.due) < now)
            : v === "Upcoming"
              ? p.some((a) => Date.parse(a.due) > now)
              : v === "None"
                ? !p.length
                : true;
    if (!when(f.view) || !when(f.follow)) return false;
    return (
      words.every((w) => r.search.includes(w)) ||
      !!(
        queryDigits &&
        [i.phone, i.whatsapp].some((val) => phone(val).includes(queryDigits))
      )
    );
  });
  const time = (r: Entry) =>
    r.pending.length ? Date.parse(r.pending[0].due) : Infinity;
  if (f.sort !== "Newest")
    rows.sort((a, b) =>
      f.sort === "Name"
        ? a.lead.name.localeCompare(b.lead.name)
        : f.sort === "Score"
          ? b.points - a.points
          : f.sort === "Value"
            ? b.lead.value - a.lead.value
            : f.sort === "Latest note"
              ? Date.parse(
                  b.notes.find((n) => n.text === b.latest)?.at || "1970",
                ) -
                Date.parse(
                  a.notes.find((n) => n.text === a.latest)?.at || "1970",
                )
              : time(a) - time(b),
    );
  return rows;
}
