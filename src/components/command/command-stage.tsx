"use client";

import { useEffect, useRef, useState } from "react";
import type { OrbState } from "@/components/orb";

/**
 * The command-centre home (approved design): the particle orb with JARVIS in the middle, calls the receptionist
 * answered and WhatsApp replies on the left, pipeline / NIFTYBEES / what's next on the right, a live activity
 * ticker on top. Everything comes from /api/command — nothing is invented. The console's own reply line and
 * command bar sit under the orb (the .os-* slots).
 */
type Call = { id: string; name: string; business: string | null; number: string; needs: string; callback: string | null; urgent: boolean; personal: boolean; at: string };
type DraftRow = { id: string; who: string; where: string; incoming: string; reply: string };
type Data = {
  laptopOnline: boolean; calls: Call[]; drafts: DraftRow[];
  pipeline: { status: string; n: number }[];
  activity: { id: string; text: string; status: string; at: string }[];
  market: { price: number; change: number; changePct: number; note: string; points: number[] } | null;
  upcoming: { title: string; at: string | null }[];
};

const hhmm = (s: string | null) => { if (!s) return ""; const d = new Date(s); return isNaN(+d) ? "" : d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false }); };
const when = (s: string | null) => {
  if (!s) return "";
  const d = new Date(s); if (isNaN(+d)) return "";
  const today = new Date().toDateString() === d.toDateString();
  return today ? hhmm(s) : d.toLocaleDateString("en-IN", { weekday: "short" }) + (s.length > 10 ? " " + hhmm(s) : "");
};

