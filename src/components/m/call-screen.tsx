"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAgent } from "@/hooks/useAgent";
import { useVoice, type SpeechStream } from "@/hooks/useVoice";
import { Icon, Orb } from "./ui";
import { getRunOn, rememberCloudTask } from "./store";
import { isWakeCommand, wakeLaptop } from "@/lib/wake/client";

const BARS = 13;

/**
 * Browser call with JARVIS: no phone number, no carrier — your phone's mic and
 * speaker talk to JARVIS over the internet. It hears you (Sarvam / ElevenLabs /
 * Groq), thinks, and answers in its own voice; anything it does on a computer
 * shows up as a strip you can tap to watch.
 */
export function CallScreen() {
  const router = useRouter();
  const [phase, setPhase] = useState<"ready" | "connecting" | "live" | "failed">("ready");
  const [seconds, setSeconds] = useState(0);
  const speech = useRef<SpeechStream | null>(null);
  const sendRef = useRef<(t: string) => void>(() => {});
  const lastAsk = useRef("");
  const voice = useVoice({ onTranscript: (t) => sendRef.current(t), autoListen: true, voiceProfile: "jarvis" });
  const voiceRef = useRef(voice); voiceRef.current = voice;
  const agent = useAgent({
    onTextDelta: (d) => { const v = voiceRef.current; if (v.muted) return; if (!speech.current) speech.current = v.speakStream(); speech.current.push(d); },
    onAssistantComplete: (text) => { const s = speech.current; speech.current = null; if (s) s.end(); else if (!voiceRef.current.muted) voiceRef.current.speak(text); },
    onTurnEnd: () => { speech.current?.end(); speech.current = null; },
    onCloudTask: (t) => rememberCloudTask({ id: t.id, liveUrl: t.liveUrl, goal: lastAsk.current || "Cloud PC task", at: Date.now() }),
    onError: (msg) => { if (!voiceRef.current.muted) voiceRef.current.speak(msg); },
  });
  sendRef.current = (t: string) => {
    const q = t.trim(); if (!q) return; lastAsk.current = q;
    // "Jarvis, wake up — daddy's home": this phone wakes the laptop, then JARVIS reports yesterday
    if (isWakeCommand(q)) {
      void wakeLaptop().then((w) => {
        if (!voiceRef.current.muted) voiceRef.current.speak(w.message);
        void agent.send(`${q} — welcome me home: tell me what happened yesterday (welcome_home_report).`, { runOn: getRunOn() });
      });
      return;
    }
    void agent.send(q, { runOn: getRunOn() });
  };

  // call timer
  useEffect(() => {
    if (phase !== "live") return;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [phase]);

  // the waveform follows your voice and JARVIS's
  const bars = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const v = voiceRef.current;
      const lvl = v.status === "speaking" ? v.getOutputLevel() : v.level;
      const kids = bars.current?.children;
      if (kids) for (let i = 0; i < kids.length; i++) {
        const shape = 0.35 + 0.65 * Math.sin(((i + 1) / (BARS + 1)) * Math.PI);
        const jitter = 0.75 + Math.random() * 0.5;
        (kids[i] as HTMLElement).style.transform = `scaleY(${Math.max(0.12, Math.min(1, lvl * 2.6 * shape * jitter))})`;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  // hang up when you leave the screen
  useEffect(() => () => { voiceRef.current.stop(); }, []);

  const start = async () => {
    setPhase("connecting");
    const okNow = await voice.init();
    if (!okNow) { setPhase("failed"); return; }
    setPhase("live");
    voice.speak("JARVIS here. What can I do for you?");
  };
  const end = () => { agent.stop(); voice.stop(); router.push("/m"); };

  const s = voice.status;
  const mood = agent.streaming && s !== "speaking" ? "think" : s === "speaking" ? "speak" : s === "recording" || s === "listening" ? "listen" : "idle";
  const label = phase === "ready" ? "Tap to call" : phase === "connecting" ? "Connecting…" : phase === "failed" ? "Couldn't start the call"
    : voice.muted ? "You're muted" : agent.streaming && s !== "speaking" ? "Thinking…" : s === "speaking" ? "Speaking" : s === "recording" ? "Listening…" : s === "processing" ? "Got it…" : "Listening";
  const you = [...agent.messages].reverse().find((m) => m.role === "user")?.content ?? (voice.transcript || "");
  const lastReply = [...agent.messages].reverse().find((m) => m.role === "assistant");
  const cloud = [...agent.messages].reverse().find((m) => m.cloudTask)?.cloudTask;
  const clock = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;

  return (
    <main className="m-shell" style={{ alignItems: "stretch" }}>
      <header style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6, paddingTop: 8 }}>
        <span className="m-pill m-glass" style={{ boxShadow: "none", fontSize: 11, letterSpacing: ".1em" }}>
          <span className={`m-dot ${phase === "live" ? "on" : "off"}`} />BROWSER CALL · NO NUMBER
        </span>
        <h1 className="m-h" style={{ fontWeight: 800, fontSize: 32, letterSpacing: ".22em", marginTop: 6 }}>JARVIS</h1>
        <span style={{ fontSize: 14, color: "var(--m-dim)", fontVariantNumeric: "tabular-nums" }}>{phase === "live" ? clock : label}</span>
      </header>

      <div style={{ position: "relative", height: 270, display: "grid", placeItems: "center", marginTop: 8 }}>
        {phase === "live" && s === "speaking" && <><span className="m-pulse" style={{ width: 160, height: 160 }} /><span className="m-pulse" style={{ width: 160, height: 160, animationDelay: ".8s" }} /></>}
        {phase === "ready" ? (
          <button type="button" onClick={start} aria-label="Call JARVIS" style={{ border: 0, background: "transparent", padding: 0 }}><Orb size={210} /></button>
        ) : <Orb size={210} mood={mood} level={voice.level} />}
      </div>

      <div ref={bars} className="m-wave" aria-hidden="true">{Array.from({ length: BARS }, (_, i) => <i key={i} />)}</div>
      <div style={{ textAlign: "center", fontSize: 13, fontWeight: 600, color: "var(--m-dim)", marginTop: 4 }} aria-live="polite">{phase === "live" ? label : ""}</div>

      {phase === "ready" && (
        <p style={{ textAlign: "center", color: "var(--m-dim)", margin: "14px 20px 0" }}>A call over the internet — just your mic and JARVIS. Tap the orb or the green button.</p>
      )}
      {phase === "failed" && (
        <p style={{ textAlign: "center", color: "#fecdd3", margin: "14px 20px 0" }}>{voice.error ?? "Allow the microphone for JARVIS in your browser settings, then try again."}</p>
      )}

      {phase === "live" && (you || lastReply?.content) && (
        <div className="m-glass m-rise" style={{ marginTop: 14, padding: "12px 14px", borderRadius: 20, display: "flex", flexDirection: "column", gap: 8, fontSize: 14, maxHeight: 150, overflowY: "auto" }}>
          {you && <div><span style={{ fontSize: 10, fontWeight: 700, letterSpacing: ".12em", color: "var(--m-faint)" }}>YOU&nbsp;&nbsp;</span>{you}</div>}
          {lastReply?.content && <div><span style={{ fontSize: 10, fontWeight: 700, letterSpacing: ".12em", color: "#67e8f9" }}>JARVIS&nbsp;&nbsp;</span>{lastReply.content}</div>}
        </div>
      )}

      {cloud && (
        <Link href={`/m/cloud?id=${encodeURIComponent(cloud.id)}`} className="m-glass" style={{ marginTop: 10, padding: "12px 14px", borderRadius: 18, display: "flex", alignItems: "center", gap: 12, boxShadow: "none" }}>
          <Icon name="cloud" stroke="#a5f3fc" />
          <span style={{ flex: 1, display: "flex", flexDirection: "column", gap: 6 }}><span style={{ fontSize: 13, fontWeight: 600 }}>Working on the cloud PC</span><span className="m-bar indet"><span /></span></span>
          <span style={{ fontSize: 12, color: "var(--m-dim)" }}>Watch</span>
        </Link>
      )}

      <div style={{ marginTop: "auto", paddingTop: 16, display: "flex", justifyContent: "space-between", alignItems: "center", padding: "16px 10px 6px" }}>
        <button type="button" onClick={() => voice.toggleMute()} disabled={phase !== "live"} aria-label={voice.muted ? "Unmute" : "Mute"} aria-pressed={voice.muted}
          className="m-icon-btn m-glass" style={{ width: 58, height: 58, boxShadow: "none", opacity: phase === "live" ? 1 : 0.5, background: voice.muted ? "rgba(255,255,255,.85)" : undefined, color: voice.muted ? "#05040a" : undefined }}>
          <Icon name={voice.muted ? "micOff" : "mic"} />
        </button>
        <Link href="/m/chat" aria-label="Open the chat" className="m-icon-btn m-glass" style={{ width: 58, height: 58, boxShadow: "none" }}><Icon name="chat" /></Link>
        <Link href="/m/computers" aria-label="Computers" className="m-icon-btn m-glass" style={{ width: 58, height: 58, boxShadow: "none" }}><Icon name="laptop" /></Link>
        {phase === "live" || phase === "connecting" ? (
          <button type="button" onClick={end} aria-label="End call" style={{ width: 70, height: 70, borderRadius: "50%", border: 0, background: "radial-gradient(circle at 35% 30%, #ff8a80, #e5383b 60%, #9b1c1f)", boxShadow: "0 0 28px rgba(229,56,59,.55)", display: "grid", placeItems: "center", color: "#fff" }}><Icon name="end" size={28} width={2} /></button>
        ) : (
          <button type="button" onClick={start} aria-label="Call JARVIS" style={{ width: 70, height: 70, borderRadius: "50%", border: 0, background: "radial-gradient(circle at 35% 30%, #b9f8d3, #22c55e 60%, #0f7a3a)", boxShadow: "0 0 28px rgba(34,197,94,.55)", display: "grid", placeItems: "center", color: "#04210f" }}><Icon name="mic" size={28} width={2.2} /></button>
        )}
      </div>
    </main>
  );
}
