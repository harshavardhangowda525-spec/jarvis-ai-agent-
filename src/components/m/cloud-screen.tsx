"use client";

import Link from "next/link";
import { useState } from "react";
import { Icon } from "./ui";
import { useCloudTask } from "./use-computers";
import { cloudTasks } from "./store";

/** B4 · watch JARVIS's cloud PC work, live, and stop it. */
export function CloudScreen({ id }: { id: string | null }) {
  const { task, error } = useCloudTask(id);
  const [stopping, setStopping] = useState(false);
  const saved = id ? cloudTasks().find((t) => t.id === id) : undefined;
  const live = task?.liveUrl ?? saved?.liveUrl ?? null;
  const running = !task || task.status === "running" || task.status === "pending";

  const stop = async () => {
    if (!id) return;
    setStopping(true);
    await fetch(`/api/cloud/tasks/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => {});
    setStopping(false);
  };

  return (
    <main className="m-shell">
      <header style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <Link href="/m/chat" aria-label="Back to chat" className="m-icon-btn" style={{ background: "transparent" }}><Icon name="back" /></Link>
        <span style={{ flex: 1 }}><h1 className="m-h" style={{ fontWeight: 800, fontSize: 22 }}>Cloud PC · live</h1><span style={{ fontSize: 12, color: "var(--m-dim)" }}>JARVIS&apos;s own browser in the cloud</span></span>
        <span className="m-pill" style={{ background: running ? "rgba(251,113,133,.14)" : "rgba(255,255,255,.08)", border: `1px solid ${running ? "rgba(251,113,133,.45)" : "rgba(255,255,255,.16)"}`, fontSize: 11 }}>
          <span className={`m-dot ${running ? "live" : "off"}`} />{running ? "LIVE" : (task?.status ?? "").toUpperCase()}
        </span>
      </header>

      {!id ? <p style={{ marginTop: 20, color: "var(--m-dim)" }}>No task picked. Open one from Computers.</p> : (
        <>
          <div className="m-live" style={{ marginTop: 12, aspectRatio: "16 / 11", width: "100%" }}>
            {live && running ? (
              <iframe src={live} title="JARVIS's cloud PC, live" style={{ width: "100%", height: "100%", border: 0 }} allow="clipboard-read; clipboard-write" />
            ) : (
              <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "var(--m-dim)", fontSize: 14, padding: 20, textAlign: "center" }}>
                {running ? "Starting the cloud browser…" : "The session has ended."}
              </div>
            )}
          </div>
          {live && running && <a href={live} target="_blank" rel="noreferrer" style={{ alignSelf: "flex-end", marginTop: 8, fontSize: 13, color: "#a5f3fc", display: "inline-flex", gap: 6, alignItems: "center" }}>Open full screen <Icon name="external" size={14} /></a>}

          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0,1fr))", gap: 8, marginTop: 10 }}>
            <Link href="/m/chat" className="m-btn m-glass" style={{ display: "grid", placeItems: "center", boxShadow: "none" }}>Back to chat</Link>
            <button type="button" className="m-btn danger" onClick={stop} disabled={!running || stopping}>{stopping ? "Stopping…" : "Stop"}</button>
          </div>

          <div className="m-glass m-rise" style={{ marginTop: 12, padding: "12px 14px", borderRadius: 22, display: "flex", flexDirection: "column", gap: 8, fontSize: 14 }}>
            <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: ".08em", color: "#a5f3fc" }}>{running ? "WORKING" : task?.status === "completed" ? "DONE" : "STOPPED"}</span>
            {saved?.goal && <span style={{ color: "var(--m-dim)" }}>{saved.goal}</span>}
            {running && <><span className="m-shimmer" style={{ fontWeight: 600 }}>{task?.steps ? `Step ${task.steps}…` : "Getting started…"}</span><span className="m-bar indet"><span /></span></>}
            {task?.result && <span style={{ whiteSpace: "pre-wrap" }}>{task.result}</span>}
            {(task?.error || error) && <span style={{ color: "#fecdd3" }}>{task?.error ?? error}</span>}
          </div>
        </>
      )}
    </main>
  );
}
