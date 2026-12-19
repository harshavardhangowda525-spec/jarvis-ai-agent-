import { Overview } from "./overview";
import { useMemo, useState, useEffect, useRef } from "react";
import {
  Plus,
  CalendarDays,
  Download,
  ArrowUpRight,
  X,
  ChevronRight,
  Settings2,
  ArrowRight,
} from "lucide-react";
import { motion } from "framer-motion";
import { day, display, money, total, stages } from "../lib/model";
import {
  analyze,
  days,
  shift,
  series,
  indexData,
  weighted,
  formatRate,
  metricNames,
  percent,
  shortDate,
} from "../lib/analytics";
import { csv } from "../lib/csv";
import { download } from "./widgets";
import { Spark, Trend } from "./trends";
type Row = any;
const tabs = ["Overview", "Sales", "Outreach", "Services", "Goals"];
const steps = [
  "Leads acquired",
  "Contact logged",
  "Interested",
  "Meeting booked",
  "Proposal sent",
  "Converted",
];
const labels = [
  "Calls",
  "Emails",
  "DMs",
  "Completed follow-ups",
  "Interest milestones",
  "Meetings booked",
];
const fmt = (n: number | null, i: number) =>
  n == null
    ? "—"
    : i === 3
      ? formatRate(n)
      : [0, 4, 5, 7].includes(i)
        ? money(n)
        : n.toLocaleString("en-IN");
