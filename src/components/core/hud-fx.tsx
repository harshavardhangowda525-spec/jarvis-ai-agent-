"use client";

import { useEffect, useMemo, useRef } from "react";

/** Living background: a hexagon lattice with energy pulses running through it, drifting dust and a radar sweep. */
export function HexField() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current; if (!cv) return;
    const ctx = cv.getContext("2d"); if (!ctx) return;
    let w = 0, h = 0, raf = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const R = 26;
    let cells: { x: number; y: number; d: number }[] = [];
    const dust = Array.from({ length: 90 }, () => ({ x: Math.random(), y: Math.random(), v: 0.00008 + Math.random() * 0.00025, r: Math.random() * 1.4 + 0.3 }));
    const pulses: { t0: number; x: number; y: number }[] = [];
    const fit = () => {
      w = cv.clientWidth; h = cv.clientHeight; cv.width = w * dpr; cv.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cells = [];
      const dx = R * Math.sqrt(3), dy = R * 1.5;
      for (let row = -1; row * dy < h + R; row++) for (let col = -1; col * dx < w + R; col++) {
        const x = col * dx + (row % 2 ? dx / 2 : 0), y = row * dy;
        cells.push({ x, y, d: Math.hypot(x - w / 2, y - h * 0.44) });
      }
    };
    fit(); window.addEventListener("resize", fit);
    const hex = (x: number, y: number, r: number) => {
      ctx.beginPath();
      for (let i = 0; i < 6; i++) { const a = Math.PI / 3 * i + Math.PI / 6; ctx[i ? "lineTo" : "moveTo"](x + r * Math.cos(a), y + r * Math.sin(a)); }
      ctx.closePath();
    };
    const t0 = performance.now();
    const draw = () => {
      raf = requestAnimationFrame(draw);
      if (document.hidden) return;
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
        hex(c.x, c.y, R - 2);
        ctx.strokeStyle = `rgba(103,232,249,${a.toFixed(3)})`; ctx.lineWidth = 1; ctx.stroke();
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
    let raf = 0; const vals = new Array(bars).fill(0);
    const draw = () => {
      raf = requestAnimationFrame(draw); if (document.hidden) return;
      const w = cv.width = cv.clientWidth, h = cv.height = cv.clientHeight, t = performance.now() / 1000;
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
    draw(); return () => cancelAnimationFrame(raf);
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
    }, 420);
    return () => clearInterval(t);
  }, [lines]);
  return <div ref={ref} className="font-mono text-[9.5px] leading-[15px] text-cyan-200/45" aria-hidden />;
}

/** A sparkline that keeps drawing itself (system load style). */
export function Spark({ className }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current; if (!cv) return; const ctx = cv.getContext("2d"); if (!ctx) return;
    const pts: number[] = Array.from({ length: 60 }, () => 0.5); let raf = 0, last = 0, v = 0.5;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw); if (document.hidden) return;
      if (now - last > 90) { last = now; v = Math.min(0.95, Math.max(0.08, v + (Math.random() - 0.5) * 0.18)); pts.push(v); pts.shift(); }
      const w = cv.width = cv.clientWidth, h = cv.height = cv.clientHeight; ctx.clearRect(0, 0, w, h);
      const grad = ctx.createLinearGradient(0, 0, 0, h); grad.addColorStop(0, "rgba(103,232,249,.35)"); grad.addColorStop(1, "rgba(103,232,249,0)");
      ctx.beginPath(); pts.forEach((p, i) => { const x = (i / (pts.length - 1)) * w, y = h - p * h; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
      ctx.strokeStyle = "rgba(165,243,252,.85)"; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath(); ctx.fillStyle = grad; ctx.fill();
    };
    raf = requestAnimationFrame(draw); return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} className={className} aria-hidden />;
}
