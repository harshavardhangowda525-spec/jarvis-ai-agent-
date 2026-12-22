"use client";

import { useCallback, useEffect, useState } from "react";
import { CountUp } from "@/components/instagram/motion";
import { IG_CSS } from "@/components/instagram/styles";
import { PulsePanel } from "./pulse-panel";

/**
 * INTELLIGENCE CENTRE — what proactive JARVIS watched, prepared and is waiting on you for, plus every limit on it.
 * Settings changed here are yours (signed in). JARVIS itself can only make them safer.
 */
type Notice = { id: string; kind: string; priority: number; title: string; body: string; spoken: string; status: string; createdAt: string; deliveredAt: string | null; data: { prepared?: { name: string; to: string; text: string }[]; action?: string; domain?: string; sources?: { label: string; url?: string }[]; executedAt?: string } | null };
type Usage = { day: string; today: { calls: number; cost: number; inTok: number; outTok: number }; month: { calls: number; cost: number }; byFeature: Record<string, { calls: number; cost: number }>; estimated: boolean };
type Settings = {
  paused: boolean; levels: Record<string, number>; workflows: { id: string; domain: string; action: string; limitPerDay: number; conditions: string; approvedAt: string }[];
  quietHours: string; focusUntil: string | null; speakThreshold: number; maxInterruptionsPerDay: number; morningBriefing: string; eveningReport: string;
  dailyAiBudgetUsd: number; monthlyAiCapUsd: number; retentionDays: number; monthlySalesTarget: number | null; interruptions: { day: string; count: number };
};
interface Data {
  settings: Settings; levelNames: Record<string, string>; domains: string[]; tz: string;
  notices: Notice[]; usage: Usage;
  approvals: { approvals: { kind: string; id: string; agent?: string; title: string; proposes?: string; createdAt: string }[] } | null;
  activity: { id: string; timestamp: string; agent: string; action: string; result: string | null; status: string; importance: number; category: string }[];
  schedule: { key: string; label: string; every: string; lastRun: string | null }[];
}

const api = async <T,>(body?: unknown): Promise<T> => {
  const r = await fetch("/api/proactive", body === undefined ? { cache: "no-store" } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j?.ok) throw new Error(j?.error || `Request failed (${r.status})`);
  return j.data as T;
};
const ago = (iso: string | null) => {
  if (!iso) return "never";
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};
const usd = (n: number) => `$${n.toFixed(n < 1 ? 3 : 2)}`;
const KIND_GROUP: Record<string, string> = { opportunity: "Opportunities", market: "Opportunities", risk: "Upcoming risks", deadline: "Upcoming risks", meeting: "Upcoming risks", issue: "Upcoming risks", budget: "Upcoming risks" };

