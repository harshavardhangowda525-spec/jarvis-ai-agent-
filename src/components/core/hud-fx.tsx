"use client";

import { useEffect, useMemo, useRef } from "react";
import { skipFrame, watchSize } from "@/lib/perf";

/** Living background: a hexagon lattice with energy pulses running through it, drifting dust and a radar sweep. */
export function HexField() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current; if (!cv) return;
    const ctx = cv.getContext("2d"); if (!ctx) return;
    let w = 0, h = 0, raf = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const R = 26;
    let cells: { x: number; y: number; d: number; path: Path2D }[] = [];
    const dust = Array.from({ length: 90 }, () => ({ x: Math.random(), y: Math.random(), v: 0.00008 + Math.random() * 0.00025, r: Math.random() * 1.4 + 0.3 }));
    const pulses: { t0: number; x: number; y: number }[] = [];
    const fit = () => {
      w = cv.clientWidth; h = cv.clientHeight; cv.width = w * dpr; cv.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cells = [];
      const dx = R * Math.sqrt(3), dy = R * 1.5;
      for (let row = -1; row * dy < h + R; row++) for (let col = -1; col * dx < w + R; col++) {
        const x = col * dx + (row % 2 ? dx / 2 : 0), y = row * dy;
        const path = new Path2D();
        for (let i = 0; i < 6; i++) { const a = Math.PI / 3 * i + Math.PI / 6; path[i ? "lineTo" : "moveTo"](x + (R - 2) * Math.cos(a), y + (R - 2) * Math.sin(a)); }
        path.closePath();
        cells.push({ x, y, d: Math.hypot(x - w / 2, y - h * 0.44), path });
      }
    };
    fit(); window.addEventListener("resize", fit);
    const t0 = performance.now();
    const draw = () => {
      raf = requestAnimationFrame(draw);
      if (document.hidden || skipFrame(draw)) return;
      const t = (performance.now() - t0) / 1000;
      ctx.clearRect(0, 0, w, h);
      if (Math.random() < 0.02) pulses.push({ t0: t, x: w / 2, y: h * 0.44 });
      while (pulses.length && t - pulses[0].t0 > 6) pulses.shift();
      const maxD = Math.hypot(w, h) / 2;
      for (const c of cells) {
        const fade = Math.max(0, 1 - c.d / (maxD * 0.95));
        let a = 0.035 * fade;
        for (const p of pulses) { const front = (t - p.t0) * 260; const k = Math.max(0, 1 - Math.abs(c.d - front) / 40); a += k * 0.22 * fade; }
        a += 0.04 * fade * Math.max(0, Math.sin(t * 0.8 + c.x * 0.013 + c.y * 0.021) - 0.85) * 6;
        if (a < 0.01) continue;
        ctx.strokeStyle = `rgba(103,232,249,${a.toFixed(3)})`; ctx.lineWidth = 1; ctx.stroke(c.path);
      }
      // radar sweep from the orb
      const ang = t * 0.6;
      const g = ctx.createConicGradient ? ctx.createConicGradient(ang, w / 2, h * 0.44) : null;
      if (g) {
        g.addColorStop(0, "rgba(103,232,249,0.10)"); g.addColorStop(0.06, "rgba(103,232,249,0)"); g.addColorStop(1, "rgba(103,232,249,0)");
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(w / 2, h * 0.44, Math.min(w, h) * 0.62, 0, Math.PI * 2); ctx.fill();
      }
      for (const p of dust) {
        p.y -= p.v * 16; if (p.y < -0.02) { p.y = 1.02; p.x = Math.random(); }
        ctx.fillStyle = `rgba(165,243,252,${(0.25 + 0.35 * Math.sin(t * 2 + p.x * 20) ** 2).toFixed(2)})`;
        ctx.beginPath(); ctx.arc(p.x * w, p.y * h, p.r, 0, Math.PI * 2); ctx.fill();
      }
    };
    draw();
    return () => { cancelAnimationFrame(raf); window.removeEventListener("resize", fit); };
  }, []);
  return <canvas ref={ref} className="absolute inset-0 h-full w-full" aria-hidden />;
}

