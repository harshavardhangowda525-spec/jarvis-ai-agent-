"use client";

import { useEffect, useRef, useState } from "react";
import type { Recall } from "@/lib/recall";

/**
 * The recall screen (approved liquid-glass design): JARVIS's orb in the middle, yesterday's dashboards
 * bursting out of it as liquid-glass panels — Razorpay, CRM, what we did, what's next — with streams
 * of light from the orb into each. Only panels with something real in them appear.
 */
type Data = Recall & { line: string };

export function RecallScreen({ initial }: { initial?: Data } = {}) {
  const [d, setD] = useState<Data | null>(initial ?? null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    // opened by the orb with a one-time pass: the day is already here
    if (!initial) fetch("/api/recall").then(async (r) => {
      const j = await r.json().catch(() => null);
      // this browser window hasn't been unlocked: unlock, then straight back here (never a "locked" error)
      if (r.status === 423 || j?.locked) { window.location.href = "/unlock?next=/recall"; return; }
      if (r.status === 401) { window.location.href = "/login?next=/recall"; return; }
      if (j?.ok) setD(j.data); else setErr(j?.error ?? "Couldn't load yesterday.");
    }).catch(() => setErr("Couldn't reach JARVIS."));
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", esc); return () => window.removeEventListener("keydown", esc);
  }, []);

  // corners in order; only the panels that have data take a slot
  const panels: { key: string; el: React.ReactNode }[] = [];
  if (d?.payments) panels.push({ key: "pay", el: <PayPanel p={d.payments} /> });
  if (d?.crm) panels.push({ key: "crm", el: <CrmPanel c={d.crm} /> });
  if (d?.timeline.length) panels.push({ key: "tl", el: <TimelinePanel t={d.timeline} /> });
  if (d?.today.length) panels.push({ key: "today", el: <TodayPanel t={d.today} /> });
  const slots = ["tl", "tr", "bl", "br"];

  return (
    <div className="rc">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div className="rc-aur" aria-hidden><i /><i /><i /><i /></div>
      <div className="rc-noise" aria-hidden /><div className="rc-grid" aria-hidden />
      <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden><defs>
        <linearGradient id="rc-lg" x1="0" x2="1"><stop offset="0" stopColor="#67e8f9" /><stop offset="1" stopColor="#a78bfa" /></linearGradient>
        <linearGradient id="rc-ag" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="rgba(103,232,249,.45)" /><stop offset="1" stopColor="rgba(103,232,249,0)" /></linearGradient>
        <linearGradient id="rc-bg" x1="0" x2="1"><stop offset="0" stopColor="#a5f3fc" /><stop offset="1" stopColor="rgba(167,139,250,.2)" /></linearGradient>
      </defs></svg>
      <div className="rc-top"><span>RECALL{d ? ` · ${d.label}` : ""}</span><button onClick={close} aria-label="Close">ESC ✕</button></div>

      {d && panels.length > 0 && (
        <svg className="rc-beams" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden>
          {panels.map((p, i) => <path key={p.key} className="rc-beam" d={BEAMS[slots[i]]} />)}
        </svg>
      )}
      <div className="rc-orb"><div className="rc-shock" /><div className="rc-ring a" /><div className="rc-ring b" /><div className="rc-ring c" /><OrbCanvas /></div>
      <div className="rc-say">
        <div className="t">{err ?? d?.line ?? "Pulling up yesterday…"}</div>
        <div className="s">{d ? `RECALL · ${d.label}` : "JARVIS"}</div>
      </div>
      {panels.map((p, i) => (
        <section key={p.key} className={`rc-glass ${slots[i]}`} style={{ animationDelay: `${0.05 + i * 0.13}s` }}><div className="rc-in">{p.el}</div></section>
      ))}
    </div>
  );
}

function close() { if (window.opener || window.history.length <= 1) window.close(); else window.location.href = "/dashboard"; }

