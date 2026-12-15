"use client";
import { useEffect, useState, useMemo } from "react";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import {
  ArrowUpRight,
  Check,
  FileUp,
  Timer,
  Phone,
  Mail,
  Send,
  Users,
  Wallet,
  Activity,
  CalendarClock,
  ChevronRight,
  Infinity as Logo,
} from "lucide-react";
import {
  day,
  score,
  money,
  display,
  total,
  accounts,
  report,
  stages,
  stamp,
} from "../lib/model";
import { columns, suggest, convert, csv } from "../lib/csv";
import Papa from "papaparse";
import gsap from "gsap";
export function download(name: string, body: string | Blob) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    typeof body === "string" ? new Blob([body]) : body,
  );
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
export function Mesh() {
  return (
    <svg
      className="mesh"
      viewBox="0 0 980 230"
      preserveAspectRatio="none"
      aria-hidden
    >
      <defs>
        <linearGradient id="wave">
          <stop stopColor="#c3efff" stopOpacity="0" />
          <stop offset=".45" stopColor="#297fff" />
          <stop offset=".78" stopColor="#43dfff" />
          <stop offset="1" stopColor="#134ce8" />
        </linearGradient>
      </defs>
      {Array.from({ length: 24 }, (_, i) => (
        <path
          key={i}
          d={`M0 ${156 + i} C340 ${275 - i * 4} 350 ${-144 + i * 9} 580 ${115 + i} S790 ${164 - i * 5} 1020 ${20 + i * 3}`}
          fill="none"
          stroke="url(#wave)"
          strokeOpacity={0.24 + i * 0.006}
          strokeWidth=".9"
        />
      ))}
    </svg>
  );
}
export function Brand() {
  return (
    <div className="brand">
      <svg
        width="39"
        height="32"
        viewBox="0 0 44 32"
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="orbitBlue" x1="0" y1="0" x2="1" y2="1">
            <stop stopColor="#0951ff" />
            <stop offset=".5" stopColor="#1acaff" />
            <stop offset="1" stopColor="#164cf9" />
          </linearGradient>
        </defs>
        <path
          d="M22 16C14 6 11 5 6 10S4 25 11 25C18 25 26 7 33 7S43 17 38 22S29 26 22 16Z"
          stroke="url(#orbitBlue)"
          strokeWidth="6"
        />
      </svg>
      Infinity <small>CRM</small>
    </div>
  );
}
export function Counter({ value, prefix = "" }: any) {
  const [n, set] = useState(value);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      set(value);
      return;
    }
    const t = gsap.fromTo(
      { v: 0 },
      { v: 0 },
      {
        v: value,
        duration: 0.7,
        onUpdate() {
          set(this.targets()[0].v);
        },
      },
    );
    return () => {
      t.kill();
    };
  }, [value]);
  return (
    <strong>
      {prefix}
      {Number(n).toLocaleString("en-IN", {
        maximumFractionDigits: prefix ? 2 : 0,
      })}
    </strong>
  );
}
export function Countdown({ due }: any) {
  const [now, set] = useState(Date.now());
  useEffect(() => {
    const i = setInterval(() => set(Date.now()), 1000);
    return () => clearInterval(i);
  }, []);
  const s = Math.max(0, Math.floor((+new Date(due) - now) / 1000));
  return (
    <div
      className="ring"
      style={{
        background:
          "conic-gradient(#086cff " + (s % 3600) / 36 + "%,#dde6fa 0)",
      }}
    >
      <span>
        {s
          ? Math.floor(s / 3600) +
            "h " +
            (Math.floor(s / 60) % 60) +
            "m " +
            (s % 60) +
            "s"
          : "Due"}
      </span>
    </div>
  );
}
export function Dashboard({ d, s, open, go, period, setPeriod }: any) {
  const leads = d.leads,
    clients = accounts(d),
    active = leads.filter((l: any) => l.stage < 10);
  const r = report(d, period),
    pending = d.followups
      .filter((f: any) => !f.completed)
      .sort((a: any, b: any) => +new Date(a.due) - +new Date(b.due)),
    over = pending.filter((f: any) => +new Date(f.due) < Date.now());
  const m = day().slice(0, 7),
    prev = day(new Date(m + "-01T00:00:00Z").getTime() - 86400000).slice(0, 7);
  const month = (v: string) =>
    total(d.payments.filter((p: any) => day(p.created_at).startsWith(v)));
  const growth = month(prev)
    ? ((month(m) / month(prev) - 1) * 100).toFixed(1) + "%"
    : "—";
  const chart = Array.from({ length: period === 1 ? 7 : period }, (_, i) => {
    const dt = day(Date.now() - (Math.max(7, period) - 1 - i) * 86400000);
    return {
      date: dt.slice(5).split("-").reverse().join("/"),
      Revenue: total(d.payments.filter((p: any) => day(p.created_at) === dt)),
    };
  });
  const kpis: any[] = [
    [
      "Total leads",
      leads.length,
      Users,
      "+" + report(d)["New leads"] + " today",
      "Leads",
    ],
    [
      "Open pipeline",
      total(active, "value"),
      Activity,
      active.length + " opportunities",
      "Pipeline",
    ],
    [
      "Follow-ups",
      pending.length,
      CalendarClock,
      over.length + " overdue",
      "Follow-ups",
    ],
    [
      "Collected",
      total(d.payments),
      Wallet,
      money(month(m)) + " this month",
      "Revenue",
    ],
  ];
  const wanted = (l: any) => l.stage === 4 || l.stage === 5;
  const metrics: any = {
    "Interested prospects": leads.filter(wanted).length,
    "Meetings scheduled": d.meetings.filter(
      (a: any) => +new Date(a.due) > Date.now(),
    ).length,
    "Quotations sent": d.quotations.length,
    "Paying clients": clients.filter((c: any) => c.paid > 0).length,
    "Active projects": clients.filter(
      (c: any) => Number(c.info.progress || 0) < 100,
    ).length,
    "Weighted forecast": money(
      active.reduce(
        (n: number, l: any) => n + (l.value * s.prob[l.stage]) / 100,
        0,
      ),
    ),
    Outstanding: money(total(clients, "balance")),
    Conversion: leads.length
      ? ((clients.length * 100) / leads.length).toFixed(1) + "%"
      : "—",
    "Monthly growth": growth,
  };
  return (
    <>
      <section className="hero">
        <Mesh />
        <div className="relative">
          <div className="eyebrow">
            <i /> INFINITY WEB & APPS
          </div>
          <h1>Welcome back, Harshavardhan</h1>
          <p>
            {over.length
              ? over.length + " overdue follow-ups need your attention."
              : pending.length
                ? pending.length + " follow-ups on your schedule."
                : "Your follow-up queue is clear."}
          </p>
          <button className="primary" onClick={() => go("Leads")}>
            View leads <ArrowUpRight />
          </button>
        </div>
      </section>
      <div className="stats">
        {kpis.map(([title, n, I, sub, target], i) => (
          <button
            key={title}
            className={"card kpi k" + i}
            onPointerMove={(e) => {
              if (e.pointerType === "mouse")
                e.currentTarget.style.transform =
                  "perspective(800px) rotateY(" +
                  (e.nativeEvent.offsetX / e.currentTarget.offsetWidth - 0.5) *
                    5 +
                  "deg)";
            }}
            onPointerLeave={(e) => (e.currentTarget.style.transform = "")}
            onClick={() => go(target)}
          >
            <span>
              <I />
              {title}
            </span>
            <Counter prefix={i % 2 ? "₹" : ""} value={n} />
            <small>{sub}</small>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap justify-between items-center gap-2">
        <h2>Performance</h2>
        <div className="seg">
          {[1, 7, 30].map((n, i) => (
            <button
              key={n}
              className={period === n ? "active" : ""}
              onClick={() => setPeriod(n)}
            >
              {["Today", "7 days", "30 days"][i]}
            </button>
          ))}
        </div>
      </div>
      <div className="split">
        <section className="card">
          <h3>
            Revenue trend <small>Last {chart.length} days</small>
          </h3>
          <b className="big">{money(total(chart, "Revenue"))}</b>
          <div style={{ height: 185 }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={chart}
                margin={{ top: 14, right: 12, left: -14, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="area" x1="0" y1="0" x2="0" y2="1">
                    <stop stopColor="#397fff" stopOpacity=".6" />
                    <stop offset="1" stopColor="#397fff" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  stroke="#dce5f5"
                  vertical={false}
                  strokeDasharray="4 5"
                />
                <XAxis
                  dataKey="date"
                  tickLine={false}
                  axisLine={false}
                  fontSize={11}
                  minTickGap={22}
                />
                <YAxis
                  domain={[0, (v: number) => v || 1000]}
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => "₹" + v}
                />
                <Tooltip
                  contentStyle={{
                    background: "#ffffff",
                    borderColor: "#dfe7ff",
                  }}
                />
                <Area
                  dataKey="Revenue"
                  type="monotone"
                  stroke="#155bff"
                  strokeWidth={3}
                  fill="url(#area)"
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>
        <section className="card">
          <h3>
            Outreach targets{" "}
            <button onClick={() => go("Settings")}>Edit</button>
          </h3>
          {[r.Calls, r.Emails, r.DMs].map((n, i) => {
            const I = [Phone, Mail, Send][i],
              goal = s.targets[i] * period;
            return (
              <div className={"goal k" + i} key={i}>
                <div>
                  <I />
                  {["Cold calls", "Emails", "Direct messages"][i]}
                  <span>
                    {n} <small>/ {goal}</small>
                  </span>
                </div>
                <progress max={goal} value={n} />
              </div>
            );
          })}
        </section>
      </div>
      <div className="split">
        <section className="card">
          <h3>
            Priority actions{" "}
            <button onClick={() => go("Follow-ups")}>
              View all <ChevronRight />
            </button>
          </h3>
          {pending.slice(0, 5).map((f: any) => (
            <button className="line" key={f.id} onClick={() => open(f.lead)}>
              {leads.find((l: any) => l.id === f.lead)?.name}
              <small>{display(f.due)}</small>
            </button>
          ))}
          {!pending.length && <p>No pending follow-ups</p>}
        </section>
        <section className="card">
          <h3>Recent activity</h3>
          {d.activities.slice(0, 4).map((a: any) => (
            <button key={a.id} className="line" onClick={() => open(a.lead)}>
              {a.info.type}
              <small>{display(a.created_at)}</small>
            </button>
          ))}
          {!d.activities.length && (
            <p>Log your first interaction from a lead.</p>
          )}
        </section>
      </div>
      <div className="card">
        <h3>Sales funnel · current stage</h3>
        {stages.slice(0, 11).map((t, i) => {
          const n = leads.filter((l: any) => l.stage === i).length;
          return (
            <button className="line" key={t} onClick={() => go("Leads", i)}>
              {t}
              <progress value={n} max={leads.length || 1} />
              {n}
            </button>
          );
        })}
      </div>
      <div className="tiles">
        {Object.keys(metrics).map((k) => (
          <div className="card" key={k}>
            {k}
            <h2>{metrics[k]}</h2>
          </div>
        ))}
      </div>
    </>
  );
}
export function Migration({ d, run }: any) {
  const [file, F] = useState(""),
    [rows, R] = useState<any[]>([]),
    [map, M] = useState<Record<string, string>>({}),
    [mode, D] = useState("skip"),
    [result, S] = useState<any>(),
    [err, E] = useState(""),
    [loading, L] = useState(false);
  function load(f: File) {
    if (!f) return;
    F(f.name);
    R([]);
    E("");
    S(null);
    L(true);
    Papa.parse(f, {
      header: true,
      skipEmptyLines: "greedy",
      complete: (r) => {
        L(false);
        if (
          r.errors.some((e) => e.code !== "UndetectableDelimiter") ||
          r.data.length > 2000
        )
          return E(
            r.errors[0]?.message || "Split into batches of at most 2,000 rows",
          );
        R(r.data);
        M(
          Object.fromEntries((r.meta.fields || []).map((h) => [h, suggest(h)])),
        );
      },
      error: (e) => {
        L(false);
        E(e.message);
      },
    });
  }
  const data = useMemo(() => convert(rows, map, d.leads), [rows, map, d.leads]);
  const used = Object.values(map).filter((v) => v !== "custom");
  return (
    <>
      <label
        className="drop"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          load(e.dataTransfer.files[0]);
        }}
      >
        <FileUp size={34} />
        {file || "Drop a CSV here or choose a file"}
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={(e) => load(e.target.files![0])}
        />
      </label>
      {err && <p>{err}</p>}
      {loading && <progress />}
      {!!rows.length && (
        <section className="card">
          <h3>Match columns</h3>
          <p>
            Dates use IST. Date-only reminders default to 09:00. Unmapped fields
            are retained as custom data.
          </p>
          <div className="formgrid">
            {Object.keys(map).map((h) => (
              <label key={h}>
                {h}
                <select
                  value={map[h]}
                  onChange={(e) => M({ ...map, [h]: e.target.value })}
                >
                  {[...columns, "custom"].map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <h3>
            Preview · {rows.length} rows ·{" "}
            {data.filter((x) => x.duplicate).length} duplicates ·{" "}
            {data.filter((x) => x.error).length} errors
          </h3>
          {data.slice(0, 8).map((x, i) => (
            <div className="line" key={i}>
              {x.name} {x.info.phone} {x.info.email}{" "}
              <small>{x.error || (x.duplicate ? "Duplicate" : "Ready")}</small>
            </div>
          ))}
          <label>
            Duplicate strategy
            <select value={mode} onChange={(e) => D(e.target.value)}>
              <option value="skip">Skip</option>
              <option value="merge">Merge missing fields</option>
              <option value="update">Update mapped values</option>
            </select>
          </label>
          {new Set(used).size !== used.length ? (
            <p>Resolve repeated mappings first.</p>
          ) : (
            <button
              className="primary"
              disabled={loading || !used.includes("name")}
              onClick={async () => {
                L(true);
                const r = await run("import", { rows: data, mode, file });
                L(false);
                if (r) {
                  S(r);
                  R([]);
                }
              }}
            >
              Confirm import
            </button>
          )}
        </section>
      )}
      {result && (
        <section className="card">
          <h3>Migration report</h3>
          {result.created} created · {result.updated} updated · {result.skipped}{" "}
          skipped · {result.errors.length} failed
        </section>
      )}
      <section className="card">
        <h3>Import history</h3>
        {d.csv_imports?.map((r: any) => (
          <div key={r.id} className="line">
            {r.info.file} · {display(r.created_at)} · {r.info.created} new ·{" "}
            {r.info.updated} updated · {r.info.skipped} skipped{" "}
            {!!r.info.errors.length && (
              <button
                onClick={() => download("errors.csv", csv(r.info.errors))}
              >
                Download {r.info.errors.length} errors
              </button>
            )}
            {r.info.reverted ? (
              "Reverted"
            ) : (
              <button
                onClick={() =>
                  confirm(
                    "Undo this batch? Delivered webhooks cannot be recalled.",
                  ) && run("rollback", { id: r.id })
                }
              >
                Roll back
              </button>
            )}
          </div>
        ))}
      </section>
    </>
  );
}
