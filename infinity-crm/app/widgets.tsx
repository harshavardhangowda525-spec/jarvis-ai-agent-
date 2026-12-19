"use client";
import { useEffect, useState, useMemo } from "react";
import {FileUp} from 'lucide-react'
import {display} from '../lib/model'
import {columns,suggest,convert,csv} from '../lib/csv'
import Papa from 'papaparse'
export function download(name: string, body: string | Blob) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    typeof body === "string" ? new Blob([body]) : body,
  );
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
export function Brand(){return <div className="brand"><svg viewBox="0 0 64 36" aria-hidden="true"><defs><linearGradient id="silver"><stop stopColor="#888"/><stop offset=".25" stopColor="white"/><stop offset=".52" stopColor="#929292"/><stop offset=".82" stopColor="#fff"/><stop offset="1" stopColor="#aaa"/></linearGradient></defs>
{[0,1,2,3,4,5,6,7].map(i=><path key={i} d="M32 18C24 9 20 5 15 5C0 5 0 31 15 31C27 31 36 5 49 5C64 5 64 31 49 31C43 31 39 26 32 18" fill="none" transform={'translate(0 '+(i-3.5)*.95+')'} stroke="url(#silver)" strokeWidth="1.8" opacity={i===7?.55:.97}/>)}</svg>Infinity <small>CRM</small></div>}
export function Countdown({ due }: any) {
  const [now, set] = useState(Date.now());
  useEffect(() => {
    const i = setInterval(() => set(Date.now()), 1000);
    return () => clearInterval(i);
  }, []);
  const s = Math.max(0, Math.floor((+new Date(due) - now) / 1000));
  return (
    <div
      className="countdownRing"
      style={{
        background:
          "conic-gradient(#eee " + (s % 3600) / 36 + "%,#444 0)",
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