export function IntelligenceCenter() {
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [draft, setDraft] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { const x = await api<Data>(); setD(x); setErr(null); setDraft((cur) => cur ?? x.settings); } catch (e) { setErr((e as Error).message); }
  }, []);
  useEffect(() => { void load(); const t = setInterval(() => { if (!document.hidden) void load(); }, 30_000); return () => clearInterval(t); }, [load]);
  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(null), 4500); };
  const act = async (body: Record<string, unknown>, done: string) => {
    setBusy(true);
    try { await api(body); flash(done); await load(); } catch (e) { flash((e as Error).message); } finally { setBusy(false); }
  };
  const saveSettings = async (patch: Partial<Settings>) => {
    setBusy(true);
    try { const r = await api<{ settings: Settings }>({ action: "settings", settings: patch }); setDraft(r.settings); flash("Saved."); await load(); } catch (e) { flash((e as Error).message); } finally { setBusy(false); }
  };

  const s = d?.settings;
  const prepared = d?.notices.filter((n) => n.data?.action && !n.data.executedAt && n.status !== "dismissed") ?? [];
  const done = d?.notices.filter((n) => n.data?.executedAt) ?? [];
  const groups = d ? d.notices.filter((n) => !n.data?.action).reduce<Record<string, Notice[]>>((acc, n) => { const g = KIND_GROUP[n.kind] ?? "Updates"; (acc[g] ??= []).push(n); return acc; }, {}) : {};
  const budgetPct = d && s ? Math.min(100, (d.usage.today.cost / Math.max(0.0001, s.dailyAiBudgetUsd)) * 100) : 0;

  return (
    <div className="ig">
      <style>{IG_CSS + IC_CSS}</style>
      {toast && <div className="ig-toast" role="status">{toast}</div>}

      <header className="ig-head ig-in ic-head">
        <div><h1>Intelligence Centre</h1><p className="ig-dim">{d ? `Watching CRM, messages, meetings, projects, market and Instagram · ${d.tz}` : "Loading…"}</p></div>
        <div><span className="ig-k">Interruptions today</span><b className="ig-mono">{s ? `${s.interruptions.day === d!.usage.day ? s.interruptions.count : 0} / ${s.maxInterruptionsPerDay}` : "—"}</b></div>
        <div><span className="ig-k">AI spend today (estimate)</span><b className="ig-mono">{d ? usd(d.usage.today.cost) : "—"}</b><span className="ic-meter"><i style={{ transform: `scaleX(${budgetPct / 100})`, background: budgetPct >= 80 ? "var(--amber)" : "var(--cy)" }} /></span></div>
        <div className="ig-controls">
          <button className="ig-btn" disabled={busy} onClick={() => act({ action: "run" }, "Checked everything now.")}>Check now</button>
          <button className="ig-btn" disabled={busy} onClick={() => act({ action: "briefing", when: new Date().getHours() < 14 ? "morning" : "evening" }, "Briefing ready — it's in the list.")}>Briefing</button>
          <button className={`ic-pause ${s?.paused ? "on" : ""}`} disabled={busy || !s} onClick={() => { if (s?.paused ? confirm("Resume proactive JARVIS?") : true) void saveSettings({ paused: !s?.paused }); }}>{s?.paused ? "PAUSED · resume" : "PAUSE EVERYTHING"}</button>
        </div>
      </header>

      {err && <div className="ig-err">Couldn&apos;t load: {err} <button className="ig-link" onClick={() => void load()}>Try again</button></div>}
      {!d && !err && <div className="ig-skel" aria-busy="true"><i /><i /></div>}

      <PulsePanel flash={flash} />
      {d && s && <>
        <div className="ig-two">
          <section className="ig-panel ig-in" style={{ ["--i" as string]: 1 }}>
            <div className="ig-ph"><h2>Prepared — waiting for you</h2></div>
            {prepared.length ? prepared.map((n) => (
              <article key={n.id} className="ic-card attn-b">
                <h3>{n.title}</h3>
                <p className="ic-body">{n.body}</p>
                {n.data?.prepared?.length ? <details><summary className="ig-link">{n.data.prepared.length} drafted message{n.data.prepared.length === 1 ? "" : "s"}</summary><ul className="ig-list">{n.data.prepared.map((p, i) => <li key={i}><b>{p.name}</b> <span className="ig-dim">{p.to}</span><span>{p.text}</span></li>)}</ul></details> : null}
                <div className="ig-row">
                  <button className="ig-btn" disabled={busy} onClick={() => { if (confirm(`Approve: ${n.title}?`)) void act({ action: "approve", id: n.id }, "Approved and carried out."); }}>Approve</button>
                  <button className="ig-link" disabled={busy} onClick={() => { const note = prompt("Why not? (JARVIS remembers this)") ?? undefined; void act({ action: "reject", id: n.id, note }, "Rejected — JARVIS will remember."); }}>Reject</button>
                </div>
              </article>)) : <p className="ig-empty">Nothing prepared right now.</p>}
            {d.approvals?.approvals.length ? <><h4 className="ig-k">Other approvals ({d.approvals.approvals.length})</h4><ul className="ig-list">{d.approvals.approvals.slice(0, 6).map((a) => <li key={a.kind + a.id}><b>{a.title}</b> <span className="ig-dim">{a.agent ?? a.kind} · {ago(a.createdAt)}</span></li>)}</ul><a href="/dashboard/activity">Open the approval center</a></> : null}
          </section>

          <section className="ig-panel ig-in" style={{ ["--i" as string]: 2 }}>
            <div className="ig-ph"><h2>Updates</h2></div>
            {Object.keys(groups).length ? Object.entries(groups).map(([g, ns]) => (
              <div key={g}><h4 className="ig-k">{g}</h4>{ns.slice(0, 8).map((n) => (
                <article key={n.id} className={`ic-card ${n.priority >= 4 ? "attn-b" : ""} ${n.status !== "pending" ? "seen" : ""}`}>
                  <div className="ig-row"><b>{n.title}</b><span className="ig-dim">{ago(n.createdAt)} · {n.status}</span></div>
                  <p className="ic-body">{n.body}</p>
                  {n.data?.sources?.length ? <div className="ig-row">{n.data.sources.map((x, i) => x.url ? <a key={i} href={x.url} target="_blank" rel="noreferrer">{x.label}</a> : <span key={i}>{x.label}</span>)}</div> : null}
                  {n.status === "pending" && <button className="ig-link" onClick={() => act({ action: "dismiss", id: n.id }, "Dismissed.")}>dismiss</button>}
                </article>))}</div>)) : <p className="ig-empty">Nothing new. JARVIS stays quiet until something matters.</p>}
          </section>
        </div>

        <div className="ig-two">
          <section className="ig-panel ig-in" style={{ ["--i" as string]: 3 }}>
            <div className="ig-ph"><h2>Live activity</h2></div>
            <ul className="ig-list ic-feed">{d.activity.map((a) => <li key={a.id} className={a.status === "failed" ? "attn" : ""}><span className="ig-dim">{new Date(a.timestamp).toLocaleTimeString("en-IN", { timeZone: d.tz, hour: "2-digit", minute: "2-digit" })} · {a.agent}</span>{a.action}{a.result ? <span className="ig-dim">{a.result}</span> : null}</li>)}</ul>
            {done.length ? <><h4 className="ig-k">Completed by JARVIS</h4><ul className="ig-list">{done.slice(0, 6).map((n) => <li key={n.id}>{n.title} <span className="ig-dim">{ago(n.data!.executedAt!)}</span></li>)}</ul></> : null}
          </section>

          <section className="ig-panel ig-in" style={{ ["--i" as string]: 4 }}>
            <div className="ig-ph"><h2>Schedule</h2><span className="ig-dim">checks run every 5 minutes while the laptop is on</span></div>
            <table className="ig-table"><tbody>{d.schedule.map((x) => <tr key={x.key}><td>{x.label} <span className="ig-dim">every {x.every}</span></td><td>{ago(x.lastRun)}</td></tr>)}</tbody></table>
            <h4 className="ig-k">AI usage this month (estimate)</h4>
            <div className="ig-stats ic-usage">
              <div className="ig-stat"><span className="ig-k">Calls today</span><b><CountUp value={d.usage.today.calls} /></b></div>
              <div className="ig-stat"><span className="ig-k">Today</span><b>{usd(d.usage.today.cost)}</b><span className="ig-dim">of {usd(s.dailyAiBudgetUsd)}</span></div>
              <div className="ig-stat"><span className="ig-k">Month</span><b>{usd(d.usage.month.cost)}</b><span className="ig-dim">cap {usd(s.monthlyAiCapUsd)}</span></div>
            </div>
            <table className="ig-table"><tbody>{Object.entries(d.usage.byFeature).sort((a, b) => b[1].cost - a[1].cost).map(([f, v]) => <tr key={f}><td>{f.replace(/_/g, " ")}</td><td>{v.calls} calls · {usd(v.cost)}</td></tr>)}</tbody></table>
            <p className="ig-dim">Plan-based brains (Claude, Gemini, Codex on your plans) and local models count as $0. Over budget, JARVIS only uses those.</p>
          </section>
        </div>

        {draft && <section className="ig-panel ig-in" style={{ ["--i" as string]: 5 }}>
          <div className="ig-ph"><h2>Autonomy &amp; limits</h2><span className="ig-dim">Only you can raise these. By voice, JARVIS can only make them safer.</span></div>
          <div className="ic-levels">{d.domains.map((dm) => (
            <label key={dm}><span className="ig-k">{dm}</span>
              <select value={draft.levels[dm] ?? 2} onChange={(e) => setDraft({ ...draft, levels: { ...draft.levels, [dm]: Number(e.target.value) } })}>
                {[1, 2, 3, 4].map((l) => <option key={l} value={l}>{l} · {d.levelNames[l] ?? ""}</option>)}
              </select>
            </label>))}</div>
          <div className="ic-form">
            {([["quietHours", "Quiet hours (e.g. 22-8)", "text"], ["morningBriefing", "Morning briefing", "time"], ["eveningReport", "Evening report", "time"], ["speakThreshold", "Speak at priority ≥ (1–5)", "number"], ["maxInterruptionsPerDay", "Max interruptions a day", "number"], ["dailyAiBudgetUsd", "Daily AI budget ($)", "number"], ["monthlyAiCapUsd", "Monthly AI cap ($)", "number"], ["retentionDays", "Keep data (days)", "number"], ["monthlySalesTarget", "Monthly sales target (₹)", "number"]] as [keyof Settings, string, string][]).map(([k, label, type]) => (
              <label key={k}><span className="ig-k">{label}</span>
                <input type={type} step={type === "number" ? "any" : undefined} value={(draft[k] as string | number | null) ?? ""} onChange={(e) => setDraft({ ...draft, [k]: type === "number" ? (e.target.value === "" ? null : Number(e.target.value)) : e.target.value })} />
              </label>))}
            <label><span className="ig-k">Focus mode until</span><input type="datetime-local" value={draft.focusUntil ? draft.focusUntil.slice(0, 16) : ""} onChange={(e) => setDraft({ ...draft, focusUntil: e.target.value ? new Date(e.target.value).toISOString() : null })} /></label>
          </div>
          <h4 className="ig-k">Pre-approved workflows (level 4)</h4>
          {draft.workflows.length ? <ul className="ig-list">{draft.workflows.map((w) => <li key={w.id}><b>{w.domain} · {w.action}</b> <span className="ig-dim">up to {w.limitPerDay}/day · {w.conditions}</span><button className="ig-link" onClick={() => setDraft({ ...draft, workflows: draft.workflows.filter((x) => x.id !== w.id) })}>remove</button></li>)}</ul> : <p className="ig-dim">None. Everything consequential asks you first.</p>}
          <button className="ig-link" onClick={() => { const action = prompt("Workflow action (e.g. send_followups)"); if (!action) return; const domain = prompt(`Domain (${d.domains.join(", ")})`, "crm") ?? "crm"; if (!d.domains.includes(domain)) return flash("Unknown domain."); const conditions = prompt("Conditions (e.g. only existing clients)") ?? ""; setDraft({ ...draft, workflows: [...draft.workflows, { id: `wf_${Date.now().toString(36)}`, domain, action, limitPerDay: 5, conditions, approvedAt: new Date().toISOString() }] }); }}>+ add workflow</button>
          <div className="ig-row" style={{ marginTop: 12 }}>
            <button className="ig-btn" disabled={busy} onClick={() => { const { interruptions: _i, ...patch } = draft; void _i; const p = patch as Partial<Settings>; delete (p as Record<string, unknown>).lastRuns; void saveSettings(p); }}>Save settings</button>
            <button className="ig-link" onClick={() => setDraft(s)}>Reset</button>
          </div>
        </section>}
      </>}
    </div>
  );
}

