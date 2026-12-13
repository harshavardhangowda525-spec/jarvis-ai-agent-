"use client";

import { useEffect, useState } from "react";

/**
 * The orb's Spotify speaker: a hidden page the JARVIS helper keeps open on the laptop. It registers a Spotify
 * device called "JARVIS Orb" (Web Playback SDK, Premium), so "Jarvis, play Believer" plays even with the dashboard
 * closed. The laptop key comes in the URL hash (never sent to the server in the address) and is only used here.
 */
type Player = { connect: () => Promise<boolean>; addListener: (ev: string, cb: (x: Record<string, unknown>) => void) => void };
type Sdk = { Spotify?: { Player: new (o: { name: string; getOAuthToken: (cb: (t: string) => void) => void; volume?: number }) => Player }; onSpotifyWebPlaybackSDKReady?: () => void };

export default function Speaker() {
  const [state, setState] = useState("starting");
  useEffect(() => {
    const key = new URLSearchParams(location.hash.slice(1)).get("k");
    if (!key) { setState("no key"); return; }
    const token = async () => {
      const r = await fetch("/api/spotify/device-token", { cache: "no-store", headers: { Authorization: `Bearer ${key}` } }).catch(() => null);
      const j = r?.ok ? await r.json().catch(() => null) : null;
      return (j?.data?.token as string | undefined) ?? null;
    };
    const w = window as unknown as Sdk;
    const boot = () => {
      if (!w.Spotify) return;
      const p = new w.Spotify.Player({ name: "JARVIS Orb", volume: 0.8, getOAuthToken: (cb) => { void token().then((t) => t && cb(t)); } });
      p.addListener("ready", () => { setState("ready"); document.title = "JARVIS speaker · ready"; });
      p.addListener("not_ready", () => setState("offline"));
      for (const ev of ["initialization_error", "authentication_error", "account_error", "playback_error"]) p.addListener(ev, (x) => { setState(`${ev}: ${String(x.message ?? "")}`); document.title = `JARVIS speaker · ${ev}`; });
      void p.connect();
    };
    w.onSpotifyWebPlaybackSDKReady = boot;
    const s = document.createElement("script");
    s.src = "https://sdk.scdn.co/spotify-player.js"; s.async = true;
    document.body.appendChild(s);
  }, []);
  return <main style={{ font: "14px system-ui", padding: 16, background: "#05070d", color: "#7dd3fc", minHeight: "100vh" }}>JARVIS speaker — {state}</main>;
}
