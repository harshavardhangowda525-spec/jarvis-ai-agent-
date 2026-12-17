"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Small motion kit for the Instagram view. Only transform / opacity; everything respects reduced motion and
 * stops while the tab is hidden or the element is off screen. Motion explains a change, never decorates.
 */
export function useReducedMotion() {
  const [r, setR] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(prefers-reduced-motion: reduce)");
    const f = () => setR(m.matches); f();
    m.addEventListener("change", f); return () => m.removeEventListener("change", f);
  }, []);
  return r;
}
export function useVisible<T extends Element>(): [React.RefObject<T>, boolean] {
  const ref = useRef<T>(null);
  const [v, setV] = useState(false);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const io = new IntersectionObserver(([e]) => setV(e.isIntersecting), { threshold: 0.15 });
    io.observe(el); return () => io.disconnect();
  }, []);
  return [ref, v];
}
/** A number that counts up to its real value once (when first seen). null stays "—". */
export function CountUp({ value, format = (n) => Math.round(n).toLocaleString("en-IN") }: { value: number | null; format?: (n: number) => string }) {
  const reduced = useReducedMotion();
  const [ref, visible] = useVisible<HTMLSpanElement>();
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    if (value == null || !visible) return;
    if (reduced) { setShown(value); from.current = value; return; }
    const start = performance.now(), a = from.current, dur = 900;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / dur), e = 1 - Math.pow(1 - k, 3);
      setShown(a + (value - a) * e);
      if (k < 1) raf = requestAnimationFrame(step); else from.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, visible, reduced]);
  return <span ref={ref} title={value == null ? "not available" : String(value)}>{value == null ? "—" : format(shown)}</span>;
}
/** A line that draws itself (stroke-dashoffset) the first time it scrolls into view. */
export function DrawPath({ d, stroke, width = 2 }: { d: string; stroke: string; width?: number }) {
  const ref = useRef<SVGPathElement>(null);
  const reduced = useReducedMotion();
  useEffect(() => {
    const p = ref.current; if (!p || reduced) return;
    const len = p.getTotalLength();
    p.style.strokeDasharray = `${len}`; p.style.strokeDashoffset = `${len}`;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { p.style.transition = "stroke-dashoffset 1.1s cubic-bezier(.2,.7,.2,1)"; p.style.strokeDashoffset = "0"; io.disconnect(); } });
    io.observe(p); return () => io.disconnect();
  }, [d, reduced]);
  return <path ref={ref} d={d} fill="none" stroke={stroke} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" />;
}
/** Smooth shared-element change (View Transitions API where the browser has it). */
export function transition(update: () => void) {
  const d = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  if (d.startViewTransition && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) d.startViewTransition(update); else update();
}

/**
 * Particles flowing through the funnel: each stage gets particles in proportion to its REAL count, so the
 * stream visibly thins where people drop off. Canvas, paused when hidden / off screen / reduced motion.
 */
export function FunnelFlow({ values, drop }: { values: (number | null)[]; drop: number | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion();
  useEffect(() => {
    const c = ref.current; if (!c) return;
    const ctx = c.getContext("2d"); if (!ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const size = () => { c.width = c.clientWidth * dpr; c.height = c.clientHeight * dpr; };
    size();
    const max = Math.max(1, ...values.map((v) => v ?? 0));
    const n = values.length;
    // stage i keeps a share of the particles proportional to its value (log scale so small stages still show)
    const share = values.map((v) => (v == null || v <= 0 ? 0 : Math.max(0.04, Math.log10(1 + v) / Math.log10(1 + max))));
    type P = { x: number; y: number; v: number; alive: boolean };
    const ps: P[] = Array.from({ length: 140 }, () => ({ x: Math.random(), y: Math.random(), v: 0.0015 + Math.random() * 0.002, alive: true }));
    let raf = 0, visible = true;
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) loop(); });
    io.observe(c);
    const draw = () => {
      ctx.clearRect(0, 0, c.width, c.height);
      const w = c.width, h = c.height;
      for (const p of ps) {
        const stage = Math.min(n - 1, Math.floor(p.x * n));
        // a particle "survives" into a stage with the probability of that stage's share vs the first
        const keep = share[0] ? share[stage] / share[0] : 0;
        const band = h * (0.15 + 0.7 * keep);
        const y = h / 2 + (p.y - 0.5) * band;
        ctx.globalAlpha = p.alive ? 0.85 : 0;
        ctx.fillStyle = drop === stage ? "#f4c35a" : "#7fd6ff";
        ctx.beginPath(); ctx.arc(p.x * w, y, 1.6 * dpr, 0, Math.PI * 2); ctx.fill();
        if (!reduced) {
          p.x += p.v;
          if (p.x >= 1) { p.x = 0; p.y = Math.random(); p.alive = true; }
          const nextStage = Math.min(n - 1, Math.floor(p.x * n));
          if (nextStage !== stage && share[stage] > 0 && Math.random() > share[nextStage] / share[stage]) p.alive = false;
        }
      }
    };
    const loop = () => { cancelAnimationFrame(raf); if (!visible || document.hidden) return; draw(); if (!reduced) raf = requestAnimationFrame(loop); };
    const onVis = () => loop();
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("resize", size);
    loop();
    return () => { cancelAnimationFrame(raf); io.disconnect(); document.removeEventListener("visibilitychange", onVis); window.removeEventListener("resize", size); };
  }, [values, drop, reduced]);
  return <canvas ref={ref} className="ig-flow" aria-hidden />;
}

/** The voice orb: its size follows the REAL loudness of JARVIS's voice (Web Audio analyser), still otherwise. */
export function VoiceOrb({ audio }: { audio: HTMLAudioElement | null }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!audio || !ref.current) return;
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ac = new AC();
    const src = ac.createMediaElementSource(audio);
    const an = ac.createAnalyser(); an.fftSize = 256;
    src.connect(an); an.connect(ac.destination);
    const buf = new Uint8Array(an.frequencyBinCount);
    let raf = 0;
    const tick = () => {
      an.getByteTimeDomainData(buf);
      let sum = 0; for (const b of buf) sum += ((b - 128) / 128) ** 2;
      const rms = Math.sqrt(sum / buf.length);
      if (ref.current) ref.current.style.transform = `scale(${1 + Math.min(0.45, rms * 3)})`;
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => { cancelAnimationFrame(raf); void ac.close(); if (ref.current) ref.current.style.transform = "scale(1)"; };
  }, [audio]);
  return <div className="ig-orb" ref={ref} aria-hidden><i /></div>;
}