const IC_CSS = `
.ic-head{grid-template-columns:1.4fr 1fr 1fr auto}
.ic-meter{display:block;width:140px;height:4px;background:rgba(255,255,255,.08);border-radius:2px;margin-top:4px;overflow:hidden}.ic-meter i{display:block;height:100%;transform-origin:left;transition:transform .6s ease}
.ic-pause{font-family:"Barlow Condensed",sans-serif;letter-spacing:.08em;font-size:15px;padding:8px 16px;border-radius:10px;border:1px solid rgba(255,122,122,.6);background:rgba(255,122,122,.12);color:#ffd6d6;cursor:pointer}
.ic-pause.on{background:var(--amber);border-color:var(--amber);color:#1a1000}
.ic-card{border:1px solid var(--line);border-radius:10px;padding:10px 12px;margin-bottom:8px;background:rgba(255,255,255,.02)}
.ic-card.attn-b{border-color:rgba(255,181,71,.45)}.ic-card.seen{opacity:.7}
.ic-card h3{font-size:17px}
.ic-body{white-space:pre-wrap;margin:6px 0;color:#cfe0f2;font-size:13px}
.ic-feed{max-height:420px;overflow:auto}.ic-feed li{display:flex;flex-direction:column;border-bottom:1px solid var(--line);padding-bottom:4px}
.ic-usage{grid-template-columns:repeat(3,1fr);margin:6px 0 10px}
.ic-levels,.ic-form{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:10px;margin-bottom:12px}
.ic-levels select,.ic-form input{width:100%;background:rgba(255,255,255,.04);border:1px solid var(--line);border-radius:8px;color:var(--tx);padding:7px 9px}
.ic-levels option{background:#07121f}
.ig-list li span{display:block}
`;
