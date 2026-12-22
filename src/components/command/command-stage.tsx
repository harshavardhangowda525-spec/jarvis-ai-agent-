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
const COLORS = ["#7df9ff", "#c39bff", "#3dffa8", "#ffc46b"];

export function CommandStage({ state, getLevel, userName, onSay }: { state: OrbState; getLevel: () => number; userName: string; onSay: (t: string) => void }) {
  const [d, setD] = useState<Data | null>(null);
  const [sent, setSent] = useState<Record<string, string>>({});
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let dead = false;
    const pull = () => fetch("/api/command", { cache: "no-store" }).then((r) => r.json()).then((j) => { if (!dead && j?.ok) setD(j.data); }).catch(() => {});
    pull();
    const a = setInterval(() => { if (!document.hidden) void pull(); }, 45_000), b = setInterval(() => setNow(new Date()), 30_000);
    return () => { dead = true; clearInterval(a); clearInterval(b); };
  }, []);
  const answer = async (id: string, action: "send" | "skip") => {
    setSent((s) => ({ ...s, [id]: action === "send" ? "Sending…" : "Skipped" }));
    const r = await fetch("/api/desktop/replies", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, action }) }).then((x) => x.json()).catch(() => null);
    setSent((s) => ({ ...s, [id]: action === "skip" ? "Skipped" : r?.ok && r.data?.ok !== false ? "Sent" : "Couldn't send" }));
  };
  const hour = now.getHours();
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const total = (d?.pipeline ?? []).reduce((s, p) => s + p.n, 0) || 1;
  const ticker = (d?.activity ?? []).map((a) => a.text);

  return (
    <div className="cmd-root" aria-label="JARVIS command centre">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div aria-hidden className="cmd-dots" />
      <div aria-hidden className="cmd-scan" />

      <header className="cmd-head">
        <div>
          <div className="cmd-date">{now.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" }).toUpperCase()} · {hhmm(now.toISOString())}</div>
          <h1 className="cmd-hello">{greet}, {userName}</h1>
        </div>
        <div className="cmd-chips">
          <span className="cmd-chip"><i className="cmd-live" />Brain · Claude</span>
          <span className="cmd-chip"><i style={{ background: d?.laptopOnline ? "#3dffa8" : "#64748b" }} />Laptop {d?.laptopOnline ? "online" : "offline"}</span>
          <span className="cmd-chip"><i style={{ background: "#3dffa8" }} />Calls agent</span>
        </div>
      </header>

      {ticker.length > 0 && (
        <div className="cmd-ticker"><span className="cmd-tag">LIVE</span>
          <div className="cmd-tick-in"><div className="cmd-tick">{[...ticker, ...ticker].map((t, i) => <span key={i}>{t}</span>)}</div></div>
        </div>
      )}

      <div className="cmd-col cmd-left">
        <section className="cmd-card" style={{ animationDelay: ".1s" }} aria-label="Calls answered for you">
          <div className="cmd-h"><h2>CALLS ANSWERED FOR YOU</h2><span>Last 3 days</span></div>
          {!d?.calls.length && <p className="cmd-empty">No missed calls — the receptionist will log them here.</p>}
          {d?.calls.map((c) => (
            <div key={c.id} className={c.urgent ? "cmd-row cmd-urgent" : "cmd-row"}>
              <span className="cmd-av" style={{ color: c.urgent ? "#fca5a5" : c.personal ? "#d7b8ff" : "#7df9ff" }}>{c.name.slice(0, 1).toUpperCase()}</span>
              <div className="cmd-grow"><div className="cmd-t">{c.name}{c.business ? ` · ${c.business}` : ""}{c.urgent && <b className="cmd-u">URGENT</b>}</div>
                <div className="cmd-s">{c.needs}{c.callback ? ` · ${c.callback}` : ""}</div></div>
              <a className="cmd-callbtn" href={`tel:${c.number}`} aria-label={`Call ${c.name} back`}><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" /></svg></a>
            </div>
          ))}
        </section>
        <section className="cmd-card cmd-fill" style={{ animationDelay: ".2s" }} aria-label="WhatsApp replies waiting">
          <div className="cmd-h"><h2>WHATSAPP DESK</h2>{!!d?.drafts.length && <span className="cmd-pill">{d.drafts.length} waiting</span>}</div>
          {!d?.drafts.length && <p className="cmd-empty">Nothing waiting for your yes.</p>}
          {d?.drafts.map((x) => (
            <div key={x.id} className="cmd-draft">
              <div className="cmd-s">{x.who} · “{x.incoming}”</div>
              <p>{x.reply}</p>
              {sent[x.id] ? <div className="cmd-s" style={{ color: "#6dffbe" }}>{sent[x.id]}</div> : (
                <div className="cmd-btns"><button type="button" className="cmd-go" onClick={() => void answer(x.id, "send")}>Send</button>
                  <button type="button" className="cmd-ghost" onClick={() => onSay(`Change the WhatsApp reply to ${x.who}: `)}>Edit</button>
                  <button type="button" className="cmd-ghost" onClick={() => void answer(x.id, "skip")}>Skip</button></div>
              )}
            </div>
          ))}
        </section>
      </div>

      <Orb state={state} getLevel={getLevel} />

      <div className="cmd-col cmd-right">
        <section className="cmd-card" style={{ animationDelay: ".15s" }} aria-label="Pipeline">
          <div className="cmd-h"><h2>PIPELINE</h2><span>Leads</span></div>
          {!d?.pipeline.length ? <p className="cmd-empty">No leads yet.</p> : <>
            <div className="cmd-bar">{d.pipeline.map((p, i) => <span key={p.status} style={{ flex: p.n / total, background: COLORS[i % 4] }} />)}</div>
            <div className="cmd-stats">{d.pipeline.map((p) => <div key={p.status}><b>{p.n}</b>{p.status.replace(/_/g, " ")}</div>)}</div>
          </>}
        </section>
        <section className="cmd-card" style={{ animationDelay: ".25s" }} aria-label="NIFTYBEES">
          <div className="cmd-h"><h2>NIFTYBEES</h2>{d?.market && <span style={{ color: d.market.change >= 0 ? "#6dffbe" : "#fca5a5" }}>{d.market.change >= 0 ? "▲" : "▼"} {Math.abs(d.market.changePct).toFixed(2)}%</span>}</div>
          {d?.market ? <>
            <div className="cmd-price">₹{d.market.price.toFixed(2)}</div>
            <Spark points={d.market.points} up={d.market.change >= 0} />
            <div className="cmd-s">{d.market.note} · not financial advice</div>
          </> : <p className="cmd-empty">Market data is loading…</p>}
        </section>
        <section className="cmd-card cmd-fill" style={{ animationDelay: ".35s" }} aria-label="Up next">
          <div className="cmd-h"><h2>UP NEXT</h2></div>
          {!d?.upcoming.length && <p className="cmd-empty">Nothing on your calendar in the next 3 days.</p>}
          {d?.upcoming.map((e, i) => <div key={i} className="cmd-next"><span>{when(e.at)}</span>{e.title}</div>)}
          <div className="cmd-quick">
            <button type="button" onClick={() => onSay("Give me my morning brief")}>Morning brief</button>
            <button type="button" onClick={() => onSay("Pull up my business work")}>Business work</button>
          </div>
        </section>
      </div>
    </div>
  );
}

