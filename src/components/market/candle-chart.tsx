"use client";

import { useEffect, useRef, useState } from "react";

/**
 * A real candlestick chart (trading-terminal style): OHLC candles, volume, VWAP (intraday), JARVIS's levels,
 * the live price line, a crosshair with the candle's numbers, wheel / pinch zoom and drag to pan.
 * Canvas, redrawn only when something changes — no animation loop, so it costs nothing while idle.
 */
export interface Bar { t: number; o: number; h: number; l: number; c: number; v: number }
export interface Level { price: number; label: string; color: string }

const UP = "#26a69a", DOWN = "#ef5350", GRID = "rgba(255,255,255,0.06)", TEXT = "#8ea6bd", AXIS_W = 64, TIME_H = 22;
const fmt = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const vol = (n: number) => (n >= 1e7 ? `${(n / 1e7).toFixed(2)} Cr` : n >= 1e5 ? `${(n / 1e5).toFixed(2)} L` : n >= 1e3 ? `${(n / 1e3).toFixed(1)} K` : String(Math.round(n)));
const ist = (t: number, daily: boolean) => new Date(t).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", ...(daily ? { day: "numeric", month: "short" } : { hour: "2-digit", minute: "2-digit", hour12: false }) });
const dayOf = (t: number) => new Date(t + 5.5 * 3600_000).toISOString().slice(0, 10);

/** Session VWAP per candle (resets each IST day). Pure. */
export function vwapSeries(bars: Bar[]): (number | null)[] {
  let day = "", pv = 0, vv = 0;
  return bars.map((b) => {
    const d = dayOf(b.t);
    if (d !== day) { day = d; pv = 0; vv = 0; }
    pv += ((b.h + b.l + b.c) / 3) * (b.v || 0); vv += b.v || 0;
    return vv > 0 ? pv / vv : null;
  });
}