type Svc = { name: string; ok: boolean | null; note: string; restartedAt?: string };
type Addons = {
  checks: { at: string; items: Svc[] } | null;
  brief: { title: string; say: string; rows?: { k: string; v: string }[]; items?: string[] } | null;
  health: Svc[];
  machines: { name: string; role: string; online: boolean; seen: string }[];
  credits: { savedInr: number; freePct: number; calls: number; paidInr: number };
  memory: { services: number; clients: number; decisions: number; total: number };
  approvals: { total: number; items: { id: string; kind: "draft" | "ask" | "center"; title: string; note: string }[] };
  callbacks: { key: string; at: string; who: string; via: string; status: string }[];
  followups: { id: string; name: string; days: number; canSend: boolean }[];
  backups: { last: { at: string; bytes: number; machine: string } | null; recent: number[]; pending: boolean };
  spend: { claudeInr: number; claudeCap: number; sarvamMin: number; sarvamCap: number; keysDue: boolean };
};
const dot = (ok: boolean | null | undefined) => (ok === true ? "cmd-ok" : ok === false ? "cmd-bad" : "cmd-warn");
const short = (n: string) => n.replace(/ \(.*\)$/, "").replace("Speech-to-text", "Speech").replace("Google review link", "Reviews");
const kb = (b: number) => (b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const pct = (v: number, cap: number) => (cap > 0 ? Math.min(100, Math.round((v / cap) * 100)) : 0);

export function CommandStage({ state, getLevel, userName, onSay }: { state: OrbState; getLevel: () => number; userName: string; onSay: (t: string) => void }) {
  const [d, setD] = useState<Data | null>(null);
  const [a, setA] = useState<Addons | null>(null);
  const [done, setDone] = useState<Record<string, string>>({});
  const [ask, setAsk] = useState("");
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let dead = false;
    const pull = () => fetch("/api/command", { cache: "no-store" }).then((r) => r.json()).then((j) => { if (!dead && j?.ok) setD(j.data); }).catch(() => {});
    const pullA = () => fetch("/api/addons", { cache: "no-store" }).then((r) => r.json()).then((j) => { if (!dead && j?.ok) setA(j.data); }).catch(() => {});
    pull(); pullA();
    const t1 = setInterval(() => { if (!document.hidden) void pull(); }, 60_000), t2 = setInterval(() => { if (!document.hidden) void pullA(); }, 90_000), t3 = setInterval(() => setNow(new Date()), 30_000);
    return () => { dead = true; clearInterval(t1); clearInterval(t2); clearInterval(t3); };
  }, []);
  const post = async (key: string, url: string, body: object, okText: string) => {
    setDone((s) => ({ ...s, [key]: "…" }));
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((x) => x.json()).catch(() => null);
    setDone((s) => ({ ...s, [key]: r?.ok && r.data?.ok !== false ? (r.data?.note ?? okText) : (r?.data?.note ?? "Didn't work, try again") }));
  };
  const approve = (i: Addons["approvals"]["items"][number]) =>
    i.kind === "draft" ? post(i.id, "/api/desktop/replies", { id: i.id, action: "send" }, "Sent")
      : i.kind === "ask" ? post(i.id, "/api/ops/answer", { id: i.id, action: "send" }, "Sent")
      : onSay("Open my approvals");
  const hour = now.getHours();
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const calls = d?.calls ?? [];

  return (
    <div className="cmd-root" aria-label="JARVIS command centre">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div aria-hidden className="cmd-dots" />
      <div aria-hidden className="cmd-scan" />

      <header className="cmd-head">
        <div>
          <div className="cmd-date">INFINITY WEB &amp; APPS · {now.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" }).toUpperCase()} · {hhmm(now.toISOString())}</div>
          <h1 className="cmd-hello">{greet}, {userName}</h1>
        </div>
        {/* 3 · morning check */}
        <section className="cmd-check" aria-label="Morning check">
          <span className="cmd-no">3</span><b>Morning check</b>
          {a?.checks ? a.checks.items.slice(0, 7).map((c) => <span key={c.name} className="cmd-chip" title={c.note}><i className={dot(c.ok)} />{short(c.name)}{c.ok === false ? ` · ${c.note.slice(0, 22)}` : ""}</span>)
            : <span className="cmd-s">Runs at 8 am and 8 pm on the laptop</span>}
          {a?.checks && <span className="cmd-sub">checked {hhmm(a.checks.at)}</span>}
          <i aria-hidden className="cmd-sweep" />
        </section>
      </header>

      <div className="cmd-col cmd-left">
        <section className="cmd-card" aria-label="Today's brief">
          <div className="cmd-h"><span className="cmd-no">8</span><h2>Today&apos;s brief</h2></div>
          {a?.brief ? <>
            {(a.brief.rows ?? []).map((r) => <div key={r.k} className="cmd-line"><b>{r.v}</b>{r.k}</div>)}
            <div className="cmd-btns"><button type="button" className="cmd-go" onClick={() => onSay("Give me my morning brief")}>▶ Play brief</button></div>
          </> : <p className="cmd-empty">Ready at 8:30 am.</p>}
        </section>
        <section className="cmd-card cmd-fill" aria-label="Health watchdog">
          <div className="cmd-h"><span className="cmd-no">1</span><h2>Health watchdog</h2><span className="cmd-sub">every minute</span></div>
          {(a?.health ?? []).map((s) => (
            <div key={s.name} className="cmd-line"><i className={dot(s.ok)} />{s.name}<span className={s.restartedAt ? "cmd-r cmd-amber" : "cmd-r"}>{s.restartedAt && s.note !== "restarted" ? `restarted ${hhmm(s.restartedAt)}` : s.note}</span></div>
          ))}
        </section>
        <section className="cmd-card" aria-label="Always-on machines">
          <div className="cmd-h"><span className="cmd-no">2</span><h2>Always-on machines</h2></div>
          {!a?.machines.length && <p className="cmd-empty">Each machine shows up here once JARVIS runs on it.</p>}
          {a?.machines.map((m) => <div key={m.name} className="cmd-line"><i className={m.online ? "cmd-ok" : "cmd-off"} />{m.name}<span className="cmd-r">{m.online ? m.role : `off · ${when(m.seen)}`}</span></div>)}
        </section>
        <section className="cmd-card cmd-row2" aria-label="Nightly backup">
          <span className="cmd-no">5</span>
          <div className="cmd-grow"><b>Nightly backup</b>
            <div className="cmd-s">{a?.backups.last ? `${when(a.backups.last.at)} · ${kb(a.backups.last.bytes)} · encrypted · last 30 kept on ${a.backups.last.machine}` : "02:00 every night, saved on the laptop"}</div>
            {!!a?.backups.recent.length && <div className="cmd-bars" aria-hidden>{a.backups.recent.map((b, i) => <span key={i} style={{ height: `${8 + 24 * (b / Math.max(...a.backups.recent))}px` }} />)}</div>}
          </div>
          <button type="button" className="cmd-ghost" disabled={a?.backups.pending || !!done.backup} onClick={() => void post("backup", "/api/addons", { action: "backup_now" }, "Coming up")}>{done.backup ?? (a?.backups.pending ? "Queued" : "Back up now")}</button>
        </section>
      </div>

      <Orb state={state} getLevel={getLevel} />

      <div className="cmd-mid">
        <section className="cmd-card" aria-label="Credits saved">
          <div className="cmd-h"><span className="cmd-no">6</span><h2>Credits saved</h2><span className="cmd-sub">this month</span></div>
          <div className="cmd-big">₹{(a?.credits.savedInr ?? 0).toLocaleString("en-IN")} <small>saved</small></div>
          <div className="cmd-meter"><span>Answered without paid AI</span><b>{a?.credits.freePct ?? 0}%</b></div>
          <div className="cmd-track"><i style={{ width: `${a?.credits.freePct ?? 0}%` }} /></div>
          <div className="cmd-s" style={{ marginTop: 6 }}>{a?.credits.calls ?? 0} answers · ₹{a?.credits.paidInr ?? 0} paid</div>
        </section>
        <section className="cmd-card" aria-label="Business memory">
          <div className="cmd-h"><span className="cmd-no">7</span><h2>Business memory</h2><span className="cmd-sub">{a?.memory.total ?? 0} facts</span></div>
          <form onSubmit={(e) => { e.preventDefault(); if (ask.trim()) { onSay(`What do you remember about ${ask.trim()}?`); setAsk(""); } }}>
            <input className="cmd-ask" value={ask} onChange={(e) => setAsk(e.target.value)} placeholder="Ask: what did Priya want last time?" aria-label="Ask JARVIS's memory" />
          </form>
          <div className="cmd-line">◆ Services &amp; how you work<span className="cmd-r">{a?.memory.services ?? 0}</span></div>
          <div className="cmd-line">◆ Client needs<span className="cmd-r">{a?.memory.clients ?? 0}</span></div>
          <div className="cmd-line">◆ Your decisions<span className="cmd-r">{a?.memory.decisions ?? 0}</span></div>
        </section>
      </div>

      <div className="cmd-col cmd-right">
        <section className="cmd-card cmd-fill" aria-label="Waiting for your yes">
          <div className="cmd-h"><span className="cmd-no">9</span><h2>Waiting for your yes</h2>{!!a?.approvals.total && <span className="cmd-pill">{a.approvals.total}</span>}</div>
          {!a?.approvals.total && <p className="cmd-empty">Nothing waiting for you.</p>}
          {a?.approvals.items.map((i) => (
            <div key={i.id} className="cmd-draft">
              <div className="cmd-t">{i.title}</div><div className="cmd-s">{i.note}</div>
              {done[i.id] ? <div className="cmd-s cmd-green">{done[i.id]}</div> : (
                <div className="cmd-btns">
                  <button type="button" className="cmd-go" onClick={() => void approve(i)}>{i.kind === "center" ? "Open" : "Approve"}</button>
                  {i.kind === "draft" && <button type="button" className="cmd-ghost" onClick={() => void post(i.id, "/api/desktop/replies", { id: i.id, action: "skip" }, "Skipped")}>Skip</button>}
                  {i.kind === "ask" && <button type="button" className="cmd-ghost" onClick={() => void post(i.id, "/api/ops/answer", { id: i.id, action: "skip" }, "Skipped")}>Skip</button>}
                </div>
              )}
            </div>
          ))}
        </section>
        <section className="cmd-card" aria-label="Calls and callbacks">
          <div className="cmd-h"><span className="cmd-no">4</span><h2>Missed-call callbacks</h2></div>
          {!calls.length && !a?.callbacks.length && <p className="cmd-empty">Missed calls get a WhatsApp within 5 minutes.</p>}
          {calls.slice(0, 2).map((c) => (
            <div key={c.id} className="cmd-line"><i className={c.urgent ? "cmd-bad" : "cmd-ok"} />{c.name}{c.business ? ` · ${c.business}` : ""}
              <span className="cmd-r">{c.needs.slice(0, 26)}</span><a className="cmd-callbtn" href={`tel:${c.number}`} aria-label={`Call ${c.name} back`}>☎</a></div>
          ))}
          {a?.callbacks.slice(0, 3).map((c) => <div key={c.key} className="cmd-line"><i className="cmd-ok" />{c.who}<span className="cmd-r">{c.via} · WhatsApp sent {hhmm(c.at)}</span></div>)}
        </section>
        <section className="cmd-card" aria-label="Lead follow-ups">
          <div className="cmd-h"><span className="cmd-no">10</span><h2>Lead follow-ups</h2></div>
          {!a?.followups.length && <p className="cmd-empty">No quiet leads. Proposals quiet for 2+ days show up here.</p>}
          {a?.followups.map((f) => (
            <div key={f.id} className="cmd-line">{f.name}<span className="cmd-r">quiet {f.days} day{f.days === 1 ? "" : "s"}</span>
              {done[f.id] ? <span className="cmd-green cmd-tiny">{done[f.id]}</span> : <button type="button" className="cmd-ghost cmd-sm" disabled={!f.canSend} title={f.canSend ? "" : "No WhatsApp number"} onClick={() => void post(f.id, "/api/addons", { action: "nudge", id: f.id }, "Sent")}>Nudge</button>}
            </div>
          ))}
        </section>
        <section className="cmd-card" aria-label="Spend caps and keys">
          <div className="cmd-h"><span className="cmd-no">11</span><h2>Spend caps &amp; keys</h2><span className="cmd-sub">alert at 80%</span></div>
          <div className="cmd-meter"><span>AI credits</span><b>₹{a?.spend.claudeInr ?? 0} / ₹{a?.spend.claudeCap ?? 0}</b></div>
          <div className="cmd-track"><i style={{ width: `${pct(a?.spend.claudeInr ?? 0, a?.spend.claudeCap ?? 0)}%` }} /></div>
          <div className="cmd-meter"><span>Sarvam calls</span><b>{a?.spend.sarvamMin ?? 0} min{a?.spend.sarvamCap ? ` / ${a.spend.sarvamCap}` : ""}</b></div>
          <div className="cmd-track"><i style={{ width: `${pct(a?.spend.sarvamMin ?? 0, a?.spend.sarvamCap ?? 0)}%` }} /></div>
          {a?.spend.keysDue && (done.keys ? <div className="cmd-s cmd-green">{done.keys}</div> :
            <div className="cmd-line"><i className="cmd-warn" />Rotate the keys pasted in chat<button type="button" className="cmd-ghost cmd-sm cmd-r0" onClick={() => void post("keys", "/api/addons", { action: "keys_rotated" }, "Noted")}>Done</button></div>)}
        </section>
      </div>
    </div>
  );
}

