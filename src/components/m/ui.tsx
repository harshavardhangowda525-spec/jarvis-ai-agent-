"use client";

import type { CSSProperties, ReactNode } from "react";

/** The liquid, rainbow orb — JARVIS's face in the phone app. `level` (0–1) swells it with the voice. */
export function Orb({ size, mood = "idle", level = 0, style }: { size: number; mood?: "idle" | "listen" | "think" | "speak"; level?: number; style?: CSSProperties }) {
  const cls = mood === "speak" ? "fast" : mood === "think" ? "think" : mood === "listen" ? "listen" : "";
  return (
    <div className={`m-orb ${cls}`} style={{ width: size, height: size, ...style }} aria-hidden="true">
      <span className="ring" />
      <span className="blob" style={{ transform: `scale(${1 + Math.min(level, 1) * 0.18})` }} />
    </div>
  );
}

const paths: Record<string, ReactNode> = {
  back: <path d="M15 5l-7 7 7 7" />,
  chat: <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />,
  mic: <><path d="M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3z" /><path d="M19 11a7 7 0 0 1-14 0M12 18v3" /></>,
  micOff: <><path d="M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3z" /><path d="M19 11a7 7 0 0 1-14 0M12 18v3M4 4l16 16" /></>,
  laptop: <><rect x="4" y="5" width="16" height="11" rx="1.5" /><path d="M2 19h20" /></>,
  cloud: <path d="M7 18a4 4 0 0 1-.6-8A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9z" />,
  send: <path d="M12 19V5M6 11l6-6 6 6" />,
  end: <path d="M3 14c5-5 13-5 18 0l-2.5 2.5-3-1.5v-2.5a10 10 0 0 0-5 0V15l-3 1.5z" />,
  monitor: <><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></>,
  check: <path d="M5 12l5 5 9-10" />,
  external: <><path d="M14 4h6v6M20 4l-9 9" /><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
};

export function Icon({ name, size = 22, stroke = "currentColor", width = 1.9 }: { name: keyof typeof paths | string; size?: number; stroke?: string; width?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round">
      {paths[name]}
    </svg>
  );
}

export function Pill({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return <span className="m-pill m-glass" style={{ boxShadow: "none", ...style }}>{children}</span>;
}
