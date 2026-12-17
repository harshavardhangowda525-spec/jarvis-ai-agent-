"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CountUp, DrawPath, FunnelFlow, VoiceOrb, transition } from "./motion";
import { IG_CSS } from "./styles";

/**
 * INSTAGRAM COMMAND — the Instagram Manager's analytics view. Every number comes from Instagram or your lead
 * log; what Instagram doesn't return shows as "—" (not available), never 0. Nothing here is sample data.
 */
type M = Record<string, number | null>;
type Reel = { id: string; file: string; hook: string; topic: string | null; hookType: string | null; postedAt: string; permalink: string | null; latest: M | null; latestAge: string | null; curve: { age: string; views: number | null }[]; leads: number; vsMedian: number | null; durationSec: number | null };
type Stage = { key: string; label: string; value: number | null; rate: number | null };
type Idea = { id: string; day: string; hook: string; script: string; shots: string[]; onScreen: string | null; caption: string | null; cta: string | null; evidence: { label: string; source: string; account?: string | null; numbers?: string | null; basis?: string }[]; effort: string | null; leadPotential: string | null; confidence: string | null; status: string };
type Period = { posts: number; views: number | null; reach: number | null; followers: number | null; profileVisits: number | null; linkTaps: number | null; leads: number; calls: number; customers: number };
interface Data {
  days: number; tz: string; generatedAt: string;
  settings: { mode: string; dryRun: boolean; stopped: boolean; setupMissing: string[]; handle: string };
  profile: Record<string, unknown> & { handle: string; website: string; whatsapp: string; bookingLink: string; competitors: string[]; hashtags: string[]; languages: string[] };
  nextPost: { id: string; file: string; at: string; when: string; note: string | null } | null;
  growth: { current: Period; previous: Period };
  funnel: { stages: Stage[]; biggestDrop: string | null };
  bottleneck: { top: { stage: string; title: string; evidence: string[]; confidence: string; action: string; test: string; measure: string } | null; checks: { stage: string; status: string; value: string }[] };
  reels: Reel[]; median: number | null; heatmap: (number | null)[][]; bestSlot: { minutes: number; why: string } | null;
  pipeline: { status: string; items: { id: string; file: string; when: string | null; hold: string | null; link: string | null }[] }[];
  leads: { id: string; name: string; need: string | null; stage: string; reel: string | null; evidence: string | null; at: string }[];
  ideas: Idea[];
  trends: { id: string; source: string; account: string | null; url: string; hookType: string | null; structure: string | null; topic: string | null; label: string; multiple: number | null; why: string | null; basis: string | null; at: string }[];
  experiments: { id: string; bottleneck: string; hypothesis: string; change: string; measure: string; status: string; result: string | null; startedAt: string }[];
}

const api = async <T,>(url: string, body?: unknown): Promise<T> => {
  const r = await fetch(url, body === undefined ? { cache: "no-store" } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j?.ok) throw new Error(j?.error || `Request failed (${r.status})`);
  return j.data as T;
};
const fmt = (n: number | null | undefined, d = 0) => (n == null ? "—" : n.toLocaleString("en-IN", { maximumFractionDigits: d }));
const delta = (a: number | null, b: number | null) => (a == null || b == null || b === 0 ? null : Math.round(((a - b) / b) * 100));
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function Ask({ topic, days }: { topic: string; days: number }) {
  const [a, setA] = useState<string | null>(null), [busy, setBusy] = useState(false);
  return (
    <span className="ig-ask">
      <button className="ig-link" disabled={busy} onClick={async () => { setBusy(true); try { setA((await api<{ answer: string }>("/api/instagram", { action: "ask", question: `Why does my ${topic} look like this, and what should I do?`, topic, days })).answer); } catch (e) { setA((e as Error).message); } finally { setBusy(false); } }}>{busy ? "Thinking…" : "Ask Jarvis why"}</button>
      {a && <span className="ig-answer" role="status">{a}<button className="ig-x" onClick={() => setA(null)} aria-label="Close">×</button></span>}
    </span>
  );
}

