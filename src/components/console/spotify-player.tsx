"use client";

import { useEffect, useRef } from "react";

/**
 * The dashboard as a Spotify speaker (Spotify's Web Playback SDK, Premium): it registers a device
 * called "JARVIS", so "Jarvis, play Believer" plays right here — no Spotify app needed. JARVIS's
 * spotify tool picks this device when nothing else is playing. Needs one click on the page first
 * (browsers only allow sound after you've interacted), which starting the voice already is.
 */
type SpotifyPlayerApi = {
  connect: () => Promise<boolean>; disconnect: () => void; activateElement?: () => Promise<void>;
  addListener: (ev: string, cb: (x: { device_id?: string; message?: string } & Record<string, unknown>) => void) => void;
};
declare global {
  interface Window { Spotify?: { Player: new (o: { name: string; getOAuthToken: (cb: (t: string) => void) => void; volume?: number }) => SpotifyPlayerApi }; onSpotifyWebPlaybackSDKReady?: () => void; __jvSpotify?: SpotifyPlayerApi }
}

async function token(): Promise<string | null> {
  const r = await fetch("/api/spotify/token", { cache: "no-store" }).catch(() => null);
  if (!r?.ok) return null;
  const j = await r.json().catch(() => null);
  return j?.data?.token ?? null;
}

export function SpotifyPlayer({ armed }: { armed: boolean }) {
  const started = useRef(false);
  useEffect(() => {
    if (!armed || started.current) return;
    started.current = true;
    let dead = false;
    void (async () => {
      if (!(await token())) return; // Spotify not connected: nothing to do
      const boot = () => {
        if (dead || !window.Spotify || window.__jvSpotify) return;
        const p = new window.Spotify.Player({ name: "JARVIS", volume: 0.8, getOAuthToken: (cb) => { void token().then((t) => t && cb(t)); } });
        // music playing here → JARVIS only takes "Jarvis, …" (so song lyrics don't become commands)
        p.addListener("player_state_changed", (st) => { (window as unknown as { __jvMusic?: boolean }).__jvMusic = !!st && !(st as unknown as { paused?: boolean }).paused; });
        p.addListener("ready", ({ device_id }) => console.info(`[spotify] the dashboard is a Spotify speaker now ("JARVIS" ${device_id?.slice(0, 6)}…)`));
        for (const ev of ["initialization_error", "authentication_error", "account_error"]) p.addListener(ev, ({ message }) => console.warn(`[spotify] ${ev}: ${message} — reconnect Spotify in Settings → Integrations (Premium needed)`));
        window.__jvSpotify = p;
        void p.activateElement?.().catch(() => {});
        void p.connect();
      };
      if (window.Spotify) boot();
      else {
        window.onSpotifyWebPlaybackSDKReady = boot;
        if (!document.getElementById("spotify-sdk")) {
          const s = document.createElement("script");
          s.id = "spotify-sdk"; s.src = "https://sdk.scdn.co/spotify-player.js"; s.async = true;
          document.body.appendChild(s);
        }
      }
    })();
    return () => { dead = true; };
  }, [armed]);
  return null;
}
