"use client";

import { useEffect, useId, useState, type CSSProperties, type ReactNode } from "react";
import "./biz.css";

/** Shared pieces of the Business / Conversations / Payments screens. */

export const inr = (n: number | null | undefined, compact = false) => {
  if (n == null || !Number.isFinite(n)) return "—";
  if (compact && Math.abs(n) >= 100_000) return `₹${(n / 100_000).toFixed(n >= 1_000_000 ? 1 : 2).replace(/\.0+$/, "")}L`;
  if (compact && Math.abs(n) >= 1000) return `₹${(n / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  return `₹${Math.round(n).toLocaleString("en-IN")}`;
};
export const ago = (d: string | number | Date) => {
  const s = Math.max(0, (Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86_400)}d ago`;
};
export const clock = (d: string | number | Date) => new Date(d).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

export function useReducedMotion() {
  const [r, setR] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(prefers-reduced-motion: reduce)");
    setR(m.matches);
    const on = () => setR(m.matches);
    m.addEventListener?.("change", on);
    return () => m.removeEventListener?.("change", on);
  }, []);
  return r;
}

export async function api<T>(url: string, init?: RequestInit): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const r = await fetch(url, { cache: "no-store", ...init, headers: { ...(init?.body ? { "Content-Type": "application/json" } : {}), ...(init?.headers ?? {}) } });
    const j = await r.json().catch(() => null);
    if (j?.ok) return { ok: true, data: j.data as T };
    return { ok: false, error: j?.error ?? `Request failed (${r.status})` };
  } catch { return { ok: false, error: "JARVIS isn't reachable." }; }
}

/** The page backdrop: drifting light, a moving grid floor, film grain and scanlines. */
export function Backdrop({ tint = ["#0369a1", "#4338ca", "#0e7490"], children }: { tint?: [string, string, string] | string[]; children: ReactNode }) {
  return (
    <div className="bx-os">
      <div className="bx-blob" aria-hidden style={{ width: 620, height: 620, left: -180, top: -120, background: tint[0], opacity: .35, animation: "bx-drift1 22s ease-in-out infinite" }} />
      <div className="bx-blob" aria-hidden style={{ width: 560, height: 560, right: -160, top: 180, background: tint[1], opacity: .28, animation: "bx-drift2 26s ease-in-out infinite" }} />
      <div className="bx-blob" aria-hidden style={{ width: 480, height: 480, left: "40%", bottom: -260, background: tint[2], opacity: .3, animation: "bx-drift1 30s ease-in-out infinite reverse" }} />
      <div className="bx-floor" aria-hidden />
      {children}
      <div className="bx-scan" aria-hidden /><div className="bx-noise" aria-hidden />
    </div>
  );
}

export function Holo({ children, gold, delay = 0, style, className = "", pad = true }: { children: ReactNode; gold?: boolean; delay?: number; style?: CSSProperties; className?: string; pad?: boolean }) {
  return (
    <section className={`bx-holo ${gold ? "gold" : ""} ${className}`} style={{ animationDelay: `${delay}s`, ...style }}>
      <div className="bx-in" style={pad ? undefined : { padding: 0 }}>{children}</div>
    </section>
  );
}

export function Chip({ kind = "", children, dot }: { kind?: "" | "ok" | "wait" | "ai" | "vi" | "bad"; children: ReactNode; dot?: "g" | "a" | "c" }) {
  return <span className={`bx-chip ${kind}`}>{dot && <span className={`bx-dot ${dot}`} style={{ width: 6, height: 6 }} />}{children}</span>;
}

export function Wave({ n = 8, h = 16 }: { n?: number; h?: number }) {
  return <span className="bx-wave" aria-hidden style={{ height: h }}>{Array.from({ length: n }, (_, i) => <i key={i} style={{ height: h, background: i % 2 ? "#67e5fd" : "#a5b4fc", animationDuration: `${0.5 + (i % 6) * 0.1}s`, animationDelay: `${i * 0.05}s` }} />)}</span>;
}

