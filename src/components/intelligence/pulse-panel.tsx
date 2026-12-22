"use client";

import { useCallback, useEffect, useState } from "react";

/** Pulse CRM: the exact messages waiting for your first OK, then what JARVIS sent, the replies and the handovers. */
type Row = { id: string; client: string; contact: string | null; channel: string; to: string; note: string | null; text: string; status: string; outcome: string | null; handover: string | null; lastReply: string | null; unreported: number; skipped: string | null; updatedAt: string };
interface Pulse { connected: boolean; approved: boolean; paused: boolean; lastRunAt: string | null; lastError: string | null; drafts: Row[]; recent: Row[] }

const call = async <T,>(body?: unknown): Promise<T> => {
  const r = await fetch("/api/pulse", body === undefined ? { cache: "no-store" } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j?.ok) throw new Error(j?.error || `Request failed (${r.status})`);
  return j.data as T;
};

export function PulsePanel({ flash }: { flash: (m: string) => void }) {
  const [p, setP] = useState<Pulse | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { try { setP(await call<Pulse>()); setErr(null); } catch (e) { setErr((e as Error).message); } }, []);
  useEffect(() => { void load(); const t = setInterval(() => { if (!document.hidden) void load(); }, 30_000); return () => clearInterval(t); }, [load]);
  const act = async (body: Record<string, unknown>, done: string) => {
    setBusy(true);
    try { const r = await call<{ error?: string }>(body); flash(r.error ? `Pulse: ${r.error}` : done); await load(); } catch (e) { flash((e as Error).message); } finally { setBusy(false); }
  };
  const state = !p ? "Loading…" : !p.connected ? "Not connected" : p.paused ? "Paused" : p.approved ? "Running on its own" : "Waiting for your first OK";

  return (
    <section className="ig-panel ig-in">
      <div className="ig-ph">
        <h2>Pulse follow-ups</h2>
        <span className="ig-dim">{state}{p?.lastRunAt ? ` · last check ${new Date(p.lastRunAt).toLocaleString("en-IN")}` : ""} · WhatsApp and email only, never calls</span>
        {p?.connected && <span className="ig-row" style={{ marginLeft: "auto" }}>
          <button className="ig-link" disabled={busy} onClick={() => act({ action: "run" }, "Pulse checked.")}>Check now</button>
          <button className="ig-link" disabled={busy} onClick={() => act({ action: p.paused ? "resume" : "pause" }, p.paused ? "Pulse resumed." : "Pulse paused.")}>{p.paused ? "Resume" : "Pause"}</button>
        </span>}
      </div>
      {err && <p className="attn">Couldn&apos;t load Pulse: {err}</p>}
      {p?.lastError && <p className="attn">Last check: {p.lastError}</p>}
      {p && !p.connected && <p className="ig-dim">Add PULSE_API_KEY on the laptop with <code>npm run set-key</code>, then restart JARVIS.</p>}
      {p?.connected && (p.drafts.length ? <>
        <ul className="ig-list">{p.drafts.map((d) => (
          <li key={d.id} className="ic-card attn-b">
            <b>{d.contact ? `${d.contact} · ${d.client}` : d.client}</b>
            <span className="ig-dim">{d.channel} → {d.to}{d.note ? ` · your note: ${d.note}` : ""}</span>
            <p className="ic-body">{d.text}</p>
            <button className="ig-link" disabled={busy} onClick={() => act({ action: "decline", id: d.id }, "That one won't be sent.")}>Don&apos;t send this one</button>
          </li>))}</ul>
        {!p.approved && <button className="ig-btn" disabled={busy || p.paused} onClick={() => { if (confirm(`Send these ${p.drafts.length} message(s) exactly as shown? After this, JARVIS sends new Pulse follow-ups by itself.`)) void act({ action: "approve" }, "Approved. JARVIS is sending them now."); }}>Approve and send {p.drafts.length}</button>}
      </> : <p className="ig-empty">No messages waiting.</p>)}
      {!!p?.recent.length && <><h4 className="ig-k">Log</h4><ul className="ig-list">{p.recent.slice(0, 12).map((r) => (
        <li key={r.id}><b>{r.contact || r.client}</b> {r.channel} · {r.outcome ?? r.status}
          {r.text && <span className="ig-dim">{r.text}</span>}
          {r.lastReply && <span>Replied: “{r.lastReply}”</span>}
          {r.handover && <span className="attn">For you: {r.handover}</span>}
          {r.skipped && <span className="attn">Pulse refused the report: {r.skipped}</span>}
          {r.unreported > 0 && <span className="ig-dim">Report still to reach Pulse</span>}
        </li>))}</ul></>}
    </section>
  );
}
