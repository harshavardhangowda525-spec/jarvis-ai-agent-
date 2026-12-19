import { memo, useState, useMemo, useEffect, useRef } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  TrendingUp,
  TrendingDown,
  Info,
  Layers,
  Users,
  Trophy,
} from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";
import { money, display, stages, day } from "../lib/model";
import {
  Analysis,
  series,
  formatRate,
  percent,
  shortDate,
  shift,
} from "../lib/analytics";

function curve(v: number[]) {
  if (v.length === 1) return "M0 " + v[0] + "H1000";
  const dx = 1000 / (v.length - 1),
    slope = v.map((n, i) => {
      const a = n - v[i - 1],
        b = v[i + 1] - n;
      return !i
        ? b
        : i === v.length - 1
          ? a
          : a * b > 0
            ? (2 * a * b) / (a + b)
            : 0;
    });
  let s = "M0 " + v[0];
  for (let i = 1; i < v.length; i++)
    s +=
      " C" +
      [
        (i - 2 / 3) * dx,
        v[i - 1] + slope[i - 1] / 3,
        (i - 1 / 3) * dx,
        v[i] - slope[i] / 3,
        i * dx,
        v[i],
      ]
        .map((n) => n.toFixed(2))
        .join(" ");
  return s;
}
const Silk = memo(function Silk({
  values,
  prior,
  max,
}: {
  values: number[];
  prior: number[];
  max: number;
}) {
  const top = values.map((n) => 300 - (298 * n) / max),
    edge = curve(top);
  // Only the upper line encodes receipts. The contours are a clipped surface fill.
  return (
    <svg
      aria-hidden
      viewBox="0 0 1000 300"
      preserveAspectRatio="none"
      className="silk"
    >
      <defs>
        <linearGradient id="fog" x1="0" x2="0" y1="0" y2="1">
          <stop stopColor="white" stopOpacity=".19" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </linearGradient>
        <clipPath id="envelope">
          <path d={edge + " L1000 300H0Z"} />
        </clipPath>
      </defs>
      <g clipPath="url(#envelope)">
        <rect width="1000" height="300" fill="url(#fog)" />
        {Array.from({ length: 46 }, (_, i) => {
          const t = (i + 1) / 47;
          const points = top.map((y, j) => {
            const x = j / Math.max(1, top.length - 1);
            return (
              y +
              (300 - y) *
                (t +
                  0.31 *
                    Math.sin(Math.PI * t) *
                    Math.sin(17 * x + 6 * t + 0.45))
            );
          });
          return (
            <path
              key={i}
              d={curve(points)}
              fill="none"
              stroke="white"
              opacity={0.54 - 0.46 * t}
              vectorEffect="non-scaling-stroke"
              strokeWidth=".78"
            />
          );
        })}
      </g>
      {prior.length > 0 && (
        <path
          d={curve(prior.map((n) => 300 - (298 * n) / max))}
          stroke="#bababa"
          strokeWidth="1.4"
          strokeDasharray="2 4"
          strokeLinecap="round"
          fill="none"
          vectorEffect="non-scaling-stroke"
        />
      )}
      <path
        pathLength="1"
        d={edge}
        stroke="white"
        strokeWidth="2"
        fill="none"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
});
function Change({ current, prior }: { current: number; prior: number | null }) {
  if (!prior) return null;
  const rate = ((current - prior) / prior) * 100,
    Icon = rate < 0 ? TrendingDown : TrendingUp;
  return (
    <span className="delta" title="Change vs preceding period">
      <Icon />
      {rate > 0 ? "+" : ""}
      {formatRate(rate)}
    </span>
  );
}
function Figure({ v }: { v: number }) {
  const ref = useRef<HTMLElement>(null),
    last = useRef(v),
    reduce = useReducedMotion();
  useEffect(() => {
    const el = ref.current,
      from = last.current;
    last.current = v;
    if (!el || from === v || reduce) return;
    let id = 0,
      start = performance.now();
    const count = (t: number) => {
      const k = Math.max(0, 1 - (t - start) / 240);
      el.textContent = k
        ? money(Math.round(v + (from - v) * k * k * k))
        : money(v);
      if (k) id = requestAnimationFrame(count);
    };
    id = requestAnimationFrame(count);
    return () => {
      cancelAnimationFrame(id);
      el.textContent = money(v);
    };
  }, [v, reduce]);
  return <strong ref={ref}>{money(v)}</strong>;
}
function Chart({
  a,
  range,
  choose,
}: {
  a: Analysis;
  range: string;
  choose: (s: string) => void;
}) {
  const [cursor, C] = useState<number | null>(null),
    [compare, H] = useState(true);
  const rows = useMemo(
    () =>
      series(
        a,
        a.daily.length > 365
          ? "Monthly"
          : a.daily.length > 62
            ? "Weekly"
            : "Daily",
      ),
    [a],
  );
  const values = useMemo(() => rows.map((r) => r.values[4]), [rows]);
  const prior = useMemo(
    () => (a.comparable && compare ? rows.map((r) => r.values[14]) : []),
    [a, compare, rows],
  );
  const highest = Math.max(...values, ...prior),
    step = 10 ** Math.floor(Math.log10(highest / 8 || 1)),
    max = Math.ceil(highest / 8 / step) * step * 8 || 8;
  const peak = values.indexOf(Math.max(...values)),
    pos = Math.min(rows.length - 1, cursor ?? peak),
    pct = (k: number) =>
      rows.length === 1 ? 50 : (100 * k) / (rows.length - 1);
  const n = Math.min(rows.length, 9),
    label = (i: number) =>
      rows[i].date.length === 7 ? rows[i].date : shortDate(rows[i].date);
  return (
    <section className="heroChart">
      <div className="chartTitle">
        <div>
          <h2>
            Revenue collected{" "}
            <button
              aria-label="Toggle previous period"
              title="Recorded receipts in range. Toggle the dotted prior-period line"
              disabled={!a.comparable}
              aria-pressed={compare}
              onClick={() => H(!compare)}
            >
              <Info />
            </button>
          </h2>
          <div className="heroAmount">
            <Figure v={a.cur.stats[4] || 0} />
            <Change
              current={a.cur.stats[4] || 0}
              prior={a.comparable ? a.prev.stats[4] : null}
            />
          </div>
        </div>
        <div className="switch">
          {["Day", "Week", "Month"].map((t, i) => {
            const r = ["1", "7", "month"][i];
            return (
              <button
                key={r}
                aria-pressed={range === r}
                onClick={() => {
                  C(null);
                  choose(r);
                }}
              >
                {range === r && (
                  <motion.i
                    layoutId="timescale"
                    transition={{ type: "spring", stiffness: 520, damping: 38 }}
                  />
                )}
                {t}
              </button>
            );
          })}
        </div>
      </div>
      {!highest ? (
        <div className="nodata">No payments recorded in this period</div>
      ) : (
        <div
          className="silkplot"
          role="slider"
          tabIndex={0}
          aria-label="Revenue collected by date"
          aria-valuemin={1}
          aria-valuemax={rows.length}
          aria-valuenow={pos + 1}
          aria-valuetext={label(pos) + " " + money(values[pos])}
          onPointerMove={(e) => {
            const b = e.currentTarget.getBoundingClientRect();
            C(
              Math.max(
                0,
                Math.round(
                  ((e.clientX - b.left) / b.width) * (rows.length - 1),
                ),
              ),
            );
          }}
          onPointerLeave={() => C(null)}
          onBlur={() => C(null)}
          onKeyDown={(e) => {
            if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) {
              e.preventDefault();
              C(
                e.key === "Home"
                  ? 0
                  : e.key === "End"
                    ? rows.length - 1
                    : Math.max(0, pos + (e.key === "ArrowRight" ? 1 : -1)),
              );
            }
          }}
        >
          {Array.from({ length: 9 }, (_, k) => (
            <div className="gridline" key={k} style={{ top: k * 12.5 + "%" }}>
              <span>
                ₹
                {Intl.NumberFormat("en-IN", {
                  notation: "compact",
                  maximumFractionDigits: 2,
                }).format((max * (8 - k)) / 8)}
              </span>
            </div>
          ))}
          <Silk values={values} prior={prior} max={max} />
          {Array.from({ length: n }, (_, j) => {
            const i = Math.round((j * (rows.length - 1)) / Math.max(1, n - 1));
            return (
              <small
                key={j}
                style={{
                  left: pct(i) + "%",
                  transform: "translateX(-" + pct(i) + "%)",
                }}
              >
                {label(i)}
              </small>
            );
          })}
          <div
            className="marker"
            style={{
              left: pct(pos) + "%",
              top: (1 - values[pos] / max) * 99.33 + 0.67 + "%",
            }}
          >
            <span
              style={{
                transform:
                  "translateX(-" +
                  Math.min(100, Math.max(0, (pct(pos) - 40) * 5)) +
                  "%)",
              }}
            >
              {label(pos)}
              <b>{money(values[pos])}</b>
              {cursor !== null && prior.length > 0 && (
                <small>Prior {money(prior[pos])}</small>
              )}
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
function Dial({ calls, target }: { calls: number; target?: number }) {
  const ratio = target ? Math.min(1, calls / target) : 0;
  return (
    <div
      className="dial"
      aria-label={
        calls + " calls completed" + (target ? " out of " + target : "")
      }
    >
      <svg viewBox="0 0 240 240" aria-hidden>
        <defs>
          <radialGradient id="metal" cx=".3" cy=".2" r=".8">
            <stop stopColor="#fff" />
            <stop offset=".6" stopColor="#aaa" />
            <stop offset="1" stopColor="#434343" />
          </radialGradient>
        </defs>
        {Array.from({ length: 100 }, (_, i) => (
          <path
            key={i}
            d="M120 5V21"
            stroke={i < ratio * 100 ? "white" : "#393939"}
            strokeWidth="2.5"
            transform={"rotate(" + i * 3.6 + " 120 120)"}
          />
        ))}
        {target && (
          <circle
            cx="120"
            cy="13"
            r="7"
            fill="url(#metal)"
            style={{
              transformOrigin: "120px 120px",
              transform: "rotate(" + ratio * 360 + "deg)",
            }}
          />
        )}
      </svg>
      <div>
        <strong>
          {calls}
          {target ? " / " + target : ""}
        </strong>
        Calls completed
      </div>
    </div>
  );
}
export function Overview({
  a,
  x,
  range,
  choose,
  inspect,
  open,
  go,
  target,
  records,
}: any) {
  const [expanded, B] = useState(false);
  const upcoming = x.pending.filter(
    (r: any) => Date.parse(r.due) >= Date.now(),
  );
  const entries = upcoming.length ? upcoming : x.pending;
  const groups = stages
    .map((label, i) => ({
      label,
      rows:
        i < 10 ? x.pipeline[i].rows : x.leads.filter((l: any) => l.stage === i),
    }))
    .filter((g) => g.rows.length);
  return (
    <div className="overview">
      <div className="focusArea">
        <Chart {...{ a, range, choose }} />
        <div className="quickStats">
          {[7, 1, 2].map((k, i) => {
            const Icon = [Layers, Users, Trophy][i];
            const title = ["Open pipeline", "New leads", "Clients won"][i];
            return (
              <button key={k} onClick={() => inspect(title, records[k])}>
                <Icon />
                <div>
                  {title}
                  {i > 0 && (
                    <Change
                      current={a.cur.stats[k]}
                      prior={a.comparable ? a.prev.stats[k] : null}
                    />
                  )}
                  <b>{i ? a.cur.stats[k] : money(a.cur.stats[k])}</b>
                </div>
              </button>
            );
          })}
        </div>
        <div className="stageBlock">
          <h2>Pipeline by stage</h2>
          <div className="stageTrack">
            {groups.map((g, i) => (
              <button
                key={g.label}
                title={g.label + " · " + g.rows.length}
                aria-label={g.label + " " + g.rows.length}
                style={{
                  flex: g.rows.length,
                  background:
                    "hsl(0 0% " +
                    (100 - (i * 76) / Math.max(1, groups.length - 1)) +
                    "%)",
                }}
                onClick={() => inspect(g.label, g.rows)}
              />
            ))}
          </div>
          <div className="stageKey">
            {groups.slice(0, expanded ? 13 : 5).map((g, i) => (
              <button key={g.label} onClick={() => inspect(g.label, g.rows)}>
                <i
                  style={{
                    background:
                      "hsl(0 0% " +
                      (100 - (i * 76) / Math.max(1, groups.length - 1)) +
                      "%)",
                  }}
                />
                {g.label} ({g.rows.length})
              </button>
            ))}
            {groups.length > 5 && (
              <button onClick={() => B(!expanded)}>
                {expanded ? "Less" : "+" + (groups.length - 5) + " more"}
              </button>
            )}
          </div>
        </div>
      </div>
      <section className="today">
        <div className="phead">
          <h2>Today</h2>
          <button aria-label="Daily report" onClick={() => go("Reports")}>
            <ArrowRight />
          </button>
        </div>
        <Dial
          calls={
            x.activities.filter(
              (r: any) => r.date === day() && r.info.type === "Call",
            ).length
          }
          target={target}
        />
        {!target && (
          <button onClick={() => go("Settings")}>Set call target</button>
        )}
        <h2>{upcoming.length ? "Next follow-ups" : "Pending follow-ups"}</h2>
        {entries.slice(0, 3).map((r: any) => {
          const l = x.byId.get(r.lead);
          return (
            <button
              className="nextItem"
              key={r.id}
              onClick={() => open(r.lead)}
            >
              <i>{l?.name.slice(0, 2).toUpperCase()}</i>
              <div>
                <b>{l?.name}</b>
                <small>{r.info.note || l?.info.notes || "Follow-up"}</small>
              </div>
              <time>
                {day(r.due) === day()
                  ? new Date(r.due).toLocaleTimeString("en-US", {
                      timeZone: "Asia/Kolkata",
                      hour: "numeric",
                      minute: "2-digit",
                    })
                  : shortDate(day(r.due))}
              </time>
            </button>
          );
        })}
        {!entries.length && <p>Your schedule is clear.</p>}
        <button className="viewSchedule" onClick={() => go("Follow-ups")}>
          View schedule <ArrowUpRight />
        </button>
      </section>
    </div>
  );
}
