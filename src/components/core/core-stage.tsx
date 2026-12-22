"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import type { OrbState } from "@/components/orb";
import { HexField, HudRings, Spectrum, DataStream, RingGauge, AgentNet, Radar } from "./hud-fx";
import { cn } from "@/lib/utils";

// WebGL only in the browser
const PlasmaOrb = dynamic(() => import("./plasma-orb").then((m) => m.PlasmaOrb), { ssr: false });

/**
 * JARVIS Core — the sci-fi home: a 3D plasma orb that listens, thinks and speaks (it swells with
 * the voice), holographic rings turning around it, the spoken subtitles right under it, and two
 * animated HUD columns with what's really happening in the background (systems, agent tasks,
 * the call in progress, the CRM pipeline, the activity stream). The scrolling code and the
 * sparkline are decoration; every named number on the screen is real.
 * The console's own reply / heard / command bar sit in the .os-* slots this stage positions.
 */
export interface CoreJob { id: string; agentName: string; status: string; title: string; progress: { text: string }[] }
interface CoreFeed {
  laptop: { online: boolean; seenMsAgo: number | null; device: string | null };
  calls: { enabled: boolean; via: string | null; today: number; running: boolean; wait: string | null; error: string | null; lines: { who: string; text: string }[] };
  pipeline: Record<string, number>;
  activity: { id: string; agent: string; action: string; result: string | null; status: string; at: string }[];
}

