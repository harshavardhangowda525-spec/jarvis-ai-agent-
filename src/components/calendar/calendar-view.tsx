"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

/**
 * JARVIS's calendar window ("what's on my calendar?"): this week from your Google Calendar plus your
 * daily schedule, with the next event's countdown, a mini month and today's agenda. Liquid glass,
 * a light running round the border, events fading in.
 */
type Ev = { title: string; start: string; end: string; kind: "google" | "schedule"; meet?: string | null; allDay?: boolean };
type Week = { days: string[]; events: Ev[]; google: "ok" | "not_connected" | "error" };
const H0 = 5, H1 = 22;
const istMin = (iso: string) => { const d = new Date(new Date(iso).getTime() + 5.5 * 3600_000); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
const istDay = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function CalendarView({ onClose }: { onClose?: () => void } = {}) {
  const router = useRouter();
  const [w, setW] = useState<Week | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    fetch("/api/calendar/week", { cache: "no-store" }).then(async (r) => {
      const j = await r.json().catch(() => null);
      if (r.status === 423) { window.location.href = "/unlock?next=/dashboard/calendar"; return; }
      if (j?.ok) setW(j.data); else setErr(j?.error?.message ?? j?.error ?? "Couldn't load your calendar.");
    }).catch(() => setErr("Couldn't reach JARVIS."));
    const t = setInterval(() => setNow(Date.now()), 1000);
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { if (onClose) onClose(); else router.push("/dashboard"); } };
    window.addEventListener("keydown", esc);
    return () => { clearInterval(t); window.removeEventListener("keydown", esc); };
  }, [router, onClose]);

  const today = istDay(new Date(now).toISOString());
  const google = useMemo(() => (w?.events ?? []).filter((e) => e.kind === "google"), [w]);
  const next = useMemo(() => [...google].filter((e) => !e.allDay && new Date(e.start).getTime() > now).sort((a, b) => a.start.localeCompare(b.start))[0]
    ?? (w?.events ?? []).filter((e) => new Date(e.start).getTime() > now).sort((a, b) => a.start.localeCompare(b.start))[0], [w, google, now]);
  const agenda = (w?.events ?? []).filter((e) => istDay(e.start) === today && !e.allDay).sort((a, b) => a.start.localeCompare(b.start));
  const left = next ? Math.max(0, Math.floor((new Date(next.start).getTime() - now) / 1000)) : 0;
  const cd = `${String(Math.floor(left / 3600)).padStart(2, "0")}:${String(Math.floor((left % 3600) / 60)).padStart(2, "0")}:${String(left % 60).padStart(2, "0")}`;
  const nowMin = istMin(new Date(now).toISOString());
  const range = w ? `${new Date(w.days[0]).toLocaleDateString("en-GB", { day: "numeric", month: "short" })} – ${new Date(w.days[6]).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}` : "";
  const line = !w ? "Pulling up your calendar, sir…"
    : `Here's your week, sir — ${google.length} event${google.length === 1 ? "" : "s"}${next ? `. Next up: ${next.title} at ${hm(istMin(next.start))}${left < 86_400 ? `, in ${Math.round(left / 60)} minutes` : ""}` : ""}.`;

  return (
    <div className="cal-root">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div className="cal-orbs"><i /><i /><i /></div>
      <div className="cal-win">
        <div className="cal-head">
          <div><div className="cal-t">JARVIS // CALENDAR</div><h1>{range || "This week"}</h1></div>
          <div className="cal-src"><span><b style={{ background: "#38e8ff" }} />Google</span><span><b style={{ background: "#4dffa6" }} />Your schedule</span>
            {w && w.google !== "ok" && <span className="warn">{w.google === "not_connected" ? "Google not connected — Settings → Integrations" : "Couldn't read Google Calendar"}</span>}
            <button onClick={() => (onClose ? onClose() : router.push("/dashboard"))}>✕</button></div>
        </div>
        <div className="cal-side">
          <div className="cal-card cal-next">
            <div className="lab">● UP NEXT</div>
            <h3>{next?.title ?? "Nothing coming up"}</h3>
            <p>{next ? `${hm(istMin(next.start))} – ${hm(istMin(next.end))}${next.meet ? " · Google Meet" : ""}` : "Enjoy the free time"}</p>
            {next && <div className="cd">{cd}</div>}
            {next?.meet && <a className="btn" href={next.meet} target="_blank" rel="noreferrer">JOIN MEET</a>}
          </div>
          <div className="cal-card cal-agenda">
            <div className="lab c">TODAY</div>
            {agenda.length ? agenda.map((e, i) => (
              <div key={i} className={`it${new Date(e.end).getTime() < now ? " past" : ""}`} style={{ animationDelay: `${0.4 + i * 0.06}s` }}>
                <b>{hm(istMin(e.start))}</b><span className={e.kind}>{e.title}</span></div>
            )) : <div className="it"><span>{w ? "Nothing today" : "…"}</span></div>}
          </div>
        </div>
        <div className="cal-week">
          <div />
          {(w?.days ?? []).map((d, i) => <div key={d} className={`dh${d === today ? " td" : ""}`} style={{ gridColumn: i + 2 }}>{DOW[i]}<b>{Number(d.slice(8))}</b></div>)}
          <div className="hrs">{Array.from({ length: H1 - H0 + 1 }, (_, i) => <span key={i} style={{ top: `${(i / (H1 - H0)) * 100}%` }}>{String(H0 + i).padStart(2, "0")}:00</span>)}</div>
          {(w?.days ?? []).map((d, i) => (
            <div key={d} className={`col${d === today ? " today" : ""}`} style={{ gridColumn: i + 2 }}>
              {(w?.events ?? []).filter((e) => !e.allDay && istDay(e.start) === d).map((e, n) => {
                const s = Math.max(H0 * 60, istMin(e.start)), en = Math.min(H1 * 60, Math.max(s + 15, istMin(e.end)));
                if (en <= H0 * 60 || s >= H1 * 60) return null;
                const live = new Date(e.start).getTime() <= now && new Date(e.end).getTime() > now;
                return <div key={n} className={`ev ${e.kind}${live ? " live" : ""}`} title={e.title}
                  style={{ top: `${((s - H0 * 60) / ((H1 - H0) * 60)) * 100}%`, height: `calc(${((en - s) / ((H1 - H0) * 60)) * 100}% - 2px)`, animationDelay: `${0.2 + (n % 20) * 0.03}s` }}>
                  {e.title}<small>{hm(istMin(e.start))}</small></div>;
              })}
              {d === today && nowMin >= H0 * 60 && nowMin <= H1 * 60 && <><div className="now" style={{ top: `${((nowMin - H0 * 60) / ((H1 - H0) * 60)) * 100}%` }} /><div className="scan" /></>}
            </div>
          ))}
          <div className="gridl" />
        </div>
        <div className="cal-say"><div className="o" /><div><div className="w">JARVIS</div><p>{err ?? line}</p></div></div>
      </div>
    </div>
  );
}