/** Area sparkline that draws itself, with a dot travelling along it. */
export function Spark({ values, color = "#67e5fd", w = 110, h = 40, smooth = false, dot = true }: { values: number[]; color?: string; w?: number; h?: number; smooth?: boolean; dot?: boolean }) {
  const id = useId().replace(/:/g, "");
  const reduced = useReducedMotion();
  if (values.length < 2) return null;
  const mx = Math.max(...values), mn = Math.min(...values);
  const P = values.map((v, i) => [(i * w) / (values.length - 1), h - 4 - ((v - mn) / (mx - mn || 1)) * (h - 8)] as const);
  let d = `M${P[0][0].toFixed(1)} ${P[0][1].toFixed(1)}`;
  for (let i = 1; i < P.length; i++) {
    if (smooth) { const mxp = (P[i - 1][0] + P[i][0]) / 2; d += ` C ${mxp.toFixed(1)} ${P[i - 1][1].toFixed(1)}, ${mxp.toFixed(1)} ${P[i][1].toFixed(1)}, ${P[i][0].toFixed(1)} ${P[i][1].toFixed(1)}`; }
    else d += ` L${P[i][0].toFixed(1)} ${P[i][1].toFixed(1)}`;
  }
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden style={{ overflow: "visible", display: "block", maxWidth: "100%" }} preserveAspectRatio="none">
      <defs><linearGradient id={`g${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={color} stopOpacity=".45" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient></defs>
      <path d={`${d} L${w} ${h} L0 ${h} Z`} fill={`url(#g${id})`} style={{ animation: "bx-fade 1.2s ease both" }} />
      <path d={d} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={1600} style={{ animation: "bx-draw 2s ease-out both", filter: `drop-shadow(0 0 4px ${color})` }} />
      {dot && !reduced && <circle r={3.5} fill="#fff" style={{ filter: `drop-shadow(0 0 6px ${color})` }}><animateMotion dur="4s" repeatCount="indefinite" path={d} /></circle>}
    </svg>
  );
}

/** Radial gauge that fills in. */
export function Ring({ pct, color, size = 64, stroke = 6, label }: { pct: number; color: string; size?: number; stroke?: number; label?: ReactNode }) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, p = Math.max(0, Math.min(100, pct));
  return (
    <span style={{ position: "relative", width: size, height: size, display: "inline-block", flex: "none" }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,.08)" strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${(c * p) / 100} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} style={{ filter: `drop-shadow(0 0 6px ${color})`, transition: "stroke-dasharray 1.4s cubic-bezier(.2,.8,.2,1)" }} />
      </svg>
      {label != null && <span style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>{label}</span>}
    </span>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="bx-empty">
      <span style={{ fontWeight: 600, color: "#eaf6ff" }}>{title}</span>
      {children && <span className="bx-dim" style={{ fontSize: 13 }}>{children}</span>}
      {action}
    </div>
  );
}

export function Skeleton({ h = 18, w = "100%" }: { h?: number; w?: number | string }) {
  return <span aria-hidden style={{ display: "block", height: h, width: w, borderRadius: 8, background: "linear-gradient(90deg,rgba(255,255,255,.04),rgba(103,229,253,.1),rgba(255,255,255,.04))", backgroundSize: "200% 100%", animation: "bx-shimmer 1.6s linear infinite" }} />;
}

export function Toast({ msg, bad, onDone }: { msg: string | null; bad?: boolean; onDone: () => void }) {
  useEffect(() => { if (!msg) return; const t = setTimeout(onDone, 5000); return () => clearTimeout(t); }, [msg, onDone]);
  if (!msg) return null;
  return <div role="status" className={`bx-toast ${bad ? "bad" : ""}`}>{msg}</div>;
}

const GRADS = ["linear-gradient(135deg,#fb923c,#e11d48)", "linear-gradient(135deg,#67e5fd,#3b82f6)", "linear-gradient(135deg,#86efac,#14b8a6)", "linear-gradient(135deg,#a5b4fc,#7c3aed)", "linear-gradient(135deg,#fcd34d,#f97316)"];
export const gradFor = (s: string) => GRADS[[...s].reduce((a, ch) => a + ch.charCodeAt(0), 0) % GRADS.length];
export const initial = (s: string) => (s.replace(/^[@\s"']+/, "")[0] ?? "?").toUpperCase();