const STATE_WORD: Record<OrbState, string> = {
  idle: "STANDING BY", listening: "LISTENING", thinking: "PROCESSING", speaking: "SPEAKING",
  executing: "EXECUTING", error: "ATTENTION", offline: "OFFLINE",
};
const AGENTS = ["ULTRON", "EV", "MIKE", "RUBIN", "ASTON", "FRIDAY"];
const PIPE: [string, string][] = [["new", "NEW"], ["called", "CALLED"], ["interested", "KEEN"], ["demo_booked", "DEMO"], ["won", "WON"]];
const ago = (iso: string) => {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  return s < 60 ? "now" : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`;
};

function useFeed() {
  const [feed, setFeed] = useState<CoreFeed | null>(null);
  const onCall = !!feed?.calls.running;
  useEffect(() => {
    let alive = true;
    const load = () => fetch("/api/core").then((r) => (r.ok ? r.json() : null)).then((j) => { if (alive && j?.data) setFeed(j.data); }).catch(() => {});
    void load();
    const t = setInterval(() => { if (!document.hidden) void load(); }, onCall ? 6000 : 20_000); // the live call lines need it quick
    return () => { alive = false; clearInterval(t); };
  }, [onCall]);
  return feed;
}

function useOrbSize() {
  const [size, setSize] = useState(360);
  useEffect(() => {
    const fit = () => setSize(Math.round(Math.max(220, Math.min(window.innerHeight * 0.36, window.innerWidth * 0.24, 380))));
    fit(); window.addEventListener("resize", fit); return () => window.removeEventListener("resize", fit);
  }, []);
  return size;
}

function useClock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => { setNow(new Date()); const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);
  return now;
}

/** Text that decodes itself (random glyphs settling into the real letters) whenever it changes. */
function Decode({ text, className }: { text: string; className?: string }) {
  const [out, setOut] = useState(text);
  useEffect(() => {
    const glyphs = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#%&*+=<>";
    let f = 0;
    const t = setInterval(() => {
      f++;
      setOut(text.split("").map((ch, i) => (ch === " " || i < f * 1.6 ? ch : glyphs[Math.floor(Math.random() * glyphs.length)])).join(""));
      if (f * 1.6 > text.length) clearInterval(t);
    }, 35);
    return () => clearInterval(t);
  }, [text]);
  return <span className={className}>{out}</span>;
}

function Panel({ title, tag, children, className, delay = 0 }: { title: string; tag?: string; children: React.ReactNode; className?: string; delay?: number }) {
  return (
    <section className={cn("core-panel", className)} style={{ animationDelay: `${delay}ms` }}>
      <i className="core-corner tl" /><i className="core-corner tr" /><i className="core-corner bl" /><i className="core-corner br" />
      <i className="core-sweep" aria-hidden />
      <i className="core-trace" aria-hidden />
      <header className="mb-2.5 flex items-center justify-between">
        <h3 className="flex items-center gap-2 text-[10px] font-medium tracking-[0.32em] text-cyan-100/80">
          <i className="core-blink h-1 w-1 rounded-full bg-cyan-300" /><Decode text={title} />
        </h3>
        {tag && <span className="rounded-sm border border-cyan-300/25 px-1.5 py-[1px] text-[8.5px] tracking-[0.2em] text-cyan-200/70">{tag}</span>}
      </header>
      {children}
    </section>
  );
}

export function CoreStage({ state, getLevel, userName, services, jobs, heard }: {
  state: OrbState; getLevel: () => number; userName: string;
  services: Record<string, boolean> | null; jobs: CoreJob[]; heard?: string;
}) {
  const feed = useFeed();
  const now = useClock();
  const size = useOrbSize();
  const lvl = useRef(getLevel); lvl.current = getLevel;
  const level = useRef(() => lvl.current()).current;
  const total = feed ? Object.values(feed.pipeline).reduce((a, b) => a + b, 0) : 0;
  const active = state !== "idle" && state !== "offline";

  return (
    <div className="core-stage pointer-events-none absolute inset-0">
      <style dangerouslySetInnerHTML={{ __html: CORE_CSS }} />
      <HexField />
      <div className="core-vignette" aria-hidden />
      <div className="core-scan" aria-hidden />

      {/* top: wordmark · clock */}
      <div className="absolute inset-x-0 top-3 z-10 flex items-start justify-between px-6">
        <div className="leading-tight">
          <div className="core-title text-[15px] font-light tracking-[0.6em] text-cyan-50">J.A.R.V.I.S.</div>
          <div className="mt-1 text-[9px] tracking-[0.3em] text-cyan-100/45"><Decode text={`AT YOUR SERVICE, ${userName.toUpperCase()}`} /></div>
        </div>
        <div className="absolute left-1/2 top-0 -translate-x-1/2 text-center leading-tight">
          <div className="font-mono text-[22px] font-light tracking-[0.16em] text-cyan-50/90 [text-shadow:0_0_16px_rgba(103,232,249,.55)]">
            {now ? now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "--:--:--"}
          </div>
          <div className="mt-0.5 text-[9px] tracking-[0.35em] text-cyan-100/45">{now ? now.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" }).toUpperCase() : ""}</div>
        </div>
      </div>

      {/* the central orb */}
      <div className="core-orb">
        <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
          <HudRings size={size} active={active} label={STATE_WORD[state]} />
          <div className="core-halo" style={{ width: size * 0.9, height: size * 0.9 }} />
          <PlasmaOrb size={size} state={state} getLevel={level} />
        </div>
        <div className={cn("core-state", active && "on")}><Decode text={STATE_WORD[state]} /></div>
        <Spectrum getLevel={level} bars={48} className="mt-2 h-8 w-[min(340px,60vw)]" />
        {heard && <div className="core-live" key={heard}><span className="core-you">YOU</span>“{heard}”</div>}
      </div>

      {/* left HUD */}
      <div className="core-col left">
        <Panel title="SYSTEMS" tag="CORE" delay={100}>
          <div className="grid grid-cols-3 gap-y-2">
            <RingGauge label="NEURAL" on={services?.ai} sub={services ? (services.ai ? "online" : "standby") : "…"} size={58} />
            <RingGauge label="MEMORY" on={services?.database} sub={services ? (services.database ? "online" : "standby") : "…"} size={58} />
            <RingGauge label="VOICE" on={services?.voice} sub={services ? (services.voice ? "online" : "standby") : "…"} size={58} />
            <RingGauge label="NETWORK" on={services?.search} sub={services ? (services.search ? "online" : "standby") : "…"} size={58} />
            <RingGauge label="LAPTOP" on={feed?.laptop.online} sub={feed ? (feed.laptop.online ? "linked" : "offline") : "…"} size={58} />
            <RingGauge label="CALLS" on={feed?.calls.enabled} sub={feed ? (feed.calls.running ? "live" : feed.calls.enabled ? "ready" : "off") : "…"} size={58} />
          </div>
        </Panel>
        <Panel title="OPERATIONS" tag={`${jobs.length} ACTIVE`} delay={250}>
          {jobs.length === 0 && <p className="text-[11px] text-white/40">No tasks running. Ask me for anything.</p>}
          <ul className="space-y-2.5">
            {jobs.slice(0, 4).map((j) => (
              <li key={j.id} className="core-item leading-tight">
                <div className="flex items-center gap-2 text-[9px] tracking-[0.22em] text-cyan-100/60">
                  <i className={cn("h-1.5 w-1.5 rounded-full", j.status === "running" ? "animate-pulse bg-cyan-300" : j.status === "waiting_approval" ? "bg-amber-300" : "bg-white/35")} />
                  {j.agentName.toUpperCase()} · {j.status.replace(/_/g, " ").toUpperCase()}
                </div>
                <div className="mt-0.5 truncate text-[12px] text-white/90">{j.title}</div>
                {j.status === "running" && <div className="core-progress mt-1" />}
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="AGENT NETWORK" tag={`${jobs.filter((j) => j.status === "running").length} WORKING`} className="flex min-h-0 flex-1 flex-col overflow-hidden" delay={400}>
          <AgentNet busy={jobs.filter((j) => j.status === "running").length} agents={AGENTS} className="min-h-[120px] w-full flex-1" />
          <div className="mt-1 h-[46px] overflow-hidden opacity-70"><DataStream lines={3} /></div>
        </Panel>
      </div>

      {/* right HUD */}
      <div className="core-col right">
        <Panel title="CALL LINK" tag={feed ? (feed.calls.running ? "● LIVE" : feed.calls.enabled ? (feed.calls.via ?? "ready").toUpperCase() : "OFF") : "…"} delay={150}>
          {feed?.calls.running && feed.calls.lines.length > 0 ? (
            <ul className="space-y-1">
              {feed.calls.lines.map((l, i) => (
                <li key={i} className="core-item truncate text-[11px]"><span className={l.who === "jarvis" ? "text-cyan-200/85" : l.who === "them" ? "text-amber-200/85" : "text-white/40"}>{l.who === "jarvis" ? "JARVIS" : l.who === "them" ? "THEM" : "·"}</span> <span className="text-white/80">{l.text}</span></li>
              ))}
            </ul>
          ) : (
            <div className="flex items-center gap-3">
              <Radar blips={feed?.calls.today ?? 0} live={!!feed?.calls.running} size={84} />
              <p className="text-[11px] leading-snug text-white/55">{feed?.calls.error ?? feed?.calls.wait ?? (feed ? `${feed.calls.today} call${feed.calls.today === 1 ? "" : "s"} today` : "Linking…")}</p>
            </div>
          )}
        </Panel>
        <Panel title="PIPELINE" tag={`${total} LEADS`} delay={300}>
          <div className="grid grid-cols-5 gap-1.5">
            {PIPE.map(([k, label]) => {
              const n = feed?.pipeline[k] ?? 0;
              return (
                <div key={k} className="text-center">
                  <div className="core-tube relative mx-auto mb-1 h-14 w-3 overflow-hidden bg-white/[0.06]">
                    <div className="core-bar core-flow absolute inset-x-0 bottom-0 transition-all duration-1000" style={{ height: `${total ? Math.max(6, (n / total) * 100) : 6}%` }} />
                  </div>
                  <div className="font-mono text-[15px] font-light text-cyan-50/95">{n}</div>
                  <div className="text-[7.5px] tracking-[0.12em] text-white/45">{label}</div>
                </div>
              );
            })}
          </div>
        </Panel>
        <Panel title="ACTIVITY STREAM" tag="LIVE" className="flex min-h-0 flex-1 flex-col overflow-hidden" delay={450}>
          <ul className="core-timeline relative min-h-0 space-y-2 overflow-hidden pl-4">
            {(feed?.activity ?? []).map((a, i) => (
              <li key={a.id} className="core-item relative leading-tight" style={{ animationDelay: `${i * 60}ms` }}>
                <i className={cn("core-node", a.status === "failed" && "bad")} aria-hidden />
                <div className="flex items-center gap-2 text-[9px] tracking-[0.2em] text-cyan-100/50">
                  {a.agent} <span className="ml-auto text-white/30">{ago(a.at)}</span>
                </div>
                <div className="truncate text-[11px] text-white/80">{a.action}</div>
              </li>
            ))}
          </ul>
          <div className="mt-auto pt-3">
            <div className="mb-1 text-[8px] tracking-[0.3em] text-cyan-100/35">VOICE SIGNAL</div>
            <Spectrum getLevel={level} bars={36} className="h-9 w-full" />
          </div>
        </Panel>
      </div>
    </div>
  );
}

const CORE_CSS = `
.core-stage{background:#01040a;overflow:hidden}
.core-vignette{position:absolute;inset:0;background:radial-gradient(ellipse at 50% 44%,rgba(20,90,130,.28),transparent 55%),radial-gradient(ellipse at 50% 50%,transparent 55%,rgba(0,0,0,.75) 100%)}
.core-scan{position:absolute;inset:0;background:repeating-linear-gradient(0deg,rgba(255,255,255,.022) 0 1px,transparent 1px 3px);pointer-events:none}
.core-scan::after{content:"";position:absolute;left:0;right:0;height:120px;background:linear-gradient(180deg,transparent,rgba(103,232,249,.05),transparent);animation:core-scanline 7s linear infinite}
@keyframes core-scanline{from{top:-120px}to{top:100%}}
.core-title{text-shadow:0 0 14px rgba(103,232,249,.75),0 0 2px #fff;animation:core-flicker 6s infinite}
@keyframes core-flicker{0%,93%,100%{opacity:1}94%{opacity:.4}95%{opacity:1}97%{opacity:.6}}
.core-orb{position:absolute;left:50%;top:47%;transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center}
.core-halo{position:absolute;border-radius:50%;background:radial-gradient(circle,rgba(103,232,249,.22),transparent 65%);filter:blur(18px);animation:core-breathe 4s ease-in-out infinite}
@keyframes core-breathe{0%,100%{transform:scale(.92);opacity:.7}50%{transform:scale(1.08);opacity:1}}
.hud-spin{animation:core-rot linear infinite}.hud-spin-rev{animation:core-rot linear infinite reverse}
@keyframes core-rot{to{transform:rotate(360deg)}}
.core-state{margin-top:100px;font-size:11px;letter-spacing:.55em;color:rgba(207,250,254,.4);transition:color .4s,text-shadow .4s}
.core-state.on{color:#a5f3fc;text-shadow:0 0 14px rgba(103,232,249,.9)}
.core-live{margin-top:6px;max-width:min(520px,80vw);text-align:center;font-size:13px;font-weight:300;color:rgba(255,255,255,.8)}
.core-col{position:absolute;top:78px;bottom:96px;width:min(300px,22vw);display:flex;flex-direction:column;gap:12px;pointer-events:auto}
.core-col.left{left:18px}.core-col.right{right:18px}
.core-panel{position:relative;padding:12px 14px;background:linear-gradient(160deg,rgba(10,40,60,.55),rgba(3,12,22,.55));border:1px solid rgba(103,232,249,.16);backdrop-filter:blur(6px);clip-path:polygon(0 0,calc(100% - 14px) 0,100% 14px,100% 100%,14px 100%,0 calc(100% - 14px));opacity:0;animation:core-in .8s cubic-bezier(.2,.8,.2,1) forwards;overflow:hidden}
@keyframes core-in{from{opacity:0;transform:translateY(14px) scale(.98);filter:blur(4px)}to{opacity:1;transform:none;filter:none}}
.core-corner{position:absolute;width:10px;height:10px;border-color:rgba(103,232,249,.8);border-style:solid}
.core-corner.tl{left:0;top:0;border-width:1.5px 0 0 1.5px}.core-corner.tr{right:14px;top:0;border-width:1.5px 0 0 0}
.core-corner.bl{left:14px;bottom:0;border-width:0 0 1.5px 0}.core-corner.br{right:0;bottom:0;border-width:0 1.5px 1.5px 0}
.core-sweep{position:absolute;inset:0;background:linear-gradient(100deg,transparent 40%,rgba(103,232,249,.09) 50%,transparent 60%);transform:translateX(-100%);animation:core-sweep 6s ease-in-out infinite;pointer-events:none}
@keyframes core-sweep{0%,60%{transform:translateX(-100%)}100%{transform:translateX(100%)}}
.core-blink{animation:core-blink 1.6s steps(2) infinite}@keyframes core-blink{50%{opacity:.2}}
.core-bar{background:linear-gradient(90deg,rgba(34,211,238,.4),#67e8f9);box-shadow:0 0 8px rgba(103,232,249,.7)}
.core-progress{height:2px;background:linear-gradient(90deg,transparent,#67e8f9,transparent);background-size:40% 100%;background-repeat:no-repeat;animation:core-prog 1.4s linear infinite}
@keyframes core-prog{from{background-position:-40% 0}to{background-position:140% 0}}
.core-item{animation:core-item .6s ease both}@keyframes core-item{from{opacity:0;transform:translateX(-8px)}to{opacity:1;transform:none}}
.core-radar{position:relative;width:38px;height:38px;flex:none;border-radius:50%;border:1px solid rgba(103,232,249,.4);background:repeating-radial-gradient(circle,transparent 0 6px,rgba(103,232,249,.12) 6px 7px);overflow:hidden}
.core-radar::after{content:"";position:absolute;inset:0;border-radius:50%;background:conic-gradient(from 0deg,rgba(103,232,249,.55),transparent 25%);animation:core-rot 2.4s linear infinite}
@property --core-a{syntax:"<angle>";initial-value:0deg;inherits:false}
.core-trace{position:absolute;inset:0;pointer-events:none;padding:1px;background:conic-gradient(from var(--core-a),transparent 0 70%,rgba(165,243,252,.95) 80%,transparent 90%);-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask-composite:exclude;animation:core-trace 5s linear infinite}
@keyframes core-trace{to{--core-a:360deg}}
.core-flow{background:repeating-linear-gradient(180deg,#67e8f9 0 4px,rgba(34,211,238,.35) 4px 8px);background-size:100% 16px;animation:core-flow 0.9s linear infinite}
@keyframes core-flow{to{background-position:0 -16px}}
.core-tube::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(255,255,255,.12),transparent 30%)}
.core-timeline::before{content:"";position:absolute;left:4px;top:4px;bottom:4px;width:1px;background:linear-gradient(180deg,rgba(103,232,249,.5),rgba(103,232,249,.05))}
.core-timeline::after{content:"";position:absolute;left:2px;width:5px;height:22px;border-radius:3px;background:linear-gradient(180deg,transparent,#a5f3fc,transparent);box-shadow:0 0 10px #67e8f9;animation:core-drip 3.2s ease-in infinite}
@keyframes core-drip{from{top:0;opacity:0}15%{opacity:1}to{top:100%;opacity:0}}
.core-node{position:absolute;left:-14px;top:3px;width:7px;height:7px;border-radius:50%;border:1px solid #67e8f9;background:#01040a;box-shadow:0 0 6px rgba(103,232,249,.8)}
.core-node.bad{border-color:#fb7185;box-shadow:0 0 6px rgba(251,113,133,.8)}
.core-stream-row{animation:core-item .35s ease both;white-space:nowrap;overflow:hidden}
/* the console's own pieces, placed for this screen: subtitles under the orb, command bar at the bottom */
.os-reply{position:absolute;left:50%;bottom:92px;z-index:20;width:min(46vw,42rem);transform:translateX(-50%)}
.os-reply .jv-voice-text{text-align:center;text-shadow:0 0 10px rgba(103,232,249,.35)}
.os-heard{display:none}
.core-you{font-family:ui-monospace,monospace;font-size:9px;letter-spacing:.3em;opacity:.6;margin-right:8px;vertical-align:middle}
.os-cmd{position:absolute;left:0;right:0;bottom:20px;z-index:20;display:flex;flex-direction:column;align-items:center;padding:0 16px}
@media (max-width: 900px){
  .core-col{display:none}
  .core-orb{top:38%}
  .os-reply{width:calc(100% - 32px)}
}
`;