/** Holographic rings around the orb: tick dials, arc segments and a text band, each turning at its own speed. */
export function HudRings({ size, active, label }: { size: number; active: boolean; label: string }) {
  const S = size + 200, c = S / 2;
  const ticks = useMemo(() => Array.from({ length: 120 }, (_, i) => i), []);
  const text = `${label} · J.A.R.V.I.S · NEURAL INTERFACE · ALL SYSTEMS NOMINAL · `;
  const arc = (r: number, a0: number, a1: number) => {
    const p = (a: number) => `${c + r * Math.cos((a * Math.PI) / 180)} ${c + r * Math.sin((a * Math.PI) / 180)}`;
    return `M ${p(a0)} A ${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${p(a1)}`;
  };
  const r1 = size / 2 + 20, r2 = size / 2 + 38, r3 = size / 2 + 58, r4 = size / 2 + 76;
  return (
    <svg width={S} height={S} viewBox={`0 0 ${S} ${S}`} className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2" aria-hidden>
      <defs>
        <path id="core-text-path" d={`M ${c} ${c} m -${r3} 0 a ${r3} ${r3} 0 1 1 ${r3 * 2} 0 a ${r3} ${r3} 0 1 1 -${r3 * 2} 0`} />
        <filter id="core-glow"><feGaussianBlur stdDeviation="2.2" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
      </defs>
      <g className="hud-spin" style={{ transformOrigin: `${c}px ${c}px`, animationDuration: "60s" }}>
        {ticks.map((i) => {
          const a = (i / 120) * Math.PI * 2, long = i % 10 === 0;
          return <line key={i} x1={c + r1 * Math.cos(a)} y1={c + r1 * Math.sin(a)} x2={c + (r1 + (long ? 10 : 4)) * Math.cos(a)} y2={c + (r1 + (long ? 10 : 4)) * Math.sin(a)}
            stroke={`rgba(103,232,249,${long ? 0.65 : 0.25})`} strokeWidth={long ? 1.4 : 1} />;
        })}
      </g>
      <g className="hud-spin-rev" style={{ transformOrigin: `${c}px ${c}px`, animationDuration: active ? "9s" : "26s" }} filter="url(#core-glow)">
        <path d={arc(r2, 0, 62)} stroke="rgba(103,232,249,.85)" strokeWidth="2.5" fill="none" strokeLinecap="round" />
        <path d={arc(r2, 120, 150)} stroke="rgba(103,232,249,.5)" strokeWidth="2.5" fill="none" strokeLinecap="round" />
        <path d={arc(r2, 200, 300)} stroke="rgba(103,232,249,.7)" strokeWidth="1.5" fill="none" strokeDasharray="2 5" />
      </g>
      <g className="hud-spin" style={{ transformOrigin: `${c}px ${c}px`, animationDuration: "48s" }}>
        <text fill="rgba(165,243,252,.45)" fontSize="10" letterSpacing="5" fontFamily="ui-monospace, monospace">
          <textPath href="#core-text-path">{text}{text}</textPath>
        </text>
      </g>
      <g className="hud-spin" style={{ transformOrigin: `${c}px ${c}px`, animationDuration: active ? "5s" : "14s" }} filter="url(#core-glow)">
        <path d={arc(r4, -20, 20)} stroke="rgba(165,243,252,.9)" strokeWidth="3" fill="none" strokeLinecap="round" />
        <path d={arc(r4, 160, 200)} stroke="rgba(165,243,252,.9)" strokeWidth="3" fill="none" strokeLinecap="round" />
        <circle cx={c + r4} cy={c} r="3" fill="#cffafe" />
        <circle cx={c - r4} cy={c} r="3" fill="#cffafe" />
      </g>
      <circle cx={c} cy={c} r={r4 + 16} fill="none" stroke="rgba(103,232,249,.08)" strokeWidth="1" strokeDasharray="1 7" />
      {[0, 90, 180, 270].map((a) => {
        const rad = (a * Math.PI) / 180;
        return <line key={a} x1={c + (r4 + 8) * Math.cos(rad)} y1={c + (r4 + 8) * Math.sin(rad)} x2={c + (r4 + 30) * Math.cos(rad)} y2={c + (r4 + 30) * Math.sin(rad)} stroke="rgba(103,232,249,.5)" strokeWidth="1" />;
      })}
    </svg>
  );
}