const CSS = `
.cal-root{position:fixed;inset:0;z-index:60;background:radial-gradient(ellipse at 20% 10%,#0f3550 0%,#03101b 50%,#01060b 100%);color:#d8f6ff;font-family:Rajdhani,ui-sans-serif,system-ui,sans-serif;overflow:hidden;--c:#38e8ff;--w:#ffb547;--g:#4dffa6;--mut:#8fc6d4}
.cal-orbs{position:absolute;inset:0;filter:blur(60px);opacity:.5;pointer-events:none}.cal-orbs i{position:absolute;border-radius:50%;animation:calDrift 14s ease-in-out infinite alternate}
.cal-orbs i:nth-child(1){width:420px;height:420px;left:-80px;top:-60px;background:#0a7fae}.cal-orbs i:nth-child(2){width:380px;height:380px;right:-60px;bottom:-80px;background:#4b2a9e;animation-delay:-5s}.cal-orbs i:nth-child(3){width:260px;height:260px;left:55%;top:20%;background:#0c8a6a;animation-delay:-9s}
@keyframes calDrift{to{transform:translate(60px,40px) scale(1.15)}}
.cal-win{position:absolute;left:50%;top:50%;width:min(1280px,96vw);height:min(800px,94vh);transform:translate(-50%,-50%);border-radius:24px;padding:18px 20px;display:grid;grid-template-columns:270px 1fr;grid-template-rows:auto 1fr auto;gap:14px 18px;background:linear-gradient(135deg,rgba(255,255,255,.08),rgba(255,255,255,.02));backdrop-filter:blur(22px) saturate(160%);-webkit-backdrop-filter:blur(22px) saturate(160%);border:1px solid rgba(124,247,255,.25);box-shadow:0 30px 90px rgba(0,0,0,.6),inset 0 1px 0 rgba(255,255,255,.12);animation:calPop .9s cubic-bezier(.2,.9,.2,1)}
@keyframes calPop{from{opacity:0;transform:translate(-50%,-46%) scale(.94);filter:blur(8px)}}
.cal-win::before{content:"";position:absolute;inset:0;border-radius:24px;padding:1px;background:conic-gradient(from var(--cala,0deg),transparent 0 70%,var(--c) 80%,transparent 90%);-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask-composite:exclude;animation:calSpin 6s linear infinite;pointer-events:none}
@property --cala{syntax:"<angle>";inherits:false;initial-value:0deg}@keyframes calSpin{to{--cala:360deg}}
.cal-head{grid-column:1/3;display:flex;align-items:center;justify-content:space-between;gap:12px}
.cal-t{font-family:Orbitron,monospace;font-size:11px;letter-spacing:.26em;color:var(--c);text-shadow:0 0 12px var(--c)}.cal-head h1{margin:2px 0 0;font-size:28px;color:#fff}
.cal-src{display:flex;gap:12px;align-items:center;font-size:13px;color:var(--mut)}.cal-src b{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:5px}.cal-src .warn{color:var(--w)}
.cal-src button{background:transparent;border:1px solid rgba(124,247,255,.3);color:#cfeef6;border-radius:8px;padding:4px 10px;cursor:pointer}
.cal-side{display:flex;flex-direction:column;gap:14px;min-height:0}.cal-card{border-radius:16px;padding:14px;background:rgba(4,18,28,.45);border:1px solid rgba(124,247,255,.16)}
.cal-card .lab{font-family:Orbitron,monospace;font-size:10px;letter-spacing:.22em;color:var(--w)}.cal-card .lab.c{color:var(--c);margin-bottom:4px}
.cal-next{position:relative;overflow:hidden}.cal-next h3{margin:6px 0 2px;color:#fff;font-size:20px}.cal-next p{margin:0;color:var(--mut);font-size:14px}
.cal-next .cd{font-family:Orbitron,monospace;font-size:28px;color:#fff;margin:10px 0 6px;text-shadow:0 0 16px var(--w)}
.cal-next .btn{display:inline-block;margin-top:6px;padding:8px 12px;border-radius:9px;border:1px solid var(--w);color:var(--w);font-family:Orbitron,monospace;font-size:10px;letter-spacing:.14em;text-decoration:none}
.cal-next::after{content:"";position:absolute;inset:-40%;background:linear-gradient(115deg,transparent 40%,rgba(255,255,255,.08) 50%,transparent 60%);animation:calSheen 4s infinite;pointer-events:none}@keyframes calSheen{from{transform:translateX(-60%)}to{transform:translateX(60%)}}
.cal-agenda{flex:1;min-height:0;overflow:auto}.cal-agenda .it{display:flex;gap:10px;padding:7px 0;border-bottom:1px solid rgba(124,247,255,.08);font-size:14px;opacity:0;animation:calUp .5s ease forwards}.cal-agenda .it.past{opacity:.45!important}
.cal-agenda .it b{font-family:Orbitron,monospace;font-size:11px;color:var(--mut);min-width:44px;padding-top:2px}.cal-agenda .schedule{color:#bdf7dc}
@keyframes calUp{from{opacity:0;transform:translateY(8px)}to{opacity:1}}
.cal-week{position:relative;border-radius:18px;background:rgba(4,18,28,.4);border:1px solid rgba(124,247,255,.14);overflow:hidden;display:grid;grid-template-columns:54px repeat(7,1fr);grid-template-rows:44px 1fr}
.cal-week .dh{display:flex;flex-direction:column;align-items:center;justify-content:center;border-bottom:1px solid rgba(124,247,255,.12);font-size:12px;color:var(--mut);grid-row:1}
.cal-week .dh b{font-size:16px;color:#fff}.cal-week .dh.td b{color:#001;background:var(--c);border-radius:8px;padding:0 8px;box-shadow:0 0 14px var(--c)}
.cal-week .hrs{grid-row:2;grid-column:1;position:relative}.cal-week .hrs span{position:absolute;right:8px;font-family:Orbitron,monospace;font-size:9px;color:var(--mut);transform:translateY(-50%)}
.cal-week .col{grid-row:2;position:relative;border-left:1px solid rgba(124,247,255,.08)}.cal-week .col.today{background:linear-gradient(180deg,rgba(56,232,255,.06),transparent)}
.cal-week .gridl{position:absolute;left:54px;right:0;top:44px;bottom:0;pointer-events:none;background-image:linear-gradient(rgba(124,247,255,.07) 1px,transparent 1px);background-size:100% calc(100%/17)}
.cal-week .ev{position:absolute;left:3px;right:3px;border-radius:8px;padding:3px 6px;font-size:11.5px;line-height:1.15;color:#fff;overflow:hidden;border:1px solid rgba(255,255,255,.14);opacity:0;transform:scale(.94);animation:calIn .5s cubic-bezier(.2,.9,.2,1) forwards}
.cal-week .ev small{display:block;color:rgba(255,255,255,.7);font-size:10px}
.cal-week .ev.google{background:linear-gradient(160deg,rgba(56,232,255,.55),rgba(10,90,130,.6));z-index:2;box-shadow:0 0 12px rgba(56,232,255,.25)}
.cal-week .ev.schedule{background:linear-gradient(160deg,rgba(77,255,166,.22),rgba(10,100,70,.3));border-color:rgba(77,255,166,.18)}
.cal-week .ev.live{box-shadow:0 0 0 1.5px var(--w),0 0 20px rgba(255,181,71,.5)}
@keyframes calIn{to{opacity:1;transform:none}}
.cal-week .now{position:absolute;left:0;right:0;height:2px;background:#ff5d7a;box-shadow:0 0 12px #ff5d7a;z-index:3}
.cal-week .scan{position:absolute;left:0;right:0;height:120px;background:linear-gradient(180deg,transparent,rgba(56,232,255,.08),transparent);animation:calScan 5s linear infinite;pointer-events:none}@keyframes calScan{from{top:-120px}to{top:100%}}
.cal-say{grid-column:1/3;display:flex;align-items:center;gap:14px;padding:10px 16px;border-radius:14px;background:rgba(4,18,28,.55);border:1px solid rgba(124,247,255,.3)}
.cal-say .o{width:32px;height:32px;border-radius:50%;flex:none;background:radial-gradient(circle at 38% 34%,#fff,#38e8ff 40%,#0b6f9c 70%,transparent 72%);box-shadow:0 0 20px var(--c);animation:calBr 1.4s ease-in-out infinite}@keyframes calBr{50%{transform:scale(1.12)}}
.cal-say .w{font-family:Orbitron,monospace;font-size:10px;letter-spacing:.24em;color:var(--c)}.cal-say p{margin:0;font-size:16px;color:#fff}
@media (max-width:860px){.cal-win{grid-template-columns:1fr;overflow:auto}.cal-side{display:none}.cal-head{flex-wrap:wrap}}
`;
