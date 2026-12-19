import { useState, useMemo } from "react";
import { series, shortDate, type Analysis } from "../lib/analytics";
import { money } from "../lib/model";
const colors = ["#fff", "#aaa", "#848484", "#e0e0e0"];
function path(v: number[], max: number, w: number, h: number) {
  return v
    .map(
      (n, i) =>
        (i ? "L" : "M") +
        (v.length === 1 ? w / 2 : (w * i) / (v.length - 1)) +
        "," +
        (h - 1 - ((h - 2) * n) / max),
    )
    .join(" ");
}
export function Spark({ v }: { v: number[] }) {
  if (v.length < 2 || !v.some(Boolean)) return null;
  return (
    <svg aria-hidden="true" className="spark" viewBox="0 0 84 30">
      <path
        d={path(v, Math.max(...v), 84, 30)}
        stroke="currentColor"
        fill="none"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}
const label = (d: string) =>
  d.length === 7
    ? new Date(d + "-01").toLocaleDateString("en-GB", {
        month: "short",
        year: "2-digit",
        timeZone: "UTC",
      })
    : shortDate(d);
export function Trend({
  a,
  outreach = false,
}: {
  a: Analysis;
  outreach?: boolean;
}) {
  const [mode, M] = useState("Contracts"),
    [unit, U] = useState("Daily"),
    [hidden, H] = useState<number[]>([]),
    [pointer, P] = useState<number | null>(null);
  const period =
    a.daily.length > 730
      ? "Monthly"
      : a.daily.length > 120 && unit === "Daily"
        ? "Weekly"
        : unit;
  const rows = useMemo(() => series(a, period), [a, period]);
  const keys = outreach
    ? [8, 9, 10, 11]
    : mode === "Contracts"
      ? a.comparable
        ? [0, 7]
        : [0]
      : [4, 5];
  const names = [
    "Booked",
    "Leads",
    "Clients",
    "Conversion",
    "Collected",
    "Still due",
    "Meetings",
    "Prior period",
    "Calls",
    "Emails",
    "DMs",
    "Follow-ups",
  ];
  const fmt = (n: number) => (outreach ? String(n) : money(n));
  const values = keys.map((k) => rows.map((r) => r.values[k]));
  const peak = Math.max(...values.flat()),
    step = Math.pow(10, Math.floor(Math.log10(peak / 4 || 1))),
    max = Math.ceil(peak / 4 / step) * step * 4 || 4;
  const i =
    pointer === null ? null : Math.max(0, Math.min(rows.length - 1, pointer));
  const pos = (i: number) =>
    rows.length === 1 ? 50 : (i * 100) / (rows.length - 1);
  const columns = rows.length > 6 ? 5 : rows.length;
  return (
    <section className="trend">
      <div className="phead">
        <h2>{outreach ? "Outreach activity" : "Revenue performance"}</h2>
        <select
          aria-label="Chart interval"
          value={period}
          onChange={(e) => {
            U(e.target.value);
            P(null);
          }}
        >
          {["Daily", "Weekly", "Monthly"].map((x, j) => (
            <option
              key={x}
              disabled={
                j === 0 ? a.daily.length > 120 : j === 1 && a.daily.length > 730
              }
            >
              {x}
            </option>
          ))}
        </select>
      </div>
      <div className="legend">
        {keys.map((k, j) => (
          <button
            key={k}
            aria-pressed={!hidden.includes(k)}
            onClick={() =>
              H(
                hidden.includes(k)
                  ? hidden.filter((n) => n !== k)
                  : keys.filter((n) => !hidden.includes(n)).length > 1
                    ? [...hidden, k]
                    : hidden,
              )
            }
          >
            <i
              style={{
                borderColor: colors[j],
                borderStyle: j === 1 ? "dashed" : "solid",
              }}
            />
            {names[k]}
          </button>
        ))}
        {!outreach && (
          <select
            aria-label="Revenue breakdown"
            value={mode}
            onChange={(e) => {
              M(e.target.value);
              H([]);
            }}
          >
            <option>Contracts</option>
            <option>Collections</option>
          </select>
        )}
      </div>
      {!peak ? (
        <div className="nodata">
          No {outreach ? "outreach" : "revenue"} recorded in this range.
        </div>
      ) : (
        <div
          className="plot"
          role="slider"
          tabIndex={0}
          aria-label="Explore chart by interval using arrow keys"
          aria-valuemin={1}
          aria-valuemax={rows.length}
          aria-valuenow={(i ?? 0) + 1}
          aria-valuetext={
            label(rows[i ?? 0].date) +
            " " +
            keys
              .map((k, j) => names[k] + " " + fmt(values[j][i ?? 0]))
              .join(", ")
          }
          onPointerMove={(e) => {
            const b = e.currentTarget.getBoundingClientRect();
            P(Math.round(((e.clientX - b.left) / b.width) * (rows.length - 1)));
          }}
          onPointerLeave={() => P(null)}
          onFocus={() => P(0)}
          onBlur={() => P(null)}
          onKeyDown={(e) => {
            if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) {
              e.preventDefault();
              P(
                e.key === "Home"
                  ? 0
                  : e.key === "End"
                    ? rows.length - 1
                    : (i ?? 0) + (e.key === "ArrowRight" ? 1 : -1),
              );
            }
          }}
        >
          {[0, 1, 2, 3, 4].map((k) => (
            <div className="gridline" key={k} style={{ top: k * 25 + "%" }}>
              <span>
                {(outreach ? "" : "₹") +
                  Intl.NumberFormat("en-IN", {
                    notation: "compact",
                    maximumFractionDigits: 2,
                  }).format((max * (4 - k)) / 4)}
              </span>
            </div>
          ))}
          <svg
            viewBox="0 0 600 200"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="wash" x1="0" y1="0" x2="0" y2="1">
                <stop stopColor="#fff" stopOpacity=".17" />
                <stop offset="1" stopColor="#fff" stopOpacity=".01" />
              </linearGradient>
            </defs>
            {values.map((v, j) =>
              hidden.includes(keys[j]) ? null : (
                <g key={keys[j]}>
                  {!j && (
                    <path
                      fill="url(#wash)"
                      d={path(v, max, 600, 200) + " L600 200 L0 200Z"}
                    />
                  )}
                  <path
                    d={path(v, max, 600, 200)}
                    stroke={colors[j]}
                    strokeLinejoin="round"
                    strokeWidth={j ? 1.7 : 2.3}
                    vectorEffect="non-scaling-stroke"
                    strokeDasharray={j === 1 ? "5 4" : undefined}
                    fill="none"
                  />
                </g>
              ),
            )}
          </svg>
          {Array.from({ length: columns }, (_, j) => {
            const n = Math.round(
              (j * (rows.length - 1)) / Math.max(1, columns - 1),
            );
            return (
              <small
                key={j}
                style={{
                  left: pos(n) + "%",
                  transform: "translateX(-" + pos(n) + "%)",
                }}
              >
                {label(rows[n].date)}
              </small>
            );
          })}
          {(i !== null || rows.length === 1) && (
            <div className="cursor" style={{ left: pos(i ?? 0) + "%" }}>
              {keys.map(
                (k, j) =>
                  !hidden.includes(k) && (
                    <i
                      key={k}
                      style={{
                        background: colors[j],
                        bottom: (values[j][i ?? 0] / max) * 100 + "%",
                      }}
                    />
                  ),
              )}
              {i !== null && (
                <div
                  className="tip"
                  style={pos(i) > 50 ? { right: 8 } : { left: 8 }}
                >
                  <b>{label(rows[i].date)}</b>
                  {keys.map(
                    (k, j) =>
                      !hidden.includes(k) && (
                        <div key={k}>
                          {names[k]} · {fmt(values[j][i])}
                        </div>
                      ),
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
      <small>
        {outreach
          ? "Logged activities and completed follow-ups."
          : mode === "Contracts"
            ? "Current contract value by conversion date. " +
              (a.comparable
                ? "Dashed line compares the preceding equal period."
                : "Insufficient prior history for comparison.")
            : "Receipts by payment date vs current unpaid balances by conversion date."}
      </small>
      <details>
        <summary>Chart data</summary>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Starting</th>
                {keys.map((k) => (
                  <th key={k}>{names[k]}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.date}>
                  <td>{r.date}</td>
                  {keys.map((k) => (
                    <td key={k}>{fmt(r.values[k])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
