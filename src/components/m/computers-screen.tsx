"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Icon } from "./ui";
import { cloudTasks, getRunOn, setRunOn as saveRunOn, type RunOn, type SavedCloudTask } from "./store";
import { useComputers } from "./use-computers";

const RUN_ON: { v: RunOn; label: string }[] = [{ v: "auto", label: "Auto" }, { v: "cloud", label: "Cloud PC" }, { v: "laptop", label: "My laptop" }];

/** B3 · JARVIS's two computers and where it should work. */
export function ComputersScreen() {
  const c = useComputers();
  const [runOn, setRunOnState] = useState<RunOn>("auto");
  const [tasks, setTasks] = useState<SavedCloudTask[]>([]);
  useEffect(() => { setRunOnState(getRunOn()); setTasks(cloudTasks()); }, []);
  const pick = (v: RunOn) => { setRunOnState(v); saveRunOn(v); };

  return (
    <main className="m-shell">
      <header style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <Link href="/m" aria-label="Back" className="m-icon-btn" style={{ background: "transparent" }}><Icon name="back" /></Link>
        <h1 className="m-h" style={{ fontWeight: 800, fontSize: 26 }}>Computers</h1>
      </header>

      <section className="m-rise" style={{ marginTop: 10 }}>
        <div style={{ fontSize: 12, fontWeight: 600, letterSpacing: ".08em", color: "var(--m-dim)" }}>WHERE SHOULD I WORK?</div>
        <div role="group" aria-label="Where JARVIS works" className="m-seg m-glass" style={{ marginTop: 8, padding: 4, boxShadow: "none" }}>
          {RUN_ON.map((o) => <button key={o.v} type="button" aria-pressed={runOn === o.v} onClick={() => pick(o.v)} style={{ minHeight: 40, fontSize: 13 }}>{o.label}</button>)}
        </div>
        <p style={{ margin: "10px 2px 0", fontSize: 13, color: "var(--m-dim)" }}>
          Auto uses your laptop when a task needs your logins or Chrome extensions. Everything else runs on my cloud PC, and so does every task while your laptop is off.
        </p>
      </section>

      <div className="m-glass m-rise" style={{ marginTop: 16, padding: 14, borderRadius: 26, display: "flex", flexDirection: "column", gap: 12, borderColor: "rgba(34,211,238,.35)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span style={{ width: 44, height: 44, borderRadius: 14, background: "linear-gradient(135deg,#22d3ee,#818cf8)", display: "grid", placeItems: "center" }}><Icon name="cloud" stroke="#05040a" /></span>
          <span style={{ flex: 1 }}><b className="m-h" style={{ fontSize: 17 }}>JARVIS Cloud PC</b><br /><span style={{ fontSize: 12, color: "var(--m-dim)" }}>Cloud browser · always on · Hyperbrowser</span></span>
          <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 600 }}><span className={`m-dot ${c?.cloud ? "on" : "off"}`} />{c ? (c.cloud ? "Ready" : "Not set up") : "…"}</span>
        </div>
        {c && !c.cloud && <p style={{ margin: 0, fontSize: 13, color: "#fde68a" }}>Add HYPERBROWSER_API_KEY to JARVIS (npm run set-key) to switch it on.</p>}
        {tasks.length > 0 ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {tasks.slice(0, 5).map((t) => (
              <Link key={t.id} href={`/m/cloud?id=${encodeURIComponent(t.id)}`} style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 13, padding: "8px 10px", borderRadius: 14, background: "rgba(255,255,255,.05)" }}>
                <span style={{ flex: 1, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{t.goal}</span>
                <span style={{ color: "var(--m-faint)", flex: "none" }}>{new Date(t.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} ›</span>
              </Link>
            ))}
          </div>
        ) : <span style={{ fontSize: 13, color: "var(--m-faint)" }}>No cloud tasks yet — ask me something like &quot;compare 3 gym websites in Indiranagar&quot;.</span>}
      </div>

      <Link href="/m/laptop" className="m-glass m-rise" style={{ marginTop: 12, padding: 14, borderRadius: 26, display: "flex", flexDirection: "column", gap: 12 }}>
        <span style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span style={{ width: 44, height: 44, borderRadius: 14, background: "rgba(255,255,255,.12)", display: "grid", placeItems: "center" }}><Icon name="laptop" /></span>
          <span style={{ flex: 1 }}><b className="m-h" style={{ fontSize: 17 }}>Your laptop</b><br /><span style={{ fontSize: 12, color: "var(--m-dim)" }}>Your Chrome, logins, extensions</span></span>
          <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 600 }}><span className={`m-dot ${c?.laptop ? "on" : "off"}`} />{c ? (c.laptop ? "Online" : "Offline") : "…"}</span>
        </span>
        <span style={{ fontSize: 13, color: "var(--m-dim)" }}>{c?.laptop ? "See what JARVIS is doing on it ›" : "Start JARVIS on the laptop (start-jarvis.cmd) to use it."}</span>
      </Link>
    </main>
  );
}
