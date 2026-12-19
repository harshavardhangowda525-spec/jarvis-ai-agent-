import { day, score, stages, total } from "./model";
type Row = any;
export const shift = (date: string, n: number) =>
  new Date(Date.parse(date) + n * 86400000).toISOString().slice(0, 10);
export const days = (start: string, end: string) =>
  Math.round((Date.parse(end) - Date.parse(start)) / 86400000) + 1;
export const percent = (a: number, b: number) => (b > 0 ? (100 * a) / b : null);
export const formatRate = (v: number | null) =>
  v == null ? "—" : Number(v.toFixed(1)) + "%";
const labelDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
export const shortDate = (s: string) => labelDate.format(new Date(s));
export function weighted(rows: Row[], prob: number[] | undefined) {
  if (
    !rows.length ||
    !rows.every(
      (l) =>
        Number.isFinite(prob?.[l.stage]) &&
        prob![l.stage] >= 0 &&
        prob![l.stage] <= 100,
    )
  )
    return null;
  return rows.reduce((n, l) => n + (Number(l.value) * prob![l.stage]) / 100, 0);
}
const indexes = new WeakMap<object, ReturnType<typeof buildIndex>>();
export function indexData(d: Row) {
  const cached = indexes.get(d);
  if (cached) return cached;
  const index = buildIndex(d);
  indexes.set(d, index);
  return index;
}
function buildIndex(d: Row) {
  const leads: Row[] = d.leads,
    byId = new Map(leads.map((l) => [l.id, l]));
  const date = (x: Row) => ({ ...x, date: day(x.created_at) });
  const rows = (key: string): Row[] => d[key].map(date);
  const payments = rows("payments"),
    clients = rows("clients"),
    meetings = rows("meetings"),
    quotes = rows("quotations"),
    activities = rows("activities"),
    history = rows("lead_status_history");
  const paid = new Map<string, number>();
  for (const p of payments)
    paid.set(p.lead, (paid.get(p.lead) || 0) + Number(p.amount));
  const contracts = clients.flatMap((c) => {
    const l = byId.get(c.lead);
    if (!l) return [];
    const amount = Number(l.info.agreed ?? l.value);
    return [
      {
        ...c,
        amount,
        balance: Math.round((amount - (paid.get(c.lead) || 0)) * 100) / 100,
        service: l.info.service || "Unspecified",
      },
    ];
  });
  const completed = d.followups
    .filter((f: Row) => f.completed)
    .map((f: Row) => ({ ...f, date: day(f.completed) }));
  const pending: Row[] = d.followups
    .filter((f: Row) => !f.completed)
    .sort((a: Row, b: Row) => Date.parse(a.due) - Date.parse(b.due));
  const pipeline = stages
    .slice(0, 10)
    .map((label, i) => ({ label, rows: [] as Row[] }));
  const active = leads.filter((l) => l.stage < 10);
  for (const l of active) pipeline[l.stage].rows.push(l);
  const high = active.filter(
    (l) => l.info.priority === "High" || score(l).n >= 90,
  );
  const source = (key: string) => String(key ?? "").trim() || "Unspecified";
  const tagged = leads.map((l) => ({
    ...date(l),
    source: source(l.info.source),
    service: source(l.info.service),
  }));
  const earliest = [
    tagged,
    contracts,
    payments,
    meetings,
    activities,
    history,
    quotes,
  ].reduce(
    (m, rs) => rs.reduce((v: string, r: Row) => (r.date < v ? r.date : v), m),
    "9999-12-31",
  );
  return {
    byId,
    leads: tagged,
    contracts,
    payments,
    meetings,
    quotes,
    activities,
    history,
    completed,
    pending,
    pipeline,
    active,
    high,
    earliest,
  };
}
type Index = ReturnType<typeof indexData>;
export const metricNames = [
  "Total revenue",
  "Leads acquired",
  "Converted clients",
  "Lead conversion",
  "Collected",
  "Outstanding",
  "Meetings booked",
  "Active pipeline",
];
export function analyze(x: Index, start: string, end: string) {
  const span = days(start, end);
  if (!Number.isFinite(span) || span < 1 || span > 3660)
    throw Error("Choose a period of up to ten years.");
  const previous = shift(start, -span);
  const scope = (from: string, to: string) => {
    const within = (r: Row) => r.date >= from && r.date <= to;
    const leads = x.leads.filter(within),
      sales = x.contracts.filter(within),
      payments = x.payments.filter(within),
      meetings = x.meetings.filter(within);
    const won = new Set(
      x.contracts.filter((r) => r.date <= to).map((r) => r.lead),
    );
    const converted = leads.filter((l) => won.has(l.id));
    const stats = [
      total(sales),
      leads.length,
      sales.length,
      percent(converted.length, leads.length),
      total(payments),
      total(x.contracts, "balance"),
      meetings.length,
      total(x.active, "value"),
    ];
    return { within, leads, sales, payments, meetings, won, converted, stats };
  };
  const cur = scope(start, end),
    prev = scope(previous, shift(start, -1));
  const comparable = x.earliest <= previous;
  const activity = x.activities.filter(cur.within),
    history = x.history.filter(cur.within);
  const logged = (...types: string[]) =>
    activity.filter((r) => types.includes(r.info.type));
  const progress = (...ids: number[]) =>
    history.filter((r) => ids.includes(r.info.to));
  const touched = logged("Call", "Email", "DM", "WhatsApp", "Meeting");
  const positive = progress(4, 5),
    proposals = x.quotes.filter(cur.within);
  const ids = (rs: Row[]) => new Set(rs.map((r) => r.lead));
  const evidence = [
    ids([...touched, ...progress(1, 2, 3)]),
    ids(positive),
    ids([...cur.meetings, ...progress(6)]),
    ids([...proposals, ...progress(8)]),
    cur.won,
  ];
  const funnel = [cur.leads];
  for (const set of evidence)
    funnel.push(funnel[funnel.length - 1].filter((l) => set.has(l.id)));
  const contacts = ["Call", "Email", "DM", "WhatsApp"].map((label) => {
    const events = logged(label),
      set = new Map<string, number>();
    for (const event of events)
      set.set(
        event.lead,
        Math.min(set.get(event.lead) ?? Infinity, Date.parse(event.created_at)),
      );
    const wins = cur.sales.filter(
      (r) => (set.get(r.lead) ?? Infinity) <= Date.parse(r.created_at),
    );
    return { label, events, count: set.size, wins: wins.length };
  });
  const instagram = logged("DM").filter(
    (a) =>
      a.info.channel === "Instagram" ||
      /^\[Instagram\]/i.test(a.info.note || ""),
  );
  const out = [
    contacts[0].events,
    contacts[1].events,
    contacts[2].events,
    x.completed.filter(cur.within) as Row[],
    positive,
    cur.meetings,
  ];
  const groups = (key: "source" | "service") => {
    const map = new Map<
      string,
      {
        label: string;
        leads: Row[];
        wins: number;
        revenue: number;
        collected: number;
        deals: number;
      }
    >();
    function group(l: Row) {
      const label = String(l.info[key] || "").trim() || "Unspecified",
        k = label.toLowerCase();
      if (!map.has(k))
        map.set(k, {
          label,
          leads: [],
          wins: 0,
          revenue: 0,
          collected: 0,
          deals: 0,
        });
      return map.get(k)!;
    }
    for (const l of cur.leads) {
      const g = group(l);
      g.leads.push(l);
      if (cur.won.has(l.id)) g.wins++;
    }
    for (const r of cur.sales) {
      const g = group(x.byId.get(r.lead));
      g.revenue += r.amount;
      g.deals++;
    }
    for (const r of cur.payments) {
      const l = x.byId.get(r.lead);
      if (l) group(l).collected += Number(r.amount);
    }
    return Array.from(map.values()).sort(
      (a, b) =>
        b.revenue - a.revenue ||
        b.wins - a.wins ||
        b.leads.length - a.leads.length,
    );
  };
  const duration = cur.sales
    .map(
      (r) =>
        Date.parse(r.created_at) - Date.parse(x.byId.get(r.lead).created_at),
    )
    .filter((v) => v >= 0);
  const avgDays = duration.length
    ? duration.reduce((a, b) => a + b, 0) / 86400000 / duration.length
    : null;
  const daily = Array.from({ length: span }, (_, i) => ({
    date: shift(start, i),
    values: Array(15).fill(0) as number[],
  }));
  function bin(rows: Row[], k: number, amount?: string, from = start) {
    for (const r of rows) {
      const item = daily[days(from, r.date) - 1];
      if (item) item.values[k] += amount ? Number(r[amount]) : 1;
    }
  }
  bin(cur.sales, 0, "amount");
  bin(cur.leads, 1);
  bin(cur.sales, 2);
  bin(cur.converted, 3);
  bin(cur.payments, 4, "amount");
  bin(cur.sales, 5, "balance");
  bin(cur.meetings, 6);
  bin(prev.payments, 14, "amount", previous);
  bin(prev.sales, 7, "amount", previous);
  out.forEach((rs, i) => bin(rs, i + 8));
  return {
    cur,
    prev,
    comparable,
    funnel,
    contacts,
    out,
    instagram,
    daily,
    avgDays,
    services: groups("service"),
    sources: groups("source"),
    proposals,
  };
}
export type Analysis = ReturnType<typeof analyze>;
export function series(a: Analysis, unit: string) {
  const map = new Map<string, number[]>();
  a.daily.forEach(({ date, values }, i) => {
    const key =
      unit === "Monthly"
        ? date.slice(0, 7)
        : unit === "Weekly"
          ? a.daily[i - (i % 7)].date
          : date;
    if (!map.has(key)) map.set(key, Array(15).fill(0));
    const row = map.get(key)!;
    values.forEach((v, k) => (row[k] += v));
  });
  return Array.from(map, ([date, values]) => ({ date, values }));
}