const inr = (n: number) => `₹ ${Math.round(n).toLocaleString("en-IN")}`;

function CountUp({ to }: { to: number }) {
  const [v, setV] = useState(0);
  useEffect(() => {
    let raf = 0; const t0 = performance.now();
    const go = (t: number) => { const k = Math.min(1, (t - t0 - 600) / 1200); setV(k <= 0 ? 0 : to * (1 - Math.pow(1 - k, 3))); if (k < 1) raf = requestAnimationFrame(go); };
    raf = requestAnimationFrame(go); return () => cancelAnimationFrame(raf);
  }, [to]);
  return <>{inr(v)}</>;
}

function Head({ ic, title, chip, live }: { ic: string; title: string; chip: string; live?: boolean }) {
  return <div className="rc-h"><span className="ic">{ic}</span>{title}<span className={`chip${live ? " live" : ""}`}>{chip}</span></div>;
}

function PayPanel({ p }: { p: NonNullable<Recall["payments"]> }) {
  const max = Math.max(1, ...p.byHour), pts = p.byHour.map((v, i) => [Math.round((i / 7) * 430), Math.round(82 - (v / max) * 70)]);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join(" "), peak = pts.reduce((a, b) => (b[1] < a[1] ? b : a));
  return (
    <>
      <Head ic="₹" title="RAZORPAY" chip="YESTERDAY" live />
      <div className="rc-row1"><div><div className="rc-num"><CountUp to={p.received} /></div><div className="rc-sub">received · {p.count} payment{p.count === 1 ? "" : "s"}{p.pending ? ` · ${p.pending} pending` : ""}</div></div>
        {p.vsPrev != null && <div className="chip" style={{ marginLeft: "auto", color: p.vsPrev >= 0 ? "#86efac" : "#fda4af" }}>{p.vsPrev >= 0 ? "▲" : "▼"} {Math.abs(p.vsPrev)}% vs day before</div>}</div>
      <svg className="rc-chart" viewBox="0 0 430 92" preserveAspectRatio="none" aria-hidden>
        <path className="area" d={`${line} L430 92 L0 92Z`} /><path className="line" d={line} /><circle className="dot" cx={peak[0]} cy={peak[1]} r="4" />
      </svg>
      {p.rows.map((r, i) => <div key={i} className="rc-pill" style={{ animationDelay: `${1.3 + i * 0.15}s` }}><span>{r.who}</span><span className={r.state === "paid" ? "pos" : "pen"}>{r.state === "paid" ? `+ ${inr(r.amount)}` : "pending"}</span></div>)}
    </>
  );
}

function CrmPanel({ c }: { c: NonNullable<Recall["crm"]> }) {
  return (
    <>
      <Head ic="◆" title="CRM" chip="PIPELINE" live />
      <div className="rc-stats">{([["NEW", c.newLeads], ["CALLED", c.called], ["KEEN", c.interested], ["WON", c.won]] as const).map(([k, v]) => <div key={k} className="rc-stat"><b>{v}</b><span>{k}</span></div>)}</div>
      <div className="rc-funnel"><i style={{ width: `${c.reachedPct}%` }} /></div><div className="rc-sub" style={{ marginTop: 6 }}>{c.reachedPct}% of yesterday&apos;s leads reached</div>
      {c.rows.map((r, i) => <div key={i} className="rc-pill" style={{ animationDelay: `${1.3 + i * 0.15}s` }}><span>{r.name}</span><span className="rc-sub">{r.note}</span></div>)}
    </>
  );
}

function TimelinePanel({ t }: { t: Recall["timeline"] }) {
  return (<><Head ic="◷" title="WHAT WE DID" chip="TIMELINE" /><ul className="rc-tl">{t.map((x, i) => <li key={i} style={{ animationDelay: `${1.2 + i * 0.13}s` }}><em>{x.at}</em>{x.text}</li>)}</ul></>);
}
function TodayPanel({ t }: { t: string[] }) {
  return (<><Head ic="➜" title="FOR TODAY" chip={`${t.length} NEXT`} />{t.map((x, i) => <div key={i} className="rc-todo" style={{ animationDelay: `${1.3 + i * 0.15}s` }}><b />{x}</div>)}</>);
}