/** Live audio spectrum: bars that dance with the voice level (idle shimmer when quiet). */
export function Spectrum({ getLevel, bars = 32, className }: { getLevel: () => number; bars?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const lvl = useRef(getLevel); lvl.current = getLevel;
  useEffect(() => {
    const cv = ref.current; if (!cv) return; const ctx = cv.getContext("2d"); if (!ctx) return;
    let raf = 0; const vals = new Array(bars).fill(0); const size = watchSize(cv);
    const draw = () => {
      raf = requestAnimationFrame(draw); if (document.hidden || skipFrame(draw)) return;
      const w = size.w, h = size.h, t = performance.now() / 1000;
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      const L = Math.min(1, lvl.current() * 2.4);
      ctx.clearRect(0, 0, w, h);
      const bw = w / bars;
      for (let i = 0; i < bars; i++) {
        const target = 0.06 + 0.05 * Math.sin(t * 3 + i * 0.7) ** 2 + L * (0.35 + 0.65 * Math.abs(Math.sin(t * 9 + i * 1.3)) * Math.sin((i / bars) * Math.PI));
        vals[i] += (target - vals[i]) * 0.3;
        const bh = Math.max(1, vals[i] * h);
        ctx.fillStyle = `rgba(103,232,249,${(0.35 + vals[i] * 0.65).toFixed(2)})`;
        ctx.fillRect(i * bw + 1, (h - bh) / 2, bw - 2, bh);
      }
    };
    draw(); return () => { cancelAnimationFrame(raf); size.stop(); };
  }, [bars]);
  return <canvas ref={ref} className={className} aria-hidden />;
}

/** A scrolling column of system telemetry (hex addresses and readings), like a terminal feed. */
export function DataStream({ lines = 9 }: { lines?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    // decoration only (no made-up readings): codes and glyphs scrolling like a terminal
    const word = () => {
      const hex = () => Math.floor(Math.random() * 0xffffff).toString(16).toUpperCase().padStart(6, "0");
      const k = Math.random();
      return k < 0.33 ? `0x${hex()} ▸ ${hex()}` : k < 0.66 ? `${hex()}:${hex().slice(0, 4)}  ░▒▓` : `◇ ${hex()} ${hex()}`;
    };
    const t = setInterval(() => {
      if (document.hidden) return;
      const row = document.createElement("div"); row.textContent = word(); row.className = "core-stream-row";
      el.appendChild(row); while (el.childNodes.length > lines) el.removeChild(el.firstChild!);
    }, 900);
    return () => clearInterval(t);
  }, [lines]);
  return <div ref={ref} className="font-mono text-[9.5px] leading-[15px] text-cyan-200/45" aria-hidden />;
}

/** A sparkline that keeps drawing itself (system load style). */
export function Spark({ className }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current; if (!cv) return; const ctx = cv.getContext("2d"); if (!ctx) return;
    const pts: number[] = Array.from({ length: 60 }, () => 0.5); let raf = 0, last = 0, v = 0.5; const size = watchSize(cv);
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw); if (document.hidden || skipFrame(draw)) return;
      if (now - last > 90) { last = now; v = Math.min(0.95, Math.max(0.08, v + (Math.random() - 0.5) * 0.18)); pts.push(v); pts.shift(); }
      const w = size.w, h = size.h;
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      ctx.clearRect(0, 0, w, h);
      const grad = ctx.createLinearGradient(0, 0, 0, h); grad.addColorStop(0, "rgba(103,232,249,.35)"); grad.addColorStop(1, "rgba(103,232,249,0)");
      ctx.beginPath(); pts.forEach((p, i) => { const x = (i / (pts.length - 1)) * w, y = h - p * h; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
      ctx.strokeStyle = "rgba(165,243,252,.85)"; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath(); ctx.fillStyle = grad; ctx.fill();
    };
    raf = requestAnimationFrame(draw); return () => { cancelAnimationFrame(raf); size.stop(); };
  }, []);
  return <canvas ref={ref} className={className} aria-hidden />;
}