function Countdown({ at }: { at: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const s = Math.max(0, Math.floor((Date.parse(at) - now) / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return <span className="ig-mono">{s === 0 ? "posting now" : `${h ? `${h}h ` : ""}${String(m).padStart(2, "0")}m ${String(sec).padStart(2, "0")}s`}</span>;
}

function Curve({ r }: { r: Reel }) {
  const pts = r.curve.map((c, i) => ({ i, v: c.views, age: c.age })).filter((p) => p.v != null) as { i: number; v: number; age: string }[];
  if (pts.length < 2) return <p className="ig-dim">The growth curve appears after the 6-hour snapshot{pts.length ? ` (${pts[0].age}: ${fmt(pts[0].v)} views)` : ""}.</p>;
  const max = Math.max(...pts.map((p) => p.v)), W = 320, H = 110;
  const x = (i: number) => 10 + (i / 5) * (W - 20), y = (v: number) => H - 12 - (v / max) * (H - 26);
  const d = pts.map((p, k) => `${k ? "L" : "M"}${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="ig-curve" role="img" aria-label="Views over time">
      <DrawPath d={d} stroke="#7fd6ff" />
      {pts.map((p) => <g key={p.age}><circle cx={x(p.i)} cy={y(p.v)} r={3.5} fill="#e9f6ff"><title>{`${p.age}: ${p.v.toLocaleString("en-IN")} views`}</title></circle><text x={x(p.i)} y={H - 1} textAnchor="middle">{p.age}</text></g>)}
    </svg>
  );
}

export function InstagramStudio() {
  const [days, setDays] = useState(30);
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<Reel | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const [audio, setAudio] = useState<HTMLAudioElement | null>(null);
  const [reveal, setReveal] = useState(1);
  const [ideaOpen, setIdeaOpen] = useState<string | null>(null);
  const [celebrate, setCelebrate] = useState<string | null>(null);
  const lastPosted = useRef<Set<string>>(new Set());

  const load = useCallback(async () => {
    try {
      const x = await api<Data>(`/api/instagram?view=overview&days=${days}`);
      const posted = new Set(x.reels.map((r) => r.id));
      if (lastPosted.current.size) for (const id of posted) if (!lastPosted.current.has(id)) { setCelebrate(x.reels.find((r) => r.id === id)?.file ?? "Your reel"); setTimeout(() => setCelebrate(null), 3200); }
      lastPosted.current = posted;
      setD(x); setErr(null);
    } catch (e) { setErr((e as Error).message); }
  }, [days]);
  useEffect(() => { void load(); }, [load]);
  // live while something is uploading or due soon; otherwise every 2 minutes. Paused when the tab is hidden.
  const publishing = !!d?.pipeline.find((p) => p.status === "publishing")?.items.length;
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) void load(); }, publishing ? 8000 : 120_000);
    return () => clearInterval(t);
  }, [load, publishing]);

  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(null), 4000); };
  const act = async (body: Record<string, unknown>, done?: string) => { try { const r = await api<Record<string, unknown>>("/api/instagram", body); flash(done ?? String(r.say ?? "Done.")); await load(); } catch (e) { flash((e as Error).message); } };

  const upload = async (files: FileList | File[]) => {
    for (const f of Array.from(files)) {
      if (!/^video\//.test(f.type) && !/\.(mp4|mov|m4v|webm|mkv|avi)$/i.test(f.name)) { flash(`${f.name} isn't a video.`); continue; }
      flash(`Uploading ${f.name}…`);
      const fd = new FormData(); fd.append("file", f);
      const r = await fetch("/api/instagram/upload", { method: "POST", body: fd }); const j = await r.json().catch(() => null);
      flash(j?.ok ? `${j.data.saved} is in the Inbox — JARVIS takes it from here.` : j?.error ?? "Upload failed.");
    }
    void load();
  };
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => { const fs = Array.from(e.clipboardData?.files ?? []).filter((f) => /^video\//.test(f.type)); if (fs.length) void upload(fs); };
    window.addEventListener("paste", onPaste); return () => window.removeEventListener("paste", onPaste);
  });

  const playBriefing = async (idea: Idea) => {
    const text = `Boss, here's the idea. ${idea.hook}. ${idea.script}`.slice(0, 900);
    try {
      const r = await fetch("/api/voice/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, agent: "jarvis" }) });
      if (!r.ok) throw new Error("Voice isn't available right now.");
      const a = new Audio(URL.createObjectURL(await r.blob()));
      setIdeaOpen(idea.id); setReveal(1); setAudio(a);
      const parts = 4;
      // the idea builds on screen in step with the voice (hook → script → shots → call to action)
      a.ontimeupdate = () => { if (a.duration) setReveal(Math.min(parts, 1 + Math.floor((a.currentTime / a.duration) * parts))); };
      a.onended = () => { setReveal(parts); setAudio(null); };
      await a.play();
    } catch (e) { flash((e as Error).message); setReveal(4); setIdeaOpen(idea.id); }
  };

  const g = d?.growth;
  const drop = d ? d.funnel.stages.findIndex((s) => s.key === d.funnel.biggestDrop) : -1;
  const maxHeat = useMemo(() => Math.max(1, ...(d?.heatmap.flat().filter((v): v is number => v != null) ?? [1])), [d]);

  return (
    <div className={`ig ${drag ? "is-drag" : ""}`} onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); void upload(e.dataTransfer.files); }}>
      <style>{IG_CSS}</style>
      {drag && <div className="ig-drop">Drop the finished video — JARVIS writes the caption and schedules it.</div>}
      {celebrate && <div className="ig-live" role="status"><b>LIVE</b> {celebrate} is on Instagram.</div>}
      {toast && <div className="ig-toast" role="status">{toast}</div>}

      {/* 1 · command header */}
      <header className="ig-head ig-in" style={{ ["--i" as string]: 0 }}>
        <div className="ig-pulse">
          <VoiceOrb audio={audio} />
          <div>
            <h1>Instagram{d?.settings.handle ? <span> @{d.settings.handle.replace(/^@/, "")}</span> : null}</h1>
            <p className="ig-dim">{d ? `${d.settings.mode === "review" ? "Review mode — nothing posts without your OK" : "Autopilot"}${d.settings.dryRun ? " · DRY RUN" : ""}` : "Loading…"}</p>
          </div>
        </div>
        <div className="ig-next">
          <span className="ig-k">Next post</span>
          {d?.nextPost ? <><b>{d.nextPost.file}</b><Countdown at={d.nextPost.at} /><span className="ig-dim">{d.nextPost.when}{d.nextPost.note ? ` · ${d.nextPost.note}` : ""}</span></> : <span className="ig-dim">Nothing scheduled — drop a video here or in Jarvis\Instagram\Inbox.</span>}
        </div>
        <div className="ig-focus">
          <span className="ig-k">Today&apos;s focus</span>
          <span>{d?.bottleneck.top ? d.bottleneck.top.action : d?.reels.length ? "Keep posting — no clear bottleneck yet." : "Post your first reel."}</span>
        </div>
        <div className="ig-controls">
          <div className="ig-seg" role="group" aria-label="Period">{[7, 30, 90].map((n) => <button key={n} className={days === n ? "on" : ""} onClick={() => setDays(n)}>{n}d</button>)}</div>
          <label className="ig-file">Add video<input type="file" accept="video/*" multiple onChange={(e) => e.target.files && void upload(e.target.files)} /></label>
          <button className={`ig-kill ${d?.settings.stopped ? "on" : ""}`} onClick={() => act({ action: "settings", stopped: !d?.settings.stopped }, d?.settings.stopped ? "Posting resumed." : "KILL SWITCH ON — nothing will publish.")}>{d?.settings.stopped ? "Posting stopped · resume" : "Stop all posting"}</button>
        </div>
      </header>

      {err && <div className="ig-err">Couldn&apos;t load: {err} <button className="ig-link" onClick={() => void load()}>Try again</button></div>}
      {!d && !err && <div className="ig-skel" aria-busy="true"><i /><i /><i /></div>}

      {d && d.settings.setupMissing.length > 0 && <Setup d={d} onSave={(profile) => act({ action: "profile", profile }, "Saved.")} />}

      {d && <>
        {/* 2 · growth */}
        <section className="ig-panel ig-in" style={{ ["--i" as string]: 1 }}>
          <div className="ig-ph"><h2>Growth · last {days} days</h2><Ask topic="growth" days={days} /></div>
          <div className="ig-stats">
            {([["Views", g!.current.views, g!.previous.views], ["Reach", g!.current.reach, g!.previous.reach], ["Followers", g!.current.followers, g!.previous.followers], ["Leads", g!.current.leads, g!.previous.leads]] as [string, number | null, number | null][]).map(([k, v, p]) => {
              const ch = delta(v, p);
              return <div key={k} className="ig-stat"><span className="ig-k">{k}</span><b><CountUp value={v} /></b><span className={`ig-delta ${ch == null ? "" : ch >= 0 ? "up" : "down"}`} title={`previous ${days} days: ${fmt(p)}`}>{ch == null ? (v == null ? "not available" : "no earlier data") : `${ch >= 0 ? "+" : ""}${ch}% vs previous`}</span></div>;
            })}
          </div>
        </section>

        <div className="ig-two">
          {/* 3 · funnel */}
          <section className="ig-panel ig-in" style={{ ["--i" as string]: 2 }}>
            <div className="ig-ph"><h2>Lead funnel</h2><Ask topic="lead funnel" days={days} /></div>
            <div className="ig-funnel">
              <FunnelFlow values={d.funnel.stages.map((s) => s.value)} drop={drop >= 0 ? drop : null} />
              <ol>{d.funnel.stages.map((s, i) => (
                <li key={s.key} className={i === drop ? "attn" : ""} title={`${s.label}: ${s.value == null ? "not available" : s.value.toLocaleString("en-IN")}${s.rate != null ? ` (${(s.rate * 100).toFixed(1)}% of the step before)` : ""}`}>
                  <b><CountUp value={s.value} /></b><span>{s.label}</span>{s.rate != null && <em>{(s.rate * 100).toFixed(1)}%</em>}
                </li>))}</ol>
            </div>
            {drop >= 0 && <p className="ig-note attn">Biggest drop-off: into <b>{d.funnel.stages[drop].label.toLowerCase()}</b>.</p>}
          </section>

          {/* 4 · bottleneck */}
          <section className="ig-panel ig-in ig-bn" style={{ ["--i" as string]: 3 }}>
            <div className="ig-ph"><h2>What&apos;s holding you back</h2><Ask topic="bottleneck" days={days} /></div>
            {d.bottleneck.top ? <>
              <h3 className="attn">{d.bottleneck.top.title} <span className="ig-tag">{d.bottleneck.top.confidence}</span></h3>
              <ul className="ig-ev">{d.bottleneck.top.evidence.map((e) => <li key={e}>{e}</li>)}</ul>
              <p><span className="ig-k">Do this</span>{d.bottleneck.top.action}</p>
              <p><span className="ig-k">Prove it</span>{d.bottleneck.top.test}</p>
              {d.experiments.find((e) => e.status === "running") ? <p className="ig-dim">Experiment running: {d.experiments.find((e) => e.status === "running")!.change}</p> : <button className="ig-btn" onClick={() => act({ action: "experiment", op: "start" })}>Start this experiment</button>}
            </> : <p className="ig-empty">{d.reels.length < 3 ? "Needs a few posts with numbers before JARVIS can name a bottleneck." : "No clear bottleneck — every stage is at or above the rule of thumb."}</p>}
            <div className="ig-checks">{d.bottleneck.checks.map((c) => <span key={c.stage} className={`ig-chk ${c.status === "weak" ? "attn" : c.status === "ok" ? "ok" : ""}`} title={`${c.stage}: ${c.value}`}>{c.stage.replace("_", " ")} · {c.value}</span>)}</div>
          </section>
        </div>

        {/* 5 · reels */}
        <section className="ig-panel ig-in" style={{ ["--i" as string]: 4 }}>
          <div className="ig-ph"><h2>Reel performance</h2><span className="ig-dim">vs your median{d.median != null ? ` (${fmt(d.median)} views)` : ""}</span><Ask topic="reel performance" days={days} /></div>
          {d.reels.length ? <div className="ig-reels">{d.reels.map((r) => (
            <button key={r.id} className="ig-reel" style={{ viewTransitionName: open?.id === r.id ? undefined : `reel-${r.id}` }} onClick={() => transition(() => setOpen(r))}>
              <span className="ig-hook">{r.hook || r.file}</span>
              <span className="ig-row"><span>{fmt(r.latest?.views ?? null)} views</span><span>{fmt(r.latest?.saved ?? null)} saves</span><span>{r.leads} lead{r.leads === 1 ? "" : "s"}</span></span>
              <span className={`ig-vs ${r.vsMedian == null ? "" : r.vsMedian >= 1 ? "up" : "down"}`}>{r.vsMedian == null ? "no numbers yet" : `${r.vsMedian.toFixed(1)}× median`}</span>
            </button>))}</div> : <p className="ig-empty">No posted reels yet. The first one appears here with its numbers an hour after it goes live.</p>}
        </section>

        <div className="ig-two">
          {/* 6 · trends */}
          <section className="ig-panel ig-in" style={{ ["--i" as string]: 5 }}>
            <div className="ig-ph"><h2>Trend radar</h2><Ask topic="trends" days={days} /></div>
            {d.trends.length ? <ul className="ig-trends">{d.trends.slice(0, 10).map((t) => (
              <li key={t.id}>
                <span className={`ig-lab ${t.label.toLowerCase()}`}>{t.label}</span>
                <div><b>{t.structure ?? t.hookType ?? "pattern"}</b><span className="ig-dim">{[t.hookType, t.topic, t.account && `@${t.account}`].filter(Boolean).join(" · ")}</span>
                  {t.multiple != null && <span className="ig-bar" title={`${t.multiple}× the account's own median`}><i style={{ transform: `scaleX(${Math.min(1, t.multiple / 10)})` }} /><em>{t.multiple}×</em></span>}
                  <span className="ig-dim">{t.basis}</span>{t.url.startsWith("http") && <a href={t.url} target="_blank" rel="noreferrer">source</a>}</div>
              </li>))}</ul> : <p className="ig-empty">No patterns yet. Add 10–20 competitor or inspiration accounts in setup; research runs daily at 4 PM.</p>}
          </section>

          {/* 7 · ideas */}
          <section className="ig-panel ig-in" style={{ ["--i" as string]: 6 }}>
            <div className="ig-ph"><h2>Idea studio</h2></div>
            {d.ideas.length ? ["new", "saved", "production", "posted"].map((st) => {
              const xs = d.ideas.filter((i) => i.status === st);
              if (!xs.length) return null;
              return <div key={st}><h4 className="ig-k">{st === "new" ? "Today" : st === "production" ? "In production" : st[0].toUpperCase() + st.slice(1)}</h4>{xs.slice(0, 6).map((i) => {
                const on = ideaOpen === i.id, step = on ? reveal : 0;
                return <article key={i.id} className={`ig-idea ${on ? "open" : ""}`}>
                  <button className="ig-hook" onClick={() => { setIdeaOpen(on ? null : i.id); setReveal(4); }}>{i.hook}</button>
                  <span className="ig-dim">{[i.effort && `effort ${i.effort}`, i.leadPotential && `lead potential ${i.leadPotential}`, i.confidence && `confidence ${i.confidence}`].filter(Boolean).join(" · ")}</span>
                  {on && <div className="ig-idea-body">
                    {step >= 1 && <p className="ig-step">{i.script}</p>}
                    {step >= 2 && i.shots.length > 0 && <ol className="ig-step">{i.shots.map((s) => <li key={s}>{s}</li>)}</ol>}
                    {step >= 3 && <p className="ig-step"><span className="ig-k">On screen</span>{i.onScreen ?? "—"}<br /><span className="ig-k">Caption</span>{i.caption ?? "—"}</p>}
                    {step >= 4 && <p className="ig-step"><span className="ig-k">Call to action</span>{i.cta ?? "—"}<br /><span className="ig-k">Evidence</span>{i.evidence.length ? i.evidence.map((e, k) => <span key={k}>{e.label}: {e.numbers ?? "no numbers"} {e.source.startsWith("http") && <a href={e.source} target="_blank" rel="noreferrer">source</a>}</span>) : "pattern only — a guess"}</p>}
                    <div className="ig-row">
                      <button className="ig-btn" onClick={() => void playBriefing(i)}>Hear it</button>
                      {(["save", "skip", "shorter", "why", "remind", "production", "posted"] as const).map((a) => <button key={a} className="ig-link" onClick={() => act({ action: "idea", id: i.id, reply: a })}>{a === "remind" ? "remind me tomorrow" : a === "production" ? "in production" : a}</button>)}
                    </div>
                  </div>}
                </article>;
              })}</div>;
            }) : <p className="ig-empty">Ideas arrive with the 5 PM briefing, built from real evidence. No evidence, no idea.</p>}
          </section>
        </div>

        {/* 8 · pipeline */}
        <section className="ig-panel ig-in" style={{ ["--i" as string]: 7 }}>
          <div className="ig-ph"><h2>Content pipeline</h2></div>
          <div className="ig-pipe">{d.pipeline.map((p) => (
            <div key={p.status} className={`ig-col ${p.status === "held" && p.items.length ? "attn" : ""}`}>
              <h4 className="ig-k">{p.status} <span>{p.items.length}</span></h4>
              {p.items.map((it) => <div key={it.id} className={`ig-card ${p.status === "publishing" ? "is-pub" : ""}`}>
                <b>{it.file}</b>{it.when && <span className="ig-dim">{it.when}</span>}{it.hold && <span className="attn">{it.hold}</span>}
                {p.status === "publishing" && <span className="ig-steps"><i className="on">upload</i><i className="on">processing</i><i>live</i></span>}
                {p.status === "held" && <button className="ig-link" onClick={() => act({ action: "approve", id: it.id }, "Approved and scheduled.")}>approve</button>}
                {["scheduled", "ready", "held"].includes(p.status) && <button className="ig-link" onClick={() => { if (confirm(`Cancel ${it.file}?`)) void act({ action: "cancel", id: it.id }, "Cancelled."); }}>cancel</button>}
              </div>)}
            </div>))}
            <div className="ig-col"><h4 className="ig-k">posted <span>{d.reels.length}</span></h4>{d.reels.slice(0, 3).map((r) => <div key={r.id} className="ig-card"><b>{r.file}</b>{r.permalink && <a href={r.permalink} target="_blank" rel="noreferrer">open</a>}</div>)}</div>
          </div>
        </section>

        <div className="ig-two">
          {/* 9 · best times + experiments */}
          <section className="ig-panel ig-in" style={{ ["--i" as string]: 8 }}>
            <div className="ig-ph"><h2>Best times</h2><Ask topic="posting times" days={days} /></div>
            <div className="ig-heat" role="table" aria-label="Median 24-hour views by day and hour">
              {d.heatmap.map((row, di) => <div key={di} className="ig-hrow" role="row"><span>{DAYS[di]}</span>{row.map((v, h) => <i key={h} role="cell" title={`${DAYS[di]} ${h}:00 — ${v == null ? "no posts" : `${Math.round(v).toLocaleString("en-IN")} median views in 24h`}`} style={{ opacity: v == null ? 0.06 : 0.2 + 0.8 * (v / maxHeat) }} />)}</div>)}
            </div>
            <p className="ig-dim">{d.bestSlot ? `Best slot: ${Math.floor(d.bestSlot.minutes / 60)}:${String(d.bestSlot.minutes % 60).padStart(2, "0")} — ${d.bestSlot.why}.` : "JARVIS rotates test slots until there are 15 posts to learn from."}</p>
          </section>
          <section className="ig-panel ig-in" style={{ ["--i" as string]: 9 }}>
            <div className="ig-ph"><h2>Experiments &amp; leads</h2></div>
            {d.experiments.length ? <ul className="ig-list">{d.experiments.slice(0, 4).map((e) => <li key={e.id}><b>{e.status}</b> {e.hypothesis} <span className="ig-dim">measure: {e.measure}{e.result ? ` · result: ${e.result}` : ""}</span>{e.status === "running" && <button className="ig-link" onClick={() => { const r = prompt("What happened?"); if (r) void act({ action: "experiment", op: "end", result: r }, "Experiment closed."); }}>end</button>}</li>)}</ul> : <p className="ig-dim">One experiment at a time — start one from the bottleneck panel.</p>}
            <h4 className="ig-k">Leads · last {days} days</h4>
            {d.leads.length ? <ul className="ig-list">{d.leads.map((l) => <li key={l.id}><b>{l.name}</b> {l.need ?? ""} <span className="ig-dim">{l.stage.replace("_", " ")} · {l.reel ? `from ${l.reel}` : "source unknown"}</span></li>)}</ul> : <p className="ig-dim">Say “Jarvis, new lead from the café reel, Ravi, wants a website”.</p>}
          </section>
        </div>
      </>}

      {open && <div className="ig-modal" role="dialog" aria-modal="true" onClick={() => transition(() => setOpen(null))}>
        <div className="ig-detail" style={{ viewTransitionName: `reel-${open.id}` }} onClick={(e) => e.stopPropagation()}>
          <button className="ig-x" onClick={() => transition(() => setOpen(null))} aria-label="Close">×</button>
          <h3>{open.hook || open.file}</h3>
          <p className="ig-dim">{open.file} · {new Date(open.postedAt).toLocaleString("en-IN", { timeZone: d?.tz })}{open.hookType ? ` · ${open.hookType} hook` : ""}{open.permalink && <> · <a href={open.permalink} target="_blank" rel="noreferrer">open on Instagram</a></>}</p>
          <Curve r={open} />
          <table className="ig-table"><tbody>{Object.entries(open.latest ?? {}).map(([k, v]) => <tr key={k}><td>{k.replace(/_/g, " ")}</td><td>{v == null ? "not available" : k === "ig_reels_avg_watch_time" ? `${(v / 1000).toFixed(1)} s` : v.toLocaleString("en-IN")}</td></tr>)}</tbody></table>
          <p className="ig-dim">Numbers as of the {open.latestAge ?? "first"} snapshot. {open.vsMedian != null && `${open.vsMedian.toFixed(1)}× your median.`}</p>
          <Ask topic={`reel ${(open.hook || open.file).slice(0, 50)}`} days={days} />
        </div>
      </div>}
    </div>
  );
}