/** The orb: a rippling particle sphere with a white-hot core, cyan in front and violet behind. */
function OrbCanvas() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current; if (!cv) return; const ctx = cv.getContext("2d"); if (!ctx) return;
    const N = 1300, P: number[][] = [], g = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < N; i++) { const y = 1 - (i / (N - 1)) * 2, r = Math.sqrt(1 - y * y), t = g * i; P.push([Math.cos(t) * r, y, Math.sin(t) * r, Math.random()]); }
    let raf = 0;
    const f = (ms: number) => {
      raf = requestAnimationFrame(f); if (document.hidden) return;
      const t = ms / 1000, w = cv.clientWidth; if (cv.width !== w * 2) { cv.width = w * 2; cv.height = w * 2; }
      ctx.setTransform(2, 0, 0, 2, 0, 0); ctx.clearRect(0, 0, w, w);
      const c = w / 2, R = w * 0.32, lv = 0.2 + 0.2 * Math.abs(Math.sin(t * 2.2));
      const gl = ctx.createRadialGradient(c, c, 0, c, c, R * (1.2 + lv));
      gl.addColorStop(0, "rgba(255,255,255,1)"); gl.addColorStop(0.25, "rgba(165,243,252,.6)"); gl.addColorStop(0.6, "rgba(167,139,250,.25)"); gl.addColorStop(1, "rgba(103,232,249,0)");
      ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(c, c, R * (1.2 + lv), 0, 7); ctx.fill();
      const ry = t * 0.5, rx = Math.sin(t * 0.3) * 0.3, a1 = Math.cos(ry), b1 = Math.sin(ry), a2 = Math.cos(rx), b2 = Math.sin(rx);
      for (const [x0, y0, z0, s] of P) {
        const n = Math.sin(x0 * 4 + t * 1.7) * Math.cos(y0 * 3 - t * 1.3) * Math.sin(z0 * 5 + t), k = 1 + 0.1 * n + lv * 0.35 * n + lv * 0.1;
        const x = x0 * k, y = y0 * k, z = z0 * k, x1 = x * a1 - z * b1, z1 = x * b1 + z * a1, y1 = y * a2 - z1 * b2, z2 = y * b2 + z1 * a2, p = 2.6 / (2.6 + z2);
        const front = 1 - (z2 + 1) / 2;
        ctx.fillStyle = front > 0.5 ? `rgba(207,250,254,${(0.3 + 0.6 * front * (0.6 + 0.4 * s)).toFixed(2)})` : `rgba(167,139,250,${(0.15 + 0.4 * front).toFixed(2)})`;
        ctx.fillRect(c + x1 * R * p, c + y1 * R * p, 1.2 + s * 1.2, 1.2 + s * 1.2);
      }
    };
    raf = requestAnimationFrame(f); return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} className="rc-cv" aria-hidden />;
}

// light streams from the orb (centre) to each corner panel, in a 1000×1000 box
const BEAMS: Record<string, string> = {
  tl: "M500 500 C420 420 360 330 330 280", tr: "M500 500 C580 420 640 330 670 280",
  bl: "M500 500 C420 600 360 720 330 800", br: "M500 500 C580 600 640 720 670 800",
};