/** A circular gauge: the value arc fills with a glow, a dashed ring turns over it while it's online. */
export function RingGauge({ label, on, sub, size = 64 }: { label: string; on: boolean | undefined; sub: string; size?: number }) {
  const r = size / 2 - 6, c = size / 2, len = 2 * Math.PI * r;
  const v = on ? 1 : on === false ? 0.12 : 0;
  return (
    <div className="flex flex-col items-center">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <circle cx={c} cy={c} r={r} fill="none" stroke="rgba(255,255,255,.07)" strokeWidth="3" />
        <circle cx={c} cy={c} r={r} fill="none" stroke={on ? "#67e8f9" : "rgba(255,255,255,.3)"} strokeWidth="3" strokeLinecap="round"
          strokeDasharray={`${len * v} ${len}`} transform={`rotate(-90 ${c} ${c})`} style={{ transition: "stroke-dasharray 1.2s ease", filter: on ? "drop-shadow(0 0 4px #67e8f9)" : undefined }} />
        <g className={on ? "hud-spin" : undefined} style={{ transformOrigin: `${c}px ${c}px`, animationDuration: "6s" }}>
          <circle cx={c} cy={c} r={r - 7} fill="none" stroke="rgba(103,232,249,.45)" strokeWidth="1" strokeDasharray="2 4" />
        </g>
        <g className={on ? "hud-spin-rev" : undefined} style={{ transformOrigin: `${c}px ${c}px`, animationDuration: "3.5s" }}>
          <path d={`M ${c} ${c - r + 12} A ${r - 12} ${r - 12} 0 0 1 ${c + r - 12} ${c}`} fill="none" stroke={on ? "rgba(165,243,252,.8)" : "rgba(255,255,255,.15)"} strokeWidth="1.5" />
        </g>
        <circle cx={c} cy={c} r="3" fill={on ? "#cffafe" : "rgba(255,255,255,.25)"} className={on ? "core-blink" : undefined} />
      </svg>
      <div className="mt-1 text-[8.5px] tracking-[0.2em] text-white/75">{label}</div>
      <div className={on ? "text-[8px] uppercase tracking-[0.18em] text-cyan-200/80" : "text-[8px] uppercase tracking-[0.18em] text-white/30"}>{sub}</div>
    </div>
  );
}

/**
 * The agent network: JARVIS at the centre, its agents around it, and packets of light travelling
 * along the links (faster and more of them while agents are working).
 */