function Spark({ points, up }: { points: number[]; up: boolean }) {
  if (points.length < 2) return null;
  const lo = Math.min(...points), hi = Math.max(...points), w = 300, h = 56, span = hi - lo || 1;
  const xy = points.map((p, i) => `${(i / (points.length - 1)) * w},${h - 4 - ((p - lo) / span) * (h - 8)}`);
  const c = up ? "#3dffa8" : "#f87171";
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width="100%" height={h} role="img" aria-label="Recent price line" style={{ display: "block", margin: "4px 0" }}>
      <defs><linearGradient id="cmdspark" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={c} stopOpacity=".3" /><stop offset="1" stopColor={c} stopOpacity="0" /></linearGradient></defs>
      <path d={`M${xy.join(" L")} L${w},${h} L0,${h} Z`} fill="url(#cmdspark)" />
      <path className="cmd-draw" d={`M${xy.join(" L")}`} fill="none" stroke={c} strokeWidth="2" />
    </svg>
  );
}

/** The approved particle orb: globe of light points, tilted orbits, turning arcs, voice ring, JARVIS in the middle. */
function Orb({ state, getLevel }: { state: OrbState; getLevel: () => number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef(state); stateRef.current = state;
  const levelRef = useRef(getLevel); levelRef.current = getLevel;
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const S = 520, dpr = Math.min(2, window.devicePixelRatio || 1);
    el.width = S * dpr; el.height = S * dpr;
    const c = el.getContext("2d"); if (!c) return;
    c.scale(dpr, dpr);
    const N = 1800, g = Math.PI * (3 - Math.sqrt(5));
    const pts = Array.from({ length: N }, (_, i) => { const y = 1 - (i / (N - 1)) * 2, r = Math.sqrt(1 - y * y), th = g * i; return [Math.cos(th) * r, y, Math.sin(th) * r, Math.random()]; });
    const rings = [[1.4, 1.15, .2, 90], [1.58, -.5, .9, 70], [1.76, .35, -.6, 110]];
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    let raf = 0, energy = .3, hue = 0; const t0 = performance.now();
    const draw = (t: number) => {
      const st = stateRef.current, busy = st === "thinking";
      const target = st === "speaking" ? 1 : busy ? .6 : st === "listening" ? .45 : .22;
      energy += (target - energy) * .05; hue += ((busy ? 1 : 0) - hue) * .05;
      let lvl = 0; try { lvl = Math.min(1, levelRef.current() * 3); } catch { /* no audio yet */ }
      const voice = st === "speaking" ? Math.max(lvl, .25 + .25 * Math.abs(Math.sin(t * 7))) : st === "listening" ? lvl : 0;
      const cx = S / 2, cy = S / 2, R = 108, e = energy, h = hue;
      const rgb = (d: number) => `${(90 + 150 * d + 60 * h) | 0},${(220 + 35 * d - 80 * h) | 0},255`;
      c.clearRect(0, 0, S, S); c.globalCompositeOperation = "lighter";
      const core = c.createRadialGradient(cx, cy, 0, cx, cy, R * 1.3);
      core.addColorStop(0, `rgba(${(120 + 80 * h) | 0},${(230 - 90 * h) | 0},255,${.24 + voice * .3})`); core.addColorStop(1, "rgba(0,0,0,0)");
      c.fillStyle = core; c.beginPath(); c.arc(cx, cy, R * 1.3, 0, 7); c.fill();
      const ry = t * (.18 + e * .25 + h * .6), rx = .38 + Math.sin(t * .3) * .12, cyR = Math.cos(ry), syR = Math.sin(ry), cxR = Math.cos(rx), sxR = Math.sin(rx);
      for (const p of pts) {
        const s = 1 + Math.sin(p[1] * 6 + t * 4) * Math.cos(p[0] * 5 - t * 3) * (.03 + voice * .16 * e) + Math.sin(p[3] * 40 + t * 2) * .012;
        const x = p[0] * s, y = p[1] * s, z = p[2] * s;
        const x1 = x * cyR - z * syR, z1 = x * syR + z * cyR, y1 = y * cxR - z1 * sxR, z2 = y * sxR + z1 * cxR;
        const k = 3 / (3 + z2), d = Math.max(0, Math.min(1, (1 - z2) / 2)), sz = .8 + d * 2;
        c.fillStyle = `rgba(${rgb(d)},${.2 + d * .8})`; c.fillRect(cx + x1 * R * k - sz / 2, cy + y1 * R * k - sz / 2, sz, sz);
      }
      rings.forEach(([m, tl, tw, n], r) => {
        const rr = m * R;
        for (let j = 0; j < n; j++) {
          const ang = j / n * Math.PI * 2 + t * (.25 + e * .5 + h) * (r % 2 ? -1 : 1), qx = Math.cos(ang) * rr, qz = Math.sin(ang) * rr;
          const qy1 = -qz * Math.sin(tl), qz1 = qz * Math.cos(tl), qx1 = qx * Math.cos(tw) - qy1 * Math.sin(tw), qy2 = qx * Math.sin(tw) + qy1 * Math.cos(tw);
          const kk = 3 / (3 + qz1 / R), dd = (1 - qz1 / rr) / 2;
          c.fillStyle = `rgba(${(160 + 60 * h) | 0},${(250 - 70 * h) | 0},255,${.15 + dd * .7})`;
          c.beginPath(); c.arc(cx + qx1 * kk, cy + qy2 * kk, (j % 23 === 0 ? 3 : 1.1) * (.6 + dd), 0, 7); c.fill();
        }
      });
      c.globalCompositeOperation = "source-over"; c.lineCap = "round";
      for (let q = 0; q < 3; q++) {
        const rad = R * (2 + q * .08), s0 = t * (q % 2 ? -.4 : .3) * (1 + h * 2) + q;
        c.strokeStyle = `rgba(125,249,255,${.4 - q * .1})`; c.lineWidth = q === 0 ? 2 : 1;
        for (let s2 = 0; s2 < 3; s2++) { c.beginPath(); c.arc(cx, cy, rad, s0 + s2 * 2.09, s0 + s2 * 2.09 + .7 + q * .15); c.stroke(); }
      }
      c.strokeStyle = `rgba(${(125 + 70 * h) | 0},${(249 - 90 * h) | 0},255,.55)`; c.lineWidth = 2;
      for (let b = 0; b < 96; b++) {
        const an = b / 96 * Math.PI * 2, r0 = R * 1.86;
        const amp = st === "speaking" ? 3 + Math.abs(Math.sin(b * .7 + t * 11) * Math.cos(b * .23 - t * 5)) * 26 * voice : busy ? 4 + 3 * Math.sin(b * .5 + t * 8) : st === "listening" ? 2 + voice * 20 * Math.abs(Math.sin(b + t * 6)) : 2 + Math.sin(b + t * 2);
        c.beginPath(); c.moveTo(cx + Math.cos(an) * r0, cy + Math.sin(an) * r0); c.lineTo(cx + Math.cos(an) * (r0 + amp), cy + Math.sin(an) * (r0 + amp)); c.stroke();
      }
    };
    const tick = (now: number) => { draw((now - t0) / 1000); if (!mq.matches) raf = requestAnimationFrame(tick); };
    const restart = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(tick); };
    restart(); mq.addEventListener?.("change", restart);
    return () => { cancelAnimationFrame(raf); mq.removeEventListener?.("change", restart); };
  }, []);
  return (
    <div className="cmd-orb">
      <canvas ref={ref} aria-hidden style={{ width: 520, height: 520 }} />
      <span className="cmd-word">JARVIS</span>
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
.cmd-head{position:absolute;left:24px;right:250px;top:16px;display:flex;align-items:center;justify-content:space-between;gap:16px;z-index:2}
.cmd-date{font-size:12px;letter-spacing:.24em;color:#7fa7b4}
.cmd-hello{margin:2px 0 0;font-size:22px;font-weight:600}
.cmd-chips{display:flex;gap:8px;flex-wrap:wrap;font-size:12px}
.cmd-chip{display:inline-flex;align-items:center;gap:7px;padding:7px 12px;border-radius:999px;border:1px solid rgba(125,249,255,.2);background:rgba(8,20,28,.7)}
.cmd-chip i{width:7px;height:7px;border-radius:50%;display:inline-block}
.cmd-live{background:#3dffa8;animation:cmd-pulse 1.6s ease-in-out infinite}
.cmd-ticker{position:absolute;left:372px;right:372px;top:84px;height:34px;border-radius:12px;background:rgba(8,18,26,.7);border:1px solid rgba(125,249,255,.12);overflow:hidden;display:flex;align-items:center;z-index:2}
.cmd-tag{flex:none;height:34px;padding:0 12px;display:grid;place-items:center;font:500 10px ui-monospace,monospace;letter-spacing:.2em;color:#021016;background:#7df9ff}
.cmd-tick-in{overflow:hidden;flex:1}.cmd-tick{display:flex;gap:44px;width:max-content;padding-left:18px;font-size:12.5px;color:#a9cbd5;white-space:nowrap;animation:cmd-tick 50s linear infinite}
.cmd-col{position:absolute;top:84px;bottom:24px;width:330px;display:flex;flex-direction:column;gap:14px;z-index:2}
.cmd-left{left:24px}.cmd-right{right:24px}
.cmd-card{border-radius:20px;padding:16px;background:linear-gradient(160deg,rgba(14,30,40,.78),rgba(6,12,18,.82));border:1px solid rgba(125,249,255,.14);animation:cmd-rise .8s cubic-bezier(.16,1,.3,1) both;overflow:hidden}
.cmd-fill{flex:1;min-height:0;overflow-y:auto}
.cmd-h{display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;font-size:12px;color:#7df9ff}
.cmd-h h2{margin:0;font-size:12px;letter-spacing:.18em;color:#8fc7d4;font-weight:600}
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
.cmd-orb{position:absolute;left:50%;top:44%;width:520px;height:520px;transform:translate(-50%,-50%);z-index:1;pointer-events:none}
.cmd-word{position:absolute;left:0;right:0;top:50%;transform:translateY(-50%);text-align:center;font-family:Orbitron,'Space Grotesk',sans-serif;font-weight:900;font-size:32px;letter-spacing:.3em;padding-left:.3em;
  background-image:linear-gradient(100deg,#7df9ff 0%,#fff 18%,#7df9ff 30%,#00b8d4 50%,#fff 68%,#7df9ff 80%,#00b8d4 100%);background-size:200% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 0 12px rgba(0,229,255,.6));animation:cmd-shine 4s linear infinite}
.cmd-root button:focus-visible,.cmd-root a:focus-visible{outline:2px solid #7df9ff;outline-offset:2px}
/* the console's own reply line and command bar, placed under the orb */
.os-reply{position:absolute;left:50%;bottom:96px;z-index:20;width:min(calc(100vw - 760px),40rem);transform:translateX(-50%)}
.os-reply .jv-voice-text{text-align:center;text-shadow:0 0 10px rgba(103,232,249,.35)}
.os-heard{display:none}
.os-cmd{position:absolute;left:372px;right:372px;bottom:22px;z-index:20;display:flex;flex-direction:column;align-items:center}
@media (max-width:1180px){.cmd-col,.cmd-ticker{display:none}.os-reply{width:calc(100% - 32px)}.os-cmd{left:16px;right:16px}}
@media (prefers-reduced-motion:reduce){.cmd-root *{animation:none!important}}
`;
