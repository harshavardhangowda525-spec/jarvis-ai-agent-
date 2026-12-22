"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Icon } from "./ui";

interface DesktopTask { id: string; goal: string; status: string; steps: { at?: string; say?: string; action?: string }[]; result: string | null; createdAt: string }

/** What JARVIS is doing on your laptop (its helper's jobs), with Stop. */
export function LaptopScreen() {
  const [tasks, setTasks] = useState<DesktopTask[] | null>(null);
  const [online, setOnline] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => {
      fetch("/api/desktop/tasks").then((r) => r.json()).then((j) => { if (alive && j?.ok) setTasks(j.data); }).catch(() => {});
      fetch("/api/desktop/tasks?status=1").then((r) => r.json()).then((j) => { if (alive && j?.ok) setOnline(!!j.data.online); }).catch(() => {});
    };
    load();
    const t = setInterval(() => { if (!document.hidden) void load(); }, 3000);
    return () => { alive = false; clearInterval(t); };
  }, []);
  const stop = (id: string) => fetch("/api/desktop/tasks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "stop", id }) }).catch(() => {});
  const current = tasks?.find((t) => t.status === "queued" || t.status === "running");

  return (
    <main className="m-shell">
      <header style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <Link href="/m/computers" aria-label="Back" className="m-icon-btn" style={{ background: "transparent" }}><Icon name="back" /></Link>
        <span style={{ flex: 1 }}><h1 className="m-h" style={{ fontWeight: 800, fontSize: 22 }}>Your laptop</h1><span style={{ fontSize: 12, color: "var(--m-dim)" }}>{online == null ? "Checking…" : online ? "JARVIS's helper is online" : "Offline — start JARVIS on the laptop"}</span></span>
        <span className={`m-dot ${online ? "on" : "off"}`} />
      </header>

      {current ? (
        <div className="m-live m-rise" style={{ marginTop: 14, padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
          <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: ".08em", color: "#a5f3fc" }}>{current.status === "queued" ? "WAITING FOR THE LAPTOP" : "WORKING ON YOUR SCREEN"}</span>
          <b className="m-h" style={{ fontSize: 17 }}>{current.goal}</b>
          <span className="m-bar indet"><span /></span>
          <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13, maxHeight: 220, overflowY: "auto" }}>
            {current.steps.slice(-8).map((s, i) => <span key={i} style={{ color: "var(--m-dim)" }}>• {s.say || s.action}</span>)}
          </div>
          <button type="button" className="m-btn danger" onClick={() => stop(current.id)}>Stop</button>
        </div>
      ) : <p className="m-rise" style={{ marginTop: 18, color: "var(--m-dim)" }}>Nothing running on the laptop right now. Ask JARVIS with Run on → My laptop.</p>}

      <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 8 }}>
        {(tasks ?? []).filter((t) => t !== current).slice(0, 6).map((t) => (
          <div key={t.id} className="m-glass" style={{ padding: "10px 12px", borderRadius: 16, boxShadow: "none", fontSize: 13, display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><b style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.goal}</b><span style={{ color: "var(--m-faint)", flex: "none" }}>{t.status}</span></span>
            {t.result && <span style={{ color: "var(--m-dim)" }}>{t.result}</span>}
          </div>
        ))}
      </div>
    </main>
  );
}