/** The approved orb (design 12, "Stark HUD"): layered HUD rings turning at different speeds, a tick scale, a dotted ring,
 *  a voice arc that fills as JARVIS speaks, inner brackets, marker arrows, small readouts and JARVIS in the middle. */
function Orb({ state, getLevel }: { state: OrbState; getLevel: () => number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef(state); stateRef.current = state;
  const levelRef = useRef(getLevel); levelRef.current = getLevel;
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const S = 520, dpr = Math.min(2, window.devicePixelRatio || 1);
    el.width = S * dpr; el.height = S * dpr;
    const c = el.getContext("2d"); if (!c) return;
    c.scale(dpr * S / 600, dpr * S / 600); // drawn on a 600 grid, like the design
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const T = Math.PI * 2, cx = 300, cy = 300;
    let raf = 0, lv = 0, ph = 0, last = 0; const t0 = performance.now();
    const colour = (st: OrbState) => st === "listening" ? "94,234,212" : st === "thinking" ? "195,155,255" : "120,230,255";
    const draw = (t: number) => {
      const st = stateRef.current, busy = st === "thinking", C = colour(st), dt = Math.min(.05, t - last); last = t;
      let lvl = 0; try { lvl = Math.min(1, levelRef.current() * 3); } catch { /* no audio yet */ }
      const voice = st === "speaking" ? Math.max(lvl, .2 + .2 * Math.abs(Math.sin(t * 7))) : st === "listening" ? lvl : busy ? .3 + .15 * Math.sin(t * 6) : 0;
      lv += (voice - lv) * .2; const v = lv, k = 1 + v * 1.5 + (busy ? 1.5 : 0); ph += dt * k; const r = ph;
      c.clearRect(0, 0, 600, 600); c.lineCap = "round";
      const bg = c.createRadialGradient(cx, cy, 0, cx, cy, 240); bg.addColorStop(0, `rgba(${C},${.16 + v * .2})`); bg.addColorStop(1, "rgba(0,0,0,0)"); c.fillStyle = bg; c.fillRect(0, 0, 600, 600);
      const arc = (rad: number, a0: number, a1: number, w: number, a: number, glow = 0) => { c.shadowBlur = glow; c.shadowColor = `rgb(${C})`; c.strokeStyle = `rgba(${C},${a})`; c.lineWidth = w; c.beginPath(); c.arc(cx, cy, rad, a0, a1); c.stroke(); };
      arc(215, 0, T, 1, .25);
      for (let i = 0; i < 3; i++) { const a = r * .25 + i * T / 3; arc(200, a, a + 1.3, 3, .95, 12); }
      for (let i = 0; i < 3; i++) { const a = -r * .15 + i * T / 3 + .6; arc(186, a, a + .35, 8, .55, 12); }
      c.shadowBlur = 0; c.lineWidth = 1; c.strokeStyle = `rgba(${C},.7)`;
      for (let i = 0; i < 120; i++) { const a = i / 120 * T - t * .05, L = i % 10 ? 5 : 12; c.beginPath(); c.moveTo(cx + Math.cos(a) * 165, cy + Math.sin(a) * 165); c.lineTo(cx + Math.cos(a) * (165 - L), cy + Math.sin(a) * (165 - L)); c.stroke(); }
      c.setLineDash([2, 7]); c.save(); c.translate(cx, cy); c.rotate(r * .4); c.shadowBlur = 12; c.shadowColor = `rgb(${C})`; c.strokeStyle = `rgba(${C},.6)`; c.lineWidth = 2; c.beginPath(); c.arc(0, 0, 140, 0, T); c.stroke(); c.restore(); c.setLineDash([]);
      arc(122, 0, T, 10, .15);
      const g = c.createLinearGradient(cx - 122, cy, cx + 122, cy); g.addColorStop(0, `rgb(${C})`); g.addColorStop(1, "#ffffff");
      c.shadowBlur = 12; c.strokeStyle = g; c.beginPath(); c.arc(cx, cy, 122, -Math.PI / 2, -Math.PI / 2 + (.08 + v * .9) * T); c.stroke();
      for (let i = 0; i < 4; i++) { const a = i * T / 4 + t * .1; arc(98, a - .25, a + .25, 2, .9, 12); }
      arc(90, 0, T, 1, .3);
      c.fillStyle = `rgb(${C})`;
      for (let i = 0; i < 2; i++) { const a = r * .25 + i * Math.PI; c.save(); c.translate(cx + Math.cos(a) * 226, cy + Math.sin(a) * 226); c.rotate(a + Math.PI / 2); c.beginPath(); c.moveTo(0, -6); c.lineTo(5, 4); c.lineTo(-5, 4); c.fill(); c.restore(); }
      c.save(); c.shadowColor = `rgb(${C})`; c.shadowBlur = 16; c.fillStyle = "#fff"; c.font = "600 20px 'Space Grotesk', sans-serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("J A R V I S", cx, cy - 6); c.restore();
      c.shadowBlur = 0; c.fillStyle = `rgba(${C},.8)`; c.font = "500 10px ui-monospace, monospace"; c.textAlign = "center";
      const tag = st === "speaking" ? "SPEAKING" : st === "listening" ? "LISTENING" : busy ? "THINKING" : "ONLINE";
      c.fillText(`VOICE ${String(Math.round(v * 100)).padStart(2, "0")}%  ·  ${tag}`, cx, cy + 22);
    };
    const tick = (now: number) => { draw((now - t0) / 1000); if (!mq.matches) raf = requestAnimationFrame(tick); };
    const restart = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(tick); };
    restart(); mq.addEventListener?.("change", restart);
    return () => { cancelAnimationFrame(raf); mq.removeEventListener?.("change", restart); };
  }, []);
  return (
    <div className="cmd-orb">
      <canvas ref={ref} aria-hidden style={{ width: "100%", height: "100%" }} />
    </div>
  );
}