export function AgentNet({ busy, agents, className }: { busy: number; agents: string[]; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const busyRef = useRef(busy); busyRef.current = busy;
  useEffect(() => {
    const cv = ref.current; if (!cv) return; const ctx = cv.getContext("2d"); if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let raf = 0;
    const packets: { a: number; b: number; t: number; v: number }[] = [];
    const t0 = performance.now(); const size = watchSize(cv);
    const draw = () => {
      raf = requestAnimationFrame(draw); if (document.hidden || skipFrame(draw)) return;
      const w = size.w, h = size.h;
      if (cv.width !== w * dpr) { cv.width = w * dpr; cv.height = h * dpr; }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
      const t = (performance.now() - t0) / 1000, cx = w / 2, cy = h / 2, R = Math.min(w, h) * 0.38;
      const nodes = [{ x: cx, y: cy, name: "JARVIS" }, ...agents.map((n, i) => {
        const a = (i / agents.length) * Math.PI * 2 + t * 0.08;
        return { x: cx + Math.cos(a) * R * 1.25, y: cy + Math.sin(a) * R, name: n };
      })];
      // links
      for (let i = 1; i < nodes.length; i++) {
        ctx.strokeStyle = "rgba(103,232,249,.16)"; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(nodes[i].x, nodes[i].y); ctx.stroke();
        const j = i === nodes.length - 1 ? 1 : i + 1;
        ctx.strokeStyle = "rgba(103,232,249,.07)"; ctx.beginPath(); ctx.moveTo(nodes[i].x, nodes[i].y); ctx.lineTo(nodes[j].x, nodes[j].y); ctx.stroke();
      }
      // packets
      const rate = 0.04 + busyRef.current * 0.06;
      if (Math.random() < rate && nodes.length > 1) {
        const k = 1 + Math.floor(Math.random() * (nodes.length - 1));
        packets.push(Math.random() < 0.5 ? { a: 0, b: k, t: 0, v: 0.012 + Math.random() * 0.02 } : { a: k, b: 0, t: 0, v: 0.012 + Math.random() * 0.02 });
      }
      for (let i = packets.length - 1; i >= 0; i--) {
        const p = packets[i]; p.t += p.v; if (p.t >= 1) { packets.splice(i, 1); continue; }
        const A = nodes[p.a], B = nodes[p.b]; if (!A || !B) { packets.splice(i, 1); continue; }
        const x = A.x + (B.x - A.x) * p.t, y = A.y + (B.y - A.y) * p.t;
        const g = ctx.createRadialGradient(x, y, 0, x, y, 6); g.addColorStop(0, "rgba(207,250,254,1)"); g.addColorStop(1, "rgba(103,232,249,0)");
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.fill();
      }
      // nodes
      nodes.forEach((n, i) => {
        const pulse = 0.5 + 0.5 * Math.sin(t * 2.4 + i);
        const r = i === 0 ? 7 : 4;
        ctx.strokeStyle = `rgba(103,232,249,${0.25 + pulse * 0.35})`; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(n.x, n.y, r + 4 + pulse * 3, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = i === 0 ? "#cffafe" : "#67e8f9"; ctx.shadowColor = "#67e8f9"; ctx.shadowBlur = 10;
        ctx.beginPath(); ctx.arc(n.x, n.y, r, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
        ctx.fillStyle = "rgba(207,250,254,.7)"; ctx.font = "8px ui-monospace, monospace"; ctx.textAlign = "center";
        ctx.fillText(n.name, n.x, n.y + (i === 0 ? 20 : 15));
      });
    };
    draw(); return () => cancelAnimationFrame(raf);
  }, [agents]);
  return <canvas ref={ref} className={className} aria-hidden />;
}

/** A radar scope: sweeping beam, range rings, and blips that light up as the beam passes them. */
export function Radar({ blips, live, size = 92 }: { blips: number; live: boolean; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const st = useRef({ blips, live }); st.current = { blips, live };
  useEffect(() => {
    const cv = ref.current; if (!cv) return; const ctx = cv.getContext("2d"); if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2); cv.width = size * dpr; cv.height = size * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const pts = Array.from({ length: 12 }, () => ({ a: Math.random() * Math.PI * 2, r: 0.25 + Math.random() * 0.65 }));
    let raf = 0; const t0 = performance.now(); const c = size / 2, R = size / 2 - 3;
    const draw = () => {
      raf = requestAnimationFrame(draw); if (document.hidden || skipFrame(draw)) return;
      const t = (performance.now() - t0) / 1000, sweep = (t * (st.current.live ? 3.2 : 1.4)) % (Math.PI * 2);
      ctx.clearRect(0, 0, size, size);
      ctx.strokeStyle = "rgba(103,232,249,.25)"; ctx.lineWidth = 1;
      for (const k of [1, 0.66, 0.33]) { ctx.beginPath(); ctx.arc(c, c, R * k, 0, Math.PI * 2); ctx.stroke(); }
      ctx.beginPath(); ctx.moveTo(c - R, c); ctx.lineTo(c + R, c); ctx.moveTo(c, c - R); ctx.lineTo(c, c + R); ctx.strokeStyle = "rgba(103,232,249,.12)"; ctx.stroke();
      const g = ctx.createConicGradient(sweep - 0.9, c, c); g.addColorStop(0, "rgba(103,232,249,0)"); g.addColorStop(0.14, "rgba(103,232,249,.55)"); g.addColorStop(0.145, "rgba(103,232,249,0)");
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c, c, R, 0, Math.PI * 2); ctx.fill();
      const n = Math.min(pts.length, Math.max(st.current.live ? 3 : 0, st.current.blips));
      for (let i = 0; i < n; i++) {
        const p = pts[i]; let d = sweep - p.a; d = ((d % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
        const glow = Math.max(0, 1 - d / 2.2);
        ctx.fillStyle = `rgba(${st.current.live ? "251,191,36" : "207,250,254"},${(0.15 + glow * 0.85).toFixed(2)})`;
        ctx.beginPath(); ctx.arc(c + Math.cos(p.a) * p.r * R, c + Math.sin(p.a) * p.r * R, 2 + glow * 1.5, 0, Math.PI * 2); ctx.fill();
      }
    };
    draw(); return () => cancelAnimationFrame(raf);
  }, [size]);
  return <canvas ref={ref} style={{ width: size, height: size }} className="shrink-0 rounded-full" aria-hidden />;
}