const CSS = `
.rc{position:fixed;inset:0;overflow:hidden;background:#02040b;color:#f0fdff;font-family:"Segoe UI Variable","Segoe UI",system-ui,sans-serif;z-index:50}
.rc-aur{position:absolute;inset:-20%;filter:blur(80px) saturate(1.4);opacity:.9}
.rc-aur i{position:absolute;border-radius:50%;mix-blend-mode:screen;animation:rc-drift 14s ease-in-out infinite alternate}
.rc-aur i:nth-child(1){width:50vw;height:50vw;left:10%;top:15%;background:radial-gradient(circle,#0891b2,transparent 65%)}
.rc-aur i:nth-child(2){width:42vw;height:42vw;right:8%;top:5%;background:radial-gradient(circle,#7c3aed,transparent 65%);animation-duration:18s}
.rc-aur i:nth-child(3){width:45vw;height:45vw;left:35%;bottom:-5%;background:radial-gradient(circle,#0ea5e9,transparent 62%);animation-duration:11s}
.rc-aur i:nth-child(4){width:30vw;height:30vw;right:25%;bottom:10%;background:radial-gradient(circle,#14b8a6,transparent 65%);animation-duration:16s}
@keyframes rc-drift{to{transform:translate(80px,-60px) scale(1.15)}}
.rc-noise{position:absolute;inset:0;opacity:.07;background-image:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='200' height='200'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>")}
.rc-grid{position:absolute;inset:0;background-image:linear-gradient(rgba(165,243,252,.06) 1px,transparent 1px),linear-gradient(90deg,rgba(165,243,252,.06) 1px,transparent 1px);background-size:56px 56px;mask-image:radial-gradient(ellipse at 50% 50%,#000 20%,transparent 75%);animation:rc-gm 20s linear infinite}
@keyframes rc-gm{to{background-position:56px 56px}}
.rc-top{position:absolute;left:24px;right:24px;top:18px;display:flex;justify-content:space-between;font-size:11px;letter-spacing:.3em;color:rgba(255,255,255,.6);z-index:5}
.rc-top button{background:rgba(255,255,255,.08);border:0;color:inherit;letter-spacing:.2em;font-size:10px;padding:6px 12px;border-radius:99px;cursor:pointer;box-shadow:inset 0 1px 0 rgba(255,255,255,.3)}
.rc-orb{position:absolute;left:50%;top:50%;width:min(22vh,200px);height:min(22vh,200px);transform:translate(-50%,-50%)}
.rc-cv{position:absolute;inset:0;width:100%;height:100%}
.rc-ring{position:absolute;left:50%;top:50%;border-radius:50%;transform:translate(-50%,-50%);border:1px solid rgba(165,243,252,.18)}
.rc-ring.a{width:130%;height:130%;border-style:dashed;animation:rc-rot 30s linear infinite}
.rc-ring.b{width:160%;height:160%;border-color:rgba(165,243,252,.08);animation:rc-rot 50s linear infinite reverse}
.rc-ring.c{width:118%;height:118%;border:2px solid transparent;border-top-color:rgba(165,243,252,.9);border-right-color:rgba(165,243,252,.3);filter:drop-shadow(0 0 8px #67e8f9);animation:rc-rot 4s linear infinite}
@keyframes rc-rot{to{transform:translate(-50%,-50%) rotate(360deg)}}
.rc-shock{position:absolute;left:50%;top:50%;width:100%;height:100%;border-radius:50%;transform:translate(-50%,-50%);border:2px solid rgba(165,243,252,.7);animation:rc-shock 2.2s ease-out infinite}
@keyframes rc-shock{from{width:90%;height:90%;opacity:1}to{width:260%;height:260%;opacity:0}}
.rc-say{position:absolute;left:50%;top:calc(50% + min(22vh,200px) * .9);transform:translateX(-50%);width:min(380px,90vw);text-align:center}
.rc-say .t{font-size:16px;line-height:1.45;font-weight:300;text-shadow:0 0 22px rgba(103,232,249,.6)}
.rc-say .s{margin-top:10px;font-size:10px;letter-spacing:.5em;color:rgba(165,243,252,.75)}
.rc-beams{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.rc-beam{fill:none;stroke:url(#rc-bg);stroke-width:1.5;stroke-dasharray:6 10;animation:rc-flow 1s linear infinite;opacity:.8;vector-effect:non-scaling-stroke}
@keyframes rc-flow{to{stroke-dashoffset:-32}}
.rc-glass{position:absolute;width:min(470px,31vw);border-radius:28px;overflow:hidden;
 background:linear-gradient(135deg,rgba(255,255,255,.16),rgba(255,255,255,.04) 40%,rgba(255,255,255,.02) 60%,rgba(255,255,255,.10));
 backdrop-filter:blur(22px) saturate(1.8) brightness(1.08);-webkit-backdrop-filter:blur(22px) saturate(1.8) brightness(1.08);
 box-shadow:inset 0 1px 0 rgba(255,255,255,.55),inset 0 -1px 0 rgba(255,255,255,.12),inset 1px 0 0 rgba(255,255,255,.18),inset 0 0 40px rgba(165,243,252,.08),0 30px 80px rgba(0,0,0,.45),0 0 0 .5px rgba(255,255,255,.25);
 animation:rc-emerge 1s cubic-bezier(.16,1.2,.3,1) both}
.rc-glass.tl{left:4vw;top:8vh;--fx:30vw;--fy:34vh}.rc-glass.tr{right:4vw;top:8vh;--fx:-30vw;--fy:34vh}
.rc-glass.bl{left:4vw;bottom:6vh;--fx:30vw;--fy:-30vh}.rc-glass.br{right:4vw;bottom:6vh;--fx:-30vw;--fy:-30vh}
@keyframes rc-emerge{0%{opacity:0;transform:translate(var(--fx),var(--fy)) scale(.08);border-radius:50%;filter:blur(14px) hue-rotate(60deg)}55%{opacity:1;border-radius:60px}100%{transform:none;border-radius:28px;filter:none}}
.rc-glass::before{content:"";position:absolute;inset:-40%;background:linear-gradient(115deg,transparent 42%,rgba(255,255,255,.22) 49%,rgba(255,255,255,.04) 52%,transparent 58%);animation:rc-sheen 5s ease-in-out infinite;pointer-events:none}
@keyframes rc-sheen{0%,55%{transform:translateX(-60%)}100%{transform:translateX(60%)}}
.rc-glass::after{content:"";position:absolute;left:8%;right:8%;top:0;height:46%;border-radius:0 0 50% 50%/0 0 30% 30%;background:linear-gradient(180deg,rgba(255,255,255,.16),transparent);pointer-events:none}
.rc-in{position:relative;z-index:1;padding:18px 20px}
.rc-h{display:flex;align-items:center;gap:9px;font-size:10px;font-weight:600;letter-spacing:.32em;color:rgba(224,252,255,.85)}
.rc-h .ic{width:22px;height:22px;border-radius:8px;display:grid;place-items:center;background:linear-gradient(135deg,rgba(103,232,249,.5),rgba(124,58,237,.4));box-shadow:inset 0 1px 0 rgba(255,255,255,.5),0 0 14px rgba(103,232,249,.5);font-size:11px;letter-spacing:0}
.rc .chip{margin-left:auto;padding:3px 9px;border-radius:99px;font-size:8.5px;letter-spacing:.18em;background:rgba(255,255,255,.1);box-shadow:inset 0 1px 0 rgba(255,255,255,.35)}
.rc .chip.live::before{content:"";display:inline-block;width:5px;height:5px;border-radius:50%;background:#4ade80;box-shadow:0 0 8px #4ade80;margin-right:5px;vertical-align:1px;animation:rc-bl 1.2s infinite}
@keyframes rc-bl{50%{opacity:.25}}
.rc-row1{display:flex;align-items:flex-end;gap:16px;margin-top:10px}
.rc-num{font-size:40px;font-weight:200;background:linear-gradient(180deg,#fff,#a5f3fc);-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 0 16px rgba(103,232,249,.45))}
.rc-sub{font-size:11px;color:rgba(224,252,255,.6);margin-top:2px}
.rc-chart{width:100%;height:92px;margin:10px 0 4px}
.rc-chart .line{fill:none;stroke:url(#rc-lg);stroke-width:2.5;stroke-dasharray:900;stroke-dashoffset:900;animation:rc-draw 1.6s .6s ease forwards;filter:drop-shadow(0 0 6px #67e8f9)}
.rc-chart .area{fill:url(#rc-ag);opacity:0;animation:rc-fade 1s 1.2s forwards}
.rc-chart .dot{fill:#fff;filter:drop-shadow(0 0 6px #fff);opacity:0;animation:rc-fade .4s 2.1s forwards}
@keyframes rc-draw{to{stroke-dashoffset:0}}@keyframes rc-fade{to{opacity:1}}
.rc-pill{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:7px;padding:8px 12px;border-radius:14px;font-size:12px;background:rgba(255,255,255,.07);box-shadow:inset 0 1px 0 rgba(255,255,255,.18);animation:rc-slide .6s both}
@keyframes rc-slide{from{opacity:0;transform:translateY(8px)}}
.rc .pos{color:#86efac;font-weight:600;white-space:nowrap}.rc .pen{color:#fcd34d;font-weight:600}
.rc-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:12px}
.rc-stat{padding:10px 8px;border-radius:16px;text-align:center;background:rgba(255,255,255,.07);box-shadow:inset 0 1px 0 rgba(255,255,255,.2)}
.rc-stat b{display:block;font-size:24px;font-weight:300}.rc-stat span{font-size:9px;letter-spacing:.12em;color:rgba(224,252,255,.6)}
.rc-funnel{height:8px;border-radius:9px;margin-top:12px;background:rgba(255,255,255,.08);overflow:hidden}
.rc-funnel i{display:block;height:100%;border-radius:9px;background:linear-gradient(90deg,#22d3ee,#a78bfa);box-shadow:0 0 12px #22d3ee;animation:rc-fill 1.4s .8s cubic-bezier(.2,.8,.2,1) both}
@keyframes rc-fill{from{width:0}}
.rc-tl{list-style:none;position:relative;margin-top:8px;padding-left:18px}
.rc-tl::before{content:"";position:absolute;left:5px;top:6px;bottom:6px;width:2px;border-radius:2px;background:linear-gradient(180deg,#67e8f9,rgba(167,139,250,.3))}
.rc-tl li{position:relative;padding:6px 0;font-size:12.5px;animation:rc-slide .6s both}
.rc-tl li::before{content:"";position:absolute;left:-17px;top:11px;width:8px;height:8px;border-radius:50%;background:#02040b;border:2px solid #67e8f9;box-shadow:0 0 8px #67e8f9}
.rc-tl li em{font-style:normal;font-size:10.5px;color:rgba(165,243,252,.7);margin-right:8px;font-family:ui-monospace,monospace}
.rc-todo{display:flex;align-items:center;gap:10px;margin-top:8px;padding:9px 12px;border-radius:14px;font-size:12.5px;background:rgba(255,255,255,.07);box-shadow:inset 0 1px 0 rgba(255,255,255,.18);animation:rc-slide .6s both}
.rc-todo b{width:18px;height:18px;flex:none;border-radius:6px;border:1.5px solid rgba(165,243,252,.6)}
@media (max-width:900px){.rc-glass{position:relative;left:auto!important;right:auto!important;top:auto!important;bottom:auto!important;width:calc(100% - 32px);margin:12px 16px}.rc{overflow:auto}.rc-orb,.rc-say,.rc-beams{display:none}.rc-top{position:relative;padding:18px 0}}
@media (prefers-reduced-motion:reduce){.rc *{animation-duration:.01ms!important;animation-iteration-count:1!important}}
`;