const CSS = `
.cmd-root{position:absolute;inset:0;z-index:1;font-family:'Space Grotesk',ui-sans-serif,system-ui,sans-serif;color:#e6f6fa;
  background:radial-gradient(700px 520px at 50% 42%,rgba(0,150,190,.16),transparent 70%),radial-gradient(600px 400px at 100% 0%,rgba(140,82,255,.10),transparent 70%),repeating-linear-gradient(0deg,rgba(255,255,255,.018) 0 1px,transparent 1px 3px),#02060a}
.cmd-dots{position:absolute;inset:0;background-image:radial-gradient(rgba(125,249,255,.12) 1px,transparent 1.3px);background-size:28px 28px;-webkit-mask:radial-gradient(ellipse at 50% 42%,#000 10%,transparent 62%);mask:radial-gradient(ellipse at 50% 42%,#000 10%,transparent 62%);pointer-events:none}
.cmd-scan{position:absolute;left:0;right:0;top:0;height:120px;background:linear-gradient(180deg,transparent,rgba(0,229,255,.04),transparent);pointer-events:none;animation:cmd-scan 7s linear infinite}
@keyframes cmd-scan{from{transform:translateY(-120px)}to{transform:translateY(100vh)}}
@keyframes cmd-rise{from{opacity:0;transform:translateY(16px)}}
@keyframes cmd-tick{to{transform:translateX(-50%)}}
@keyframes cmd-pulse{50%{opacity:.35}}
@keyframes cmd-shine{to{background-position:-200% 0}}
@keyframes cmd-draw{from{stroke-dashoffset:900}}
.cmd-head{position:absolute;left:24px;right:24px;top:14px;display:flex;align-items:center;justify-content:space-between;gap:16px;z-index:2}
.cmd-date{font-size:12px;letter-spacing:.24em;color:#7fa7b4}
.cmd-hello{margin:2px 0 0;font-size:22px;font-weight:600}
.cmd-chips{display:flex;gap:8px;flex-wrap:wrap;font-size:12px}
.cmd-chip{display:inline-flex;align-items:center;gap:7px;padding:7px 12px;border-radius:999px;border:1px solid rgba(125,249,255,.2);background:rgba(8,20,28,.7)}
.cmd-chip i{width:7px;height:7px;border-radius:50%;display:inline-block}
.cmd-live{background:#3dffa8;animation:cmd-pulse 1.6s ease-in-out infinite}
.cmd-ticker{position:absolute;left:372px;right:372px;top:84px;height:34px;border-radius:12px;background:rgba(8,18,26,.7);border:1px solid rgba(125,249,255,.12);overflow:hidden;display:flex;align-items:center;z-index:2}
.cmd-tag{flex:none;height:34px;padding:0 12px;display:grid;place-items:center;font:500 10px ui-monospace,monospace;letter-spacing:.2em;color:#021016;background:#7df9ff}
.cmd-tick-in{overflow:hidden;flex:1}.cmd-tick{display:flex;gap:44px;width:max-content;padding-left:18px;font-size:12.5px;color:#a9cbd5;white-space:nowrap;animation:cmd-tick 50s linear infinite}
.cmd-col{position:absolute;top:84px;bottom:20px;width:340px;display:flex;flex-direction:column;gap:12px;z-index:2}
.cmd-left{left:24px}.cmd-right{right:24px}
.cmd-card{border-radius:18px;padding:13px 15px;background:linear-gradient(160deg,rgba(14,30,40,.78),rgba(6,12,18,.82));border:1px solid rgba(125,249,255,.14);animation:cmd-rise .8s cubic-bezier(.16,1,.3,1) both;overflow:hidden}
.cmd-fill{flex:1;min-height:0;overflow-y:auto}
.cmd-h{display:flex;align-items:center;gap:9px;margin-bottom:8px;font-size:12px;color:#7df9ff}
.cmd-h h2{margin:0;font-size:13px;color:#e6f6fa;font-weight:600}
.cmd-pill{padding:2px 9px;border-radius:999px;background:rgba(61,255,168,.12);color:#6dffbe}
.cmd-empty{margin:0;font-size:13px;color:#7fa7b4}
.cmd-row{display:flex;gap:10px;align-items:center;padding:9px 10px;border-radius:13px;background:rgba(255,255,255,.03);margin-top:8px}
.cmd-urgent{background:rgba(248,113,113,.08);border:1px solid rgba(248,113,113,.3)}
.cmd-av{width:34px;height:34px;border-radius:50%;background:rgba(125,249,255,.1);display:grid;place-items:center;font-weight:600;flex:none}
.cmd-grow{flex:1;min-width:0}.cmd-t{font-size:14px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cmd-u{font-size:9.5px;letter-spacing:.1em;color:#fca5a5;margin-left:6px}
.cmd-s{font-size:12px;color:#9fbcc6;overflow:hidden;text-overflow:ellipsis}
.cmd-callbtn{width:34px;height:34px;border-radius:10px;background:#7df9ff;color:#021016;display:grid;place-items:center;flex:none}
.cmd-draft{padding:11px;border-radius:13px;background:rgba(255,255,255,.03);margin-top:8px}
.cmd-draft p{margin:6px 0 0;font-size:13.5px;line-height:1.45}
.cmd-btns{display:flex;gap:6px;margin-top:9px}
.cmd-go{min-height:34px;padding:0 14px;border-radius:9px;border:0;background:#7df9ff;color:#021016;font:600 13px inherit;cursor:pointer}
.cmd-ghost{min-height:34px;padding:0 12px;border-radius:9px;border:1px solid rgba(125,249,255,.25);background:transparent;color:#c8fdff;font:13px inherit;cursor:pointer}
.cmd-bar{display:flex;height:9px;border-radius:6px;overflow:hidden;gap:3px}
.cmd-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin-top:10px;font-size:11.5px;color:#9fbcc6;text-transform:capitalize}
.cmd-stats b{display:block;font-size:19px;color:#e6f6fa}
.cmd-price{font-size:23px;font-weight:600}
.cmd-draw{stroke-dasharray:900;animation:cmd-draw 2.4s cubic-bezier(.6,0,.2,1) .4s both}
.cmd-next{display:flex;gap:10px;font-size:13.5px;margin-top:8px}.cmd-next span{font:12.5px ui-monospace,monospace;color:#7df9ff;width:72px;flex:none}
.cmd-quick{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:14px}
.cmd-quick button{min-height:40px;border-radius:12px;border:1px solid rgba(125,249,255,.22);background:rgba(8,20,28,.7);color:#c8fdff;font:13px inherit;cursor:pointer}
.cmd-orb{position:absolute;left:50%;top:calc(50% - 150px);width:440px;height:440px;transform:translate(-50%,-50%);z-index:1;pointer-events:none}
.cmd-word{position:absolute;left:0;right:0;top:50%;transform:translateY(-50%);text-align:center;font-family:Orbitron,'Space Grotesk',sans-serif;font-weight:900;font-size:32px;letter-spacing:.3em;padding-left:.3em;
  background-image:linear-gradient(100deg,#7df9ff 0%,#fff 18%,#7df9ff 30%,#00b8d4 50%,#fff 68%,#7df9ff 80%,#00b8d4 100%);background-size:200% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 0 12px rgba(0,229,255,.6));animation:cmd-shine 4s linear infinite}
.cmd-root button:focus-visible,.cmd-root a:focus-visible{outline:2px solid #7df9ff;outline-offset:2px}
/* the console's own reply line and command bar, placed under the orb */
.os-reply{position:absolute;left:50%;bottom:300px;z-index:20;width:min(calc(100vw - 760px),40rem);transform:translateX(-50%)}
.os-reply .jv-voice-text{text-align:center;text-shadow:0 0 10px rgba(103,232,249,.35)}
.os-heard{display:none}
.os-cmd{position:absolute;left:384px;right:384px;bottom:18px;z-index:20;display:flex;flex-direction:column;align-items:center}
.cmd-no{width:22px;height:22px;border-radius:50%;display:grid;place-items:center;font:600 11px ui-monospace,monospace;color:#021016;background:#5ef3ff;flex:none;box-shadow:0 0 12px rgba(94,243,255,.55)}
.cmd-sub{margin-left:auto;font:11px ui-monospace,monospace;color:#7fa7b4}
.cmd-check{position:relative;flex:1;max-width:1060px;display:flex;align-items:center;gap:8px;padding:10px 14px;border-radius:18px;overflow:hidden;background:linear-gradient(160deg,rgba(14,30,40,.78),rgba(6,12,18,.82));border:1px solid rgba(125,249,255,.14);font-size:13px;flex-wrap:wrap}
.cmd-check b{margin-right:4px}.cmd-check .cmd-chip{padding:5px 11px}
.cmd-sweep{position:absolute;inset:0;background:linear-gradient(90deg,transparent,rgba(94,243,255,.07),transparent);animation:cmd-sw 4s linear infinite;pointer-events:none}
@keyframes cmd-sw{from{transform:translateX(-100%)}to{transform:translateX(100%)}}
.cmd-ok,.cmd-warn,.cmd-bad,.cmd-off{width:7px;height:7px;border-radius:50%;display:inline-block;flex:none}
.cmd-ok{background:#4ade80;box-shadow:0 0 8px #4ade80}.cmd-warn{background:#fbbf24;box-shadow:0 0 8px #fbbf24}.cmd-bad{background:#f87171;box-shadow:0 0 8px #f87171}.cmd-off{background:#475569}
.cmd-ok,.cmd-warn,.cmd-bad{animation:cmd-pulse 2.4s ease-in-out infinite}
.cmd-line{display:flex;align-items:center;gap:8px;font-size:13px;padding:6px 0;white-space:nowrap;border-top:1px solid rgba(255,255,255,.05);min-width:0}
.cmd-h+.cmd-line,form+.cmd-line{border-top:0}
.cmd-line>b{min-width:26px;margin-right:6px;color:#5ef3ff}
.cmd-r{margin-left:auto;font-size:12px;color:#9fbcc6;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:60%}
.cmd-r0{margin-left:auto}
.cmd-amber{color:#fbbf24}.cmd-green{color:#6dffbe}.cmd-tiny{font-size:11px;max-width:120px}
.cmd-sm{min-height:28px;padding:0 10px;font-size:12px}
.cmd-row2{display:flex;align-items:center;gap:12px}.cmd-row2 b{font-size:13px}
.cmd-bars{display:flex;align-items:flex-end;gap:3px;height:32px;margin-top:6px}.cmd-bars span{flex:1;border-radius:3px;background:linear-gradient(180deg,#5ef3ff,rgba(94,243,255,.15))}
.cmd-mid{position:absolute;left:384px;right:384px;bottom:96px;height:196px;display:grid;grid-template-columns:1fr 1fr;gap:12px;z-index:2}
.cmd-big{font-size:28px;font-weight:300}.cmd-big small{font-size:12px;color:#9fbcc6}
.cmd-meter{display:flex;font-size:12px;margin-top:8px}.cmd-meter b{margin-left:auto;font:12px ui-monospace,monospace}
.cmd-track{height:6px;border-radius:6px;background:rgba(255,255,255,.07);overflow:hidden;margin-top:5px}.cmd-track i{display:block;height:100%;border-radius:6px;background:linear-gradient(90deg,#5ef3ff,#a5fff0);transition:width 1.2s cubic-bezier(.3,0,.2,1)}
.cmd-ask{width:100%;height:34px;border-radius:10px;border:1px solid rgba(94,243,255,.25);background:rgba(2,10,14,.6);color:#e6f6fa;padding:0 10px;font:12.5px inherit}
.cmd-ask:focus-visible{outline:2px solid #7df9ff;outline-offset:1px}
.cmd-root button:disabled{opacity:.5;cursor:default}
@media (max-width:1180px){.cmd-col,.cmd-ticker,.cmd-mid,.cmd-check{display:none}.os-reply{width:calc(100% - 32px)}.os-cmd{left:16px;right:16px}}
@media (prefers-reduced-motion:reduce){.cmd-root *{animation:none!important}}
`;
