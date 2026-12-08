"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Icon, Orb } from "./ui";
import { greeting } from "./store";
import { useCloudTask, useComputers, useLatestCloudTask } from "./use-computers";

const IDEAS = ["Plan my evening", "Open DARWIN's best leads", "What did I do yesterday?"];

/** B1 · the opening screen. */
export function HomeScreen() {
  const computers = useComputers();
  const latest = useLatestCloudTask();
  const { task } = useCloudTask(latest && Date.now() - latest.at < 6 * 3600_000 ? latest.id : null, 5000);
  const [hello, setHello] = useState("Hello");
  useEffect(() => setHello(greeting()), []);
  const running = task && (task.status === "running" || task.status === "pending");
  const online = computers ? [computers.cloud && "Cloud PC", computers.laptop && "laptop"].filter(Boolean).join(" + ") : "";

  return (
    <main className="m-shell">
      <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", paddingTop: 6 }}>
        <span className="m-h" style={{ fontWeight: 800, fontSize: 18, letterSpacing: ".18em" }}>JARVIS</span>
        <Link href="/m/computers" className="m-pill m-glass" style={{ boxShadow: "none" }}>
          <span className={`m-dot ${online ? "on" : "off"}`} />
          {computers ? (online ? `${online[0].toUpperCase()}${online.slice(1)} online` : "No computer online") : "Checking…"}
        </Link>
      </header>

      <div style={{ height: 290, display: "grid", placeItems: "center" }}>
        <Link href="/m/call" aria-label="Call JARVIS"><Orb size={220} /></Link>
      </div>

      <section className="m-rise">
        <div style={{ fontSize: 13, fontWeight: 600, color: "var(--m-faint)", letterSpacing: ".06em" }}>{hello.toUpperCase()}</div>
        <h1 className="m-h" style={{ fontWeight: 700, fontSize: 32, lineHeight: 1.12, marginTop: 6 }}>What should I take off your plate?</h1>
      </section>

      {running && latest ? (
        <Link href={`/m/cloud?id=${encodeURIComponent(latest.id)}`} className="m-glass m-rise" style={{ marginTop: 20, padding: "14px 16px", borderRadius: 24, display: "flex", flexDirection: "column", gap: 10 }}>
          <span style={{ display: "flex", justifyContent: "space-between", fontSize: 12, fontWeight: 600, color: "var(--m-dim)" }}><span>ON MY CLOUD PC NOW</span><span>Watch ›</span></span>
          <span className="m-h" style={{ fontSize: 17, fontWeight: 700, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{latest.goal}</span>
          <span className="m-bar indet"><span /></span>
        </Link>
      ) : (
        <Link href="/m/chat" className="m-glass m-rise" style={{ marginTop: 20, padding: "14px 16px", borderRadius: 24, display: "flex", alignItems: "center", gap: 12 }}>
          <span style={{ width: 40, height: 40, borderRadius: 14, background: "var(--m-iris)", display: "grid", placeItems: "center" }}><Icon name="chat" size={20} stroke="#05040a" /></span>
          <span style={{ flex: 1 }}><b className="m-h" style={{ fontSize: 16 }}>Message JARVIS</b><br /><span style={{ fontSize: 13, color: "var(--m-dim)" }}>Type a task — I&apos;ll do it on a computer</span></span>
        </Link>
      )}

      <div style={{ marginTop: 12, display: "flex", gap: 8, flexWrap: "wrap" }} className="m-rise">
        {IDEAS.map((q) => <Link key={q} href={`/m/chat?q=${encodeURIComponent(q)}`} className="m-chip">{q}</Link>)}
      </div>

      <nav aria-label="Main" className="m-glass" style={{ marginTop: "auto", padding: 8, borderRadius: 32, display: "flex", alignItems: "center", position: "relative", top: 4 }}>
        <Link href="/m/chat" style={{ flex: 1, minHeight: 52, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 3, fontSize: 11, fontWeight: 600 }}><Icon name="chat" />Chat</Link>
        <Link href="/m/call" aria-label="Call JARVIS" className="m-spin" style={{ width: 64, height: 64, borderRadius: "50%", background: "var(--m-iris)", display: "grid", placeItems: "center", boxShadow: "0 0 30px rgba(129,140,248,.6)" }}>
          <span style={{ width: 54, height: 54, borderRadius: "50%", background: "rgba(5,4,10,.55)", display: "grid", placeItems: "center" }}><span style={{ display: "grid", animation: "m-spin 8s linear infinite reverse" }}><Icon name="mic" stroke="#fff" /></span></span>
        </Link>
        <Link href="/m/computers" style={{ flex: 1, minHeight: 52, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 3, fontSize: 11, fontWeight: 600 }}><Icon name="laptop" />Computers</Link>
      </nav>
    </main>
  );
}