export function CandleChart({ bars, levels, ltp, daily, live }: { bars: Bar[]; levels: Level[]; ltp: number | null; daily: boolean; live: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const cvs = useRef<HTMLCanvasElement>(null);
  const view = useRef({ count: daily ? 120 : 90, end: 0, hover: -1, hy: -1, drag: null as null | { x: number; end: number } });
  const [tick, setTick] = useState(0);
  const redraw = () => setTick((t) => t + 1);
  const [size, setSize] = useState({ w: 0, h: 0 });

  // new data keeps you pinned to the newest candle unless you've scrolled back
  const prevLen = useRef(0);
  useEffect(() => {
    const v = view.current;
    if (v.end === 0 || v.end >= prevLen.current - 1) v.end = bars.length;
    prevLen.current = bars.length;
    redraw();
  }, [bars]);
  useEffect(() => { view.current.count = daily ? 120 : 90; view.current.end = bars.length; redraw(); }, [daily]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = box.current; if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.floor(e.contentRect.width), h: Math.floor(e.contentRect.height) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const c = cvs.current; if (!c || !size.w || !size.h || !bars.length) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = size.w * dpr; c.height = size.h * dpr; c.style.width = `${size.w}px`; c.style.height = `${size.h}px`;
    const g = c.getContext("2d")!; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, size.w, size.h);
    const v = view.current;
    const end = Math.max(1, Math.min(bars.length, v.end || bars.length));
    const count = Math.max(15, Math.min(600, v.count));
    const start = Math.max(0, end - count);
    const vis = bars.slice(start, end);
    const vw = daily ? [] : vwapSeries(bars).slice(start, end);
    const plotW = size.w - AXIS_W, plotH = size.h - TIME_H, volH = plotH * 0.18;
    const priceH = plotH - volH - 6;
    let lo = Math.min(...vis.map((b) => b.l)), hi = Math.max(...vis.map((b) => b.h));
    for (const L of levels) if (L.price > lo - (hi - lo) * 0.25 && L.price < hi + (hi - lo) * 0.25) { lo = Math.min(lo, L.price); hi = Math.max(hi, L.price); }
    const pad = (hi - lo) * 0.06 || hi * 0.002; lo -= pad; hi += pad;
    const Y = (p: number) => 8 + ((hi - p) / (hi - lo)) * (priceH - 8);
    const slot = plotW / count, bw = Math.max(1, Math.min(14, slot * 0.7));
    const X = (i: number) => plotW - (vis.length - i - 0.5) * slot;
    // grid + price axis
    g.font = "11px 'Space Grotesk', system-ui, sans-serif"; g.textBaseline = "middle";
    const stepRaw = (hi - lo) / 6, mag = 10 ** Math.floor(Math.log10(stepRaw)), step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= stepRaw) ?? stepRaw;
    for (let p = Math.ceil(lo / step) * step; p <= hi; p += step) {
      const y = Y(p); g.strokeStyle = GRID; g.beginPath(); g.moveTo(0, y); g.lineTo(plotW, y); g.stroke();
      g.fillStyle = TEXT; g.fillText(fmt(p), plotW + 6, y);
    }
    // time axis: a label at each new day (intraday) / month (daily)
    g.textBaseline = "top";
    let lastLbl = "", lastX = -999;
    vis.forEach((b, i) => {
      const lbl = daily ? new Date(b.t).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", month: "short", year: "2-digit" }) : dayOf(b.t);
      if (lbl !== lastLbl && X(i) - lastX > 70) {
        const x = X(i); g.strokeStyle = GRID; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, plotH); g.stroke();
        g.fillStyle = TEXT; g.fillText(daily ? lbl : new Date(b.t).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" }), x + 3, plotH + 5);
        lastLbl = lbl; lastX = x;
      }
    });
    // volume
    const vmax = Math.max(1, ...vis.map((b) => b.v || 0));
    vis.forEach((b, i) => { const h = ((b.v || 0) / vmax) * volH; g.fillStyle = b.c >= b.o ? "rgba(38,166,154,0.35)" : "rgba(239,83,80,0.35)"; g.fillRect(X(i) - bw / 2, plotH - h, bw, h); });
    // levels
    g.setLineDash([5, 5]); g.textBaseline = "middle";
    for (const L of levels) {
      if (L.price < lo || L.price > hi) continue;
      const y = Y(L.price); g.strokeStyle = L.color; g.globalAlpha = 0.8; g.beginPath(); g.moveTo(0, y); g.lineTo(plotW, y); g.stroke(); g.globalAlpha = 1;
      g.fillStyle = L.color; g.fillText(`${L.label} ${fmt(L.price)}`, 6, y - 8);
    }
    g.setLineDash([]);
    // VWAP
    if (vw.some((x) => x != null)) {
      g.strokeStyle = "#ffb020"; g.lineWidth = 1.4; g.beginPath(); let on = false, day = "";
      vis.forEach((b, i) => { const p = vw[i]; const d = dayOf(b.t); if (p == null || d !== day) { on = false; day = d; } if (p == null) return; const x = X(i), y = Y(p); if (on) g.lineTo(x, y); else { g.moveTo(x, y); on = true; } });
      g.stroke(); g.lineWidth = 1;
    }
    // candles
    vis.forEach((b, i) => {
      const x = X(i), up = b.c >= b.o, col = up ? UP : DOWN;
      g.strokeStyle = col; g.beginPath(); g.moveTo(Math.round(x) + 0.5, Y(b.h)); g.lineTo(Math.round(x) + 0.5, Y(b.l)); g.stroke();
      const y1 = Y(Math.max(b.o, b.c)), y2 = Y(Math.min(b.o, b.c));
      g.fillStyle = col; g.fillRect(Math.round(x - bw / 2), y1, Math.max(1, Math.round(bw)), Math.max(1, y2 - y1));
    });
    // live price line + tag
    const last = ltp ?? vis[vis.length - 1].c;
    if (last >= lo && last <= hi) {
      const y = Y(last), up = last >= (vis[vis.length - 2]?.c ?? last);
      g.strokeStyle = up ? UP : DOWN; g.setLineDash([2, 3]); g.beginPath(); g.moveTo(0, y); g.lineTo(plotW, y); g.stroke(); g.setLineDash([]);
      g.fillStyle = up ? UP : DOWN; g.fillRect(plotW, y - 9, AXIS_W, 18); g.fillStyle = "#fff"; g.fillText(fmt(last), plotW + 6, y);
      if (live) { g.beginPath(); g.arc(X(vis.length - 1), y, 3, 0, Math.PI * 2); g.fill(); }
    }
    // crosshair
    if (v.hover >= 0 && v.hover < vis.length) {
      const x = X(v.hover);
      g.strokeStyle = "rgba(255,255,255,0.35)"; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(x, 0); g.lineTo(x, plotH); g.stroke();
      if (v.hy > 0 && v.hy < priceH) { g.beginPath(); g.moveTo(0, v.hy); g.lineTo(plotW, v.hy); g.stroke(); const p = hi - ((v.hy - 8) / (priceH - 8)) * (hi - lo); g.setLineDash([]); g.fillStyle = "#334155"; g.fillRect(plotW, v.hy - 9, AXIS_W, 18); g.fillStyle = "#fff"; g.fillText(fmt(p), plotW + 6, v.hy); }
      g.setLineDash([]);
      const b = vis[v.hover]; const tl = ist(b.t, daily); g.fillStyle = "#334155"; const tw = g.measureText(tl).width + 10; g.fillRect(x - tw / 2, plotH + 2, tw, 18); g.fillStyle = "#fff"; g.textBaseline = "top"; g.fillText(tl, x - tw / 2 + 5, plotH + 5);
    }
  }, [tick, size, bars, levels, ltp, daily, live]);

  const idxAt = (clientX: number) => {
    const el = box.current; if (!el) return -1;
    const r = el.getBoundingClientRect(), v = view.current, count = Math.max(15, Math.min(600, v.count));
    const end = Math.max(1, Math.min(bars.length, v.end || bars.length)), n = Math.min(count, end);
    const slot = (r.width - AXIS_W) / count;
    const i = n - 1 - Math.floor((r.width - AXIS_W - (clientX - r.left)) / slot);
    return i >= 0 && i < n ? i : -1;
  };
  const v = view.current;
  const end = Math.max(1, Math.min(bars.length, v.end || bars.length));
  const start = Math.max(0, end - Math.max(15, Math.min(600, v.count)));
  const hb = v.hover >= 0 ? bars[start + v.hover] : bars[bars.length - 1];
  const chg = hb ? hb.c - hb.o : 0;

  return (
    <div ref={box} className="cc" style={{ position: "relative", width: "100%", height: "100%", cursor: v.drag ? "grabbing" : "crosshair", touchAction: "none" }}
      onMouseMove={(e) => {
        const r = box.current!.getBoundingClientRect();
        if (v.drag) { const slot = (r.width - AXIS_W) / v.count; v.end = Math.max(15, Math.min(bars.length, Math.round(v.drag.end - (e.clientX - v.drag.x) / slot))); }
        v.hover = idxAt(e.clientX); v.hy = e.clientY - r.top; redraw();
      }}
      onMouseLeave={() => { v.hover = -1; v.drag = null; redraw(); }}
      onMouseDown={(e) => { v.drag = { x: e.clientX, end: v.end || bars.length }; }}
      onMouseUp={() => { v.drag = null; redraw(); }}
      onDoubleClick={() => { v.count = daily ? 120 : 90; v.end = bars.length; redraw(); }}
      onWheel={(e) => { v.count = Math.max(15, Math.min(600, Math.round(v.count * (e.deltaY > 0 ? 1.12 : 0.89)))); redraw(); }}>
      <canvas ref={cvs} style={{ position: "absolute", inset: 0 }} />
      {hb && (
        <div style={{ position: "absolute", left: 8, top: 6, font: "12px 'Space Grotesk',system-ui,sans-serif", color: "#cbd5e1", pointerEvents: "none", display: "flex", gap: 10, flexWrap: "wrap", background: "rgba(4,6,13,0.6)", padding: "2px 6px", borderRadius: 6 }}>
          <span style={{ color: "#94a3b8" }}>{ist(hb.t, daily)}</span>
          <span>O <b>{fmt(hb.o)}</b></span><span>H <b>{fmt(hb.h)}</b></span><span>L <b>{fmt(hb.l)}</b></span>
          <span>C <b style={{ color: chg >= 0 ? UP : DOWN }}>{fmt(hb.c)}</b></span><span>Vol <b>{vol(hb.v || 0)}</b></span>
          {!daily && <span style={{ color: "#ffb020" }}>— VWAP</span>}
        </div>
      )}
    </div>
  );
}