function Setup({ d, onSave }: { d: Data; onSave: (p: Record<string, unknown>) => void }) {
  const p = d.profile;
  const [f, setF] = useState({ handle: p.handle, website: p.website, whatsapp: p.whatsapp, bookingLink: p.bookingLink, competitors: p.competitors.join(", "), hashtags: p.hashtags.join(" "), languages: p.languages.join(", ") });
  const list = (s: string, sep: RegExp) => s.split(sep).map((x) => x.trim().replace(/^[@#]/, "")).filter(Boolean);
  return (
    <section className="ig-panel ig-setup ig-in" style={{ ["--i" as string]: 1 }}>
      <div className="ig-ph"><h2>First-run setup</h2><span className="ig-dim">Still needed: {d.settings.setupMissing.join(", ")}</span></div>
      <form onSubmit={(e) => { e.preventDefault(); onSave({ handle: f.handle, website: f.website, whatsapp: f.whatsapp, bookingLink: f.bookingLink, competitors: list(f.competitors, /[,\s]+/).slice(0, 20), hashtags: list(f.hashtags, /[,\s]+/).slice(0, 30), languages: list(f.languages, /,/).slice(0, 5) }); }}>
        {([["handle", "Instagram handle"], ["website", "Website (https://…)"], ["whatsapp", "WhatsApp number"], ["bookingLink", "Booking link"], ["competitors", "10–20 competitor / inspiration accounts"], ["hashtags", "Up to 30 hashtags"], ["languages", "Caption languages"]] as [keyof typeof f, string][]).map(([k, label]) => (
          <label key={k}><span className="ig-k">{label}</span><input value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>
        ))}
        <button className="ig-btn" type="submit">Save</button>
      </form>
      <p className="ig-dim">JARVIS only uses these facts in captions — it never invents clients, prices, results or discounts.</p>
    </section>
  );
}