const definitions = [
  "Current agreed value of contracts won in range",
  "Lead records created in range",
  "Conversions recorded in range",
  "Share of leads acquired in range converted by its end",
  "Payments received in range",
  "Unpaid balance of all current clients",
  "Meetings created in range",
  "Estimated value of all open leads now",
];
function Drill({ view, close, open }: any) {
  const ref = useRef<HTMLDialogElement>(null),
    [limit, L] = useState(40);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      className="drill"
      ref={ref}
      aria-label={view.label}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div>
        <div className="phead">
          <h2>
            {view.label} · {view.rows.length}
          </h2>
          <button aria-label="Close records" onClick={close}>
            <X />
          </button>
        </div>
        {view.rows.length ? (
          <button
            onClick={() =>
              download(
                "records.csv",
                csv(
                  view.rows.map((l: Row) => ({
                    Business: l.name,
                    Stage: stages[l.stage],
                    Value: l.value,
                  })),
                ),
              )
            }
          >
            <Download />
            <span>Export</span> records
          </button>
        ) : (
          <p>No matching leads.</p>
        )}
        {view.rows.slice(0, limit).map((l: Row) => (
          <button
            className="pline"
            key={l.id}
            onClick={() => {
              close();
              open(l.id);
            }}
          >
            <b>{l.name}</b>
            <small>{stages[l.stage]}</small>
            <ChevronRight />
          </button>
        ))}
        {limit < view.rows.length && (
          <button onClick={() => L(limit + 40)}>Show more</button>
        )}
      </div>
    </dialog>
  );
}
export default function Analytics({ d, open, go }: any) {
  const [tab, T] = useState("Overview"),
    [range, R] = useState("month"),
    [now, N] = useState(Date.now),
    [view, V] = useState<any>();
  useEffect(() => {
    const t = setInterval(() => N(Date.now()), 60000);
    return () => clearInterval(t);
  }, []);
  const today = day(now),
    [from, F] = useState(shift(today, -29)),
    [to, E] = useState(today);
  const custom = range === "custom",
    start = custom
      ? from
      : range === "month"
        ? today.slice(0, 7) + "-01"
        : shift(today, 1 - Number(range)),
    end = custom ? to : today;
  const valid =
    !!start &&
    !!end &&
    start <= end &&
    end <= today &&
    start >= "1900-01-01" &&
    days(start, end) <= 3660;
  const x = useMemo(() => indexData(d), [d]);
  const a = useMemo(
    () => (valid ? analyze(x, start, end) : null),
    [x, start, end, valid],
  );
  const settings = d.settings || {},
    prob = settings.prob;
  if (!a)
    return (
      <div className="precision">
        {heading()}
        <p role="alert">
          Choose an ordered range of up to ten years ending today or earlier.
        </p>
      </div>
    );
  const { cur, prev } = a;
  const inspect = (label: string, rows: Row[]) => V({ label, rows });
  const linked = (rows: Row[]) =>
    Array.from(new Set(rows.map((r) => r.lead)))
      .map((id) => x.byId.get(id))
      .filter(Boolean);
  const records = [
    linked(cur.sales),
    cur.leads,
    linked(cur.sales),
    cur.converted,
    linked(cur.payments),
    linked(x.contracts.filter((c) => c.balance > 0)),
    linked(cur.meetings),
    x.active,
  ];
  function heading() {
    return (
      <div className="phead top">
        <h1>Business overview</h1>
        <select
          className="sectionChoice"
          aria-label="Analytics section"
          value={tab}
          onChange={(e) => T(e.target.value)}
        >
          {tabs.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <div className="range">
          <label>
            <select
              aria-label="Date range"
              value={range}
              onChange={(e) => R(e.target.value)}
            >
              <option value="month">
                {new Date(today).toLocaleDateString("en-GB", {
                  month: "long",
                  year: "numeric",
                })}
              </option>
              <option value="1">Today</option>
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
              <option value="90">Last 90 days</option>
              <option value="365">Last 365 days</option>
              <option value="custom">Custom dates</option>
            </select>
          </label>
          {custom && (
            <>
              <input
                type="date"
                aria-label="Start date"
                max={today}
                value={from}
                onChange={(e) => F(e.target.value)}
              />
              <input
                type="date"
                aria-label="End date"
                max={today}
                value={to}
                onChange={(e) => E(e.target.value)}
              />
            </>
          )}
          <button
            aria-label="Export analytics"
            disabled={!a}
            onClick={() => {
              if (!a) return;
              const body: any[] = [];
              const add = (group: string, label: string, value: any) =>
                body.push({
                  Group: group,
                  Metric: label,
                  Value: value ?? "Unavailable",
                });
              metricNames.forEach((k, i) =>
                add(
                  [5, 7].includes(i) ? "Current" : start + " to " + end,
                  k,
                  cur.stats[i],
                ),
              );
              a.funnel.forEach((rs, i) => add("Funnel", steps[i], rs.length));
              a.out.forEach((rs, i) => add("Outreach", labels[i], rs.length));
              for (const r of a.daily)
                for (const i of [0, 1, 2, 4, 6, 8, 9, 10, 11])
                  add(
                    r.date,
                    i < 8 ? metricNames[i] : labels[i - 8],
                    r.values[i],
                  );
              for (const [name, groups] of [
                ["Services", a.services],
                ["Sources", a.sources],
              ] as const)
                for (const g of groups)
                  for (const k of [
                    "revenue",
                    "deals",
                    "wins",
                    "collected",
                  ] as const)
                    add(name, g.label + " · " + k, g[k]);
              for (const r of x.pipeline)
                add("Open pipeline", r.label, total(r.rows, "value"));
              download("Infinity-" + start + "-" + end + ".csv", csv(body));
            }}
          >
            <Download />
            <span>Export</span>
          </button>
          {d.role !== "viewer" && (
            <button className="primary" onClick={() => open()}>
              <Plus /> Add lead
            </button>
          )}
        </div>
      </div>
    );
  }
  const trend = series(
    a,
    a.daily.length > 120 ? "Monthly" : a.daily.length > 31 ? "Weekly" : "Daily",
  );
  function metrics(keys: number[]) {
    return (
      <div className="metrics">
        {keys.map((k) => {
          const val = cur.stats[k],
            last = prev.stats[k],
            live = k === 5 || k === 7;
          const change =
            !live && a?.comparable && last && val !== null
              ? ((val - last) * 100) / last
              : null;
          const line = trend.map(({ values: v }) =>
            k === 3 ? (percent(v[3], v[1]) ?? 0) : v[k],
          );
          return (
            <button
              key={k}
              title={
                definitions[k] +
                (live
                  ? ""
                  : a?.comparable
                    ? " · Previous " + fmt(last, k)
                    : " · No complete comparison window")
              }
              onClick={() => inspect(metricNames[k], records[k])}
            >
              <span>
                {metricNames[k]}
                <ArrowUpRight />
              </span>
              <div>
                <strong key={String(val)}>{fmt(val, k)}</strong>
                {!live && <Spark v={line} />}
              </div>
              <small>
                {live ? (
                  "Current balance"
                ) : change === null ? (
                  "No comparable baseline"
                ) : (
                  <>
                    <em className={change < 0 ? "negative" : ""}>
                      {change > 0 ? "+" : ""}
                      {formatRate(change)}
                    </em>{" "}
                    vs prior period
                  </>
                )}
              </small>
            </button>
          );
        })}
      </div>
    );
  }
  const funnel = (
    <section>
      <div className="phead">
        <h2>Sales funnel</h2>
        <button
          title="Explore pipeline"
          aria-label="Explore pipeline"
          onClick={() => T("Sales")}
        >
          <ArrowUpRight />
        </button>
      </div>
      <div className="funnel">
        {a.funnel.map((rs, i) => {
          const prev = a.funnel[i - 1]?.length,
            rate = percent(rs.length, prev),
            width = percent(rs.length, cur.leads.length);
          return (
            <button
              key={i}
              onClick={() => inspect(steps[i], rs)}
              title={
                rate === null
                  ? "Starting cohort"
                  : formatRate(rate) +
                    " advanced · " +
                    formatRate(100 - rate) +
                    " drop-off"
              }
            >
              <span>{steps[i]}</span>
              <span className="bar">
                <i
                  style={{ width: (width || 0) + "%", opacity: 1 - i * 0.09 }}
                />
              </span>
              <b>{rs.length}</b>
              <small>{i ? formatRate(rate) : "Base"}</small>
            </button>
          );
        })}
      </div>
      <small>
        Step conversion · only leads with all prior steps logged in range.
        Skipped steps reduce counts.
      </small>
      <details>
        <summary>Drop-off by step</summary>
        {a.funnel.slice(1).map((r, i) => (
          <p key={i}>
            {steps[i + 1]} · {a.funnel[i].length - r.length} lost from sequence
            (
            {formatRate(
              percent(a.funnel[i].length - r.length, a.funnel[i].length),
            )}
            )
          </p>
        ))}
      </details>
    </section>
  );
  const overdue = x.pending.filter((r) => Date.parse(r.due) < now),
    upcoming = x.meetings
      .filter((r) => Date.parse(r.due) >= now)
      .sort((a, b) => Date.parse(a.due) - Date.parse(b.due));
  const priorities = (
    <section>
      <div className="phead">
        <h2>Priority follow-ups</h2>
        <button onClick={() => go("Follow-ups")}>
          {overdue.length} overdue <ArrowRight />
        </button>
      </div>
      {x.pending.slice(0, 5).map((r) => {
        const l = x.byId.get(r.lead);
        return (
          <button className="pline" key={r.id} onClick={() => open(r.lead)}>
            <b>{l?.name}</b>
            <span>{r.info.note || l?.info.notes || "Follow-up"}</span>
            <time className={Date.parse(r.due) < now ? "late" : ""}>
              {display(r.due)}
            </time>
          </button>
        );
      })}
      {!x.pending.length && <p>No pending follow-ups.</p>}
    </section>
  );
  const month = today.slice(0, 7),
    monthStart = month + "-01",
    monthEnd = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7), 0))
      .toISOString()
      .slice(0, 10);
  const receipts = total(
    x.payments.filter((p) => p.date >= monthStart && p.date <= today),
  );
  const calls = x.activities.filter(
    (r) => r.info.type === "Call" && r.date === today,
  ).length;
  const goals = settings.goals,
    deadline = goals?.deadline,
    clientStart = goals?.start;
  const gRows: [string, number, number | undefined, string, boolean][] = [
    ["Monthly collections", receipts, goals?.revenue, monthEnd, true],
    [
      "New clients",
      x.contracts.filter(
        (c) => c.date >= clientStart && c.date <= deadline && c.date <= today,
      ).length,
      goals?.clients,
      deadline,
      false,
    ],
    ...["Call", "Email", "DM"].map(
      (k, i): [string, number, number | undefined, string, boolean] => [
        ["Calls today", "Emails today", "DMs today"][i],
        i
          ? x.activities.filter((r) => r.date === today && r.info.type === k)
              .length
          : calls,
        settings.targets?.[i],
        today,
        false,
      ],
    ),
  ];
  const targets = (
    <section>
      <div className="phead">
        <h2>Goal progress</h2>
        <button onClick={() => go("Settings")}>
          <Settings2 /> {d.role === "owner" ? "Configure" : "Settings"}
        </button>
      </div>
      {gRows.map(([label, n, target, due, cash], i) => {
        const remaining = Math.max(0, (target || 0) - n),
          left = due ? days(today, due) : 0;
        const show = (amount: number) =>
          cash ? money(amount) : amount.toLocaleString("en-IN");
        return (
          <div className="goalrow" key={label}>
            <div>
              <b>{label}</b>
              <span>
                {!target && i === 1
                  ? "Set target"
                  : show(n) + (target ? " / " + show(target) : "")}
              </span>
            </div>
            {target ? (
              <>
                <progress
                  value={Math.min(n, target)}
                  max={target}
                  aria-label={label}
                />
                <small>
                  {remaining
                    ? show(remaining) +
                      " left · " +
                      (left > 0
                        ? show(Math.ceil(remaining / left)) + "/day"
                        : "deadline passed")
                    : "Target reached"}
                  {i === 1 ? " · " + clientStart + " to " + due : ""}
                </small>
              </>
            ) : (
              <small>Awaiting confirmation in Settings</small>
            )}
          </div>
        );
      })}
    </section>
  );
  const table = (services: boolean) => (
    <section>
      <h2>{services ? "Service performance" : "Acquisition channels"}</h2>
      <p>
        Conversion uses leads acquired in range. Deal value and receipts use
        their own dates.
      </p>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {[
                services ? "Service" : "Lead source",
                "Leads",
                "Converted",
                "Conversion",
                "Deals",
                "Booked",
                "Share",
                "Collected",
              ].map((t) => (
                <th key={t}>{t}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(services ? a.services : a.sources).map((g) => (
              <tr key={g.label}>
                <td>
                  {g.leads.length ? (
                    <button onClick={() => inspect(g.label, g.leads)}>
                      {g.label}
                      <ArrowUpRight />
                    </button>
                  ) : (
                    g.label
                  )}
                </td>
                <td>{g.leads.length}</td>
                <td>{g.wins}</td>
                <td>{formatRate(percent(g.wins, g.leads.length))}</td>
                <td>{g.deals}</td>
                <td>{money(g.revenue)}</td>
                <td>{formatRate(percent(g.revenue, total(cur.sales)))}</td>
                <td>{money(g.collected)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!(services ? a.services : a.sources).length && (
        <p>No activity in this range.</p>
      )}
    </section>
  );
  const expected = weighted(x.active, prob);
  const forecast = (
    <section>
      <h2>Pipeline forecast</h2>
      <div className="figures">
        {[
          ["Open value", money(total(x.active, "value"))],
          [
            "Expected closing value",
            expected == null ? "Unavailable" : money(expected),
          ],
          [
            "Average deal",
            cur.sales.length ? money(total(cur.sales) / cur.sales.length) : "—",
          ],
          [
            "Average conversion",
            a.avgDays == null ? "—" : a.avgDays.toFixed(1) + " days",
          ],
        ].map(([t, v]) => (
          <div key={t}>
            <small>{t}</small>
            <strong>{v}</strong>
          </div>
        ))}
      </div>
      <p>
        Open value × saved probability for each stage. No close dates assumed.{" "}
        {expected == null
          ? "Requires open leads and confirmed probabilities."
          : ""}{" "}
        Deal averages use conversions in range.
      </p>
      {x.pipeline.map((g, i) => (
        <button
          key={i}
          className="pline"
          onClick={() => inspect(g.label, g.rows)}
        >
          <b>
            {g.label} · {g.rows.length}
          </b>
          <span>{prob?.[i] != null ? prob[i] + "%" : "—"}</span>
          {money(total(g.rows, "value"))}
        </button>
      ))}
    </section>
  );
  const monthRows = series(a, "Monthly");
  const monthly = (
    <section>
      <h2>Monthly comparison</h2>
      <small>Within selected dates · boundary months may be partial</small>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Month</th>
              <th>Booked</th>
              <th>Collected</th>
              <th>Still due</th>
              <th>Clients</th>
            </tr>
          </thead>
          <tbody>
            {monthRows
              .slice()
              .reverse()
              .map(({ date, values: v }) => (
                <tr key={date}>
                  <td>{date}</td>
                  <td>{money(v[0])}</td>
                  <td>{money(v[4])}</td>
                  <td>{money(v[5])}</td>
                  <td>{v[2]}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </section>
  );
  return (
    <div className="precision">
      {heading()}
      {tab === "Overview" && (
        <Overview
          {...{
            a,
            x,
            range,
            choose: R,
            inspect,
            open,
            go,
            records,
            target: settings.targets?.[0],
          }}
        />
      )}
      <div className="ptabs">
        {tabs.map((t) => (
          <button key={t} aria-pressed={t === tab} onClick={() => T(t)}>
            {t}
            {tab === t && (
              <motion.i
                layoutId="section-underline"
                transition={{ duration: 0.15 }}
              />
            )}
          </button>
        ))}
        <small>
          {shortDate(start)} – {shortDate(end)} · IST
        </small>
      </div>

      {tab === "Overview" && (
        <>
          {metrics([0, 1, 2, 3])}
          <div className="pair">
            <Trend a={a} />
            {funnel}
          </div>
          {metrics([4, 5, 6, 7])}
          <div className="pair">
            {priorities}
            {targets}
          </div>
          <div className="pair">
            <section>
              <h2>Recent activity</h2>
              {d.activities.slice(0, 6).map((r: Row) => (
                <button
                  className="pline"
                  key={r.id}
                  onClick={() => open(r.lead)}
                >
                  <b>{x.byId.get(r.lead)?.name}</b>
                  <span>
                    {r.info.type} · {r.info.note}
                  </span>
                  <time>{display(r.created_at)}</time>
                </button>
              ))}
            </section>
            <section>
              <h2>Workspace now</h2>
              {[
                ["Open opportunities", x.active],
                ["High priority", x.high],
                ["Overdue leads", linked(overdue)],
                ["Upcoming meetings", linked(upcoming)],
                [
                  "Paying clients",
                  linked(x.contracts.filter((r) => r.amount > r.balance)),
                ],
                [
                  "Active projects",
                  linked(
                    x.contracts.filter(
                      (c) =>
                        Number(x.byId.get(c.lead)?.info.progress || 0) < 100,
                    ),
                  ),
                ],
              ].map(([t, rs]: any) => (
                <button
                  key={t}
                  className="pline"
                  onClick={() => inspect(t, rs)}
                >
                  <b>{t}</b>
                  {rs.length}
                  <ChevronRight />
                </button>
              ))}
            </section>
          </div>
        </>
      )}
      {tab === "Sales" && (
        <>
          {metrics([4, 5, 6, 7])}
          <div className="pair">
            {forecast}
            <div>
              {funnel}
              <section>
                <h2>Upcoming meetings</h2>
                {upcoming.slice(0, 6).map((r) => (
                  <button
                    key={r.id}
                    className="pline"
                    onClick={() => open(r.lead)}
                  >
                    <b>{x.byId.get(r.lead)?.name}</b>
                    {display(r.due)}
                  </button>
                ))}
                {!upcoming.length && <p>No meetings scheduled.</p>}
              </section>
            </div>
          </div>
          {monthly}
          {table(false)}
        </>
      )}
      {tab === "Outreach" && (
        <>
          <div className="pair">
            <Trend outreach a={a} />
            <section>
              <h2>Logged outcomes</h2>
              {a.out.map((rs, i) => (
                <button
                  className="pline"
                  key={i}
                  onClick={() => inspect(labels[i], linked(rs))}
                >
                  <b>{labels[i]}</b>
                  {rs.length}
                  <ChevronRight />
                </button>
              ))}
              <p>
                Instagram DMs · {a.instagram.length || "No channel tags"}
                <br />
                Positive response proxy · first or repeat moves to Interested or
                Highly Interested.
              </p>
            </section>
          </div>
          <section>
            <h2>Activity calendar</h2>
            <p>
              Calls, emails, DMs and completed follow-ups · darker means more
              activity
            </p>
            <div className="heat">
              {a.daily.slice(-366).map((r) => {
                const n = r.values.slice(8, 12).reduce((s, v) => s + v, 0);
                return (
                  <button
                    key={r.date}
                    title={r.date + " · " + n + " activities"}
                    aria-label={r.date + " · " + n + " activities"}
                    style={{
                      background: n
                        ? "rgba(255,255,255," +
                          Math.min(1, 0.19 + Math.log2(n + 1) / 7) +
                          ")"
                        : "var(--soft)",
                    }}
                    onClick={() => {
                      F(r.date);
                      E(r.date);
                      R("custom");
                    }}
                  />
                );
              })}
            </div>
            <small>
              Last {Math.min(366, a.daily.length)} selected days · select a day
              to inspect
            </small>
          </section>
          <section>
            <h2>Outreach conversion</h2>
            <p>
              Unique leads converted after a logged touch in range. A lead may
              appear in several channels.
            </p>
            {a.contacts.map((c) => (
              <button
                key={c.label}
                className="pline"
                onClick={() => inspect(c.label, linked(c.events))}
              >
                <b>{c.label}</b>
                <span>
                  {c.wins} of {c.count} leads
                </span>
                {formatRate(percent(c.wins, c.count))}
              </button>
            ))}
          </section>
          {table(false)}
        </>
      )}
      {tab === "Services" && (
        <>
          {table(true)}
          {table(false)}
          {monthly}
        </>
      )}
      {tab === "Goals" && (
        <>
          <div className="pair">
            <section>
              <h2>Historical performance</h2>
              <p>
                Actuals for the selected range vs the previous equal period.
              </p>
              {["Calls", "Emails", "DMs", "Clients", "Collections"].map(
                (label, i) => {
                  const n = (date: string, last: string) =>
                    i < 3
                      ? x.activities.filter(
                          (r) =>
                            r.date >= date &&
                            r.date <= last &&
                            r.info.type === ["Call", "Email", "DM"][i],
                        ).length
                      : i === 3
                        ? x.contracts.filter(
                            (r) => r.date >= date && r.date <= last,
                          ).length
                        : money(
                            total(
                              x.payments.filter(
                                (r) => r.date >= date && r.date <= last,
                              ),
                            ),
                          );
                  return (
                    <div className="pline" key={label}>
                      <b>{label}</b>
                      <span>{n(start, end)}</span>
                      <small>
                        Prior ·{" "}
                        {a.comparable
                          ? n(shift(start, -a.daily.length), shift(start, -1))
                          : "—"}
                      </small>
                    </div>
                  );
                },
              )}
              <h2>Collection pace</h2>
              <p>
                {days(monthStart, today) > 1 && receipts
                  ? "Projected " +
                    money(
                      (receipts / days(monthStart, today)) *
                        days(monthStart, monthEnd),
                    ) +
                    " if this month’s average daily receipts continue."
                  : "Insufficient collections for a run-rate forecast."}
              </p>
            </section>
            {targets}
          </div>
          {monthly}
        </>
      )}
      <footer>
        Amounts in INR · India time · Balances, pipeline, goals and upcoming
        work reflect current records. Other totals follow the selected period.
      </footer>
      {view && <Drill {...{ view, open }} close={() => V(null)} />}
    </div>
  );
}
