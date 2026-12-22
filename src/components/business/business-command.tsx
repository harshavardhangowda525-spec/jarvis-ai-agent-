"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Backdrop, Chip, Empty, Holo, Ring, Skeleton, Spark, Wave, ago, api, gradFor, initial, inr, useReducedMotion } from "./ui";
import { CommandBar } from "./command-bar";

interface Overview {
  autopilot: { enabled: boolean };
  kpis: { revenueToday: number | null; revenueYesterday: number | null; pipelineValue: number; openQuotes: number; handledToday: number; totalToday: number; waiting: number };
  pipeline: { leads: number; quoted: number; accepted: number; paid: number };
  quotations: { id: string; number: string; client: string; total: number; status: string; sentAt: string | null; updatedAt: string }[];
  websites: { id: string; name: string; client: string | null; state: string; note: string | null; progress: number | null; tasks: { title: string; status: string }[]; updatedAt: string }[];
  feed: { id: string; channel: string; status: string; who: string; text: string; at: string }[];
  gmailConnected: boolean;
  payments: { connected: boolean; error: string | null; mode: string; today: number | null; series: { date: string; amount: number }[]; owed: number | null; count30: number | null };
  instagram: null | { error: string } | { username: string | null; followers: number; posts: number; engagement: number | null; top: { caption: string; likes: number; comments: number; url: string | null } | null };
}

const QUOTE_CHIP: Record<string, ["ok" | "wait" | "ai" | "bad" | "", string]> = { draft: ["wait", "Draft · needs you"], sent: ["ai", "Sent"], accepted: ["ok", "Accepted"], rejected: ["bad", "Rejected"], expired: ["", "Expired"] };

export function BusinessCommand() {
  const [d, setD] = useState<Overview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => { const r = await api<Overview>("/api/business/overview"); if (r.ok) { setD(r.data); setErr(null); } else setErr(r.error); }, []);
  useEffect(() => { void load(); const t = setInterval(() => { if (!document.hidden) void load(); }, 60_000); return () => clearInterval(t); }, [load]);

  const k = d?.kpis;
  const change = k?.revenueToday != null && k.revenueYesterday ? Math.round(((k.revenueToday - k.revenueYesterday) / k.revenueYesterday) * 100) : null;
  const handledPct = k && k.totalToday ? Math.round((k.handledToday / k.totalToday) * 100) : 0;

  return (
    <Backdrop>
      <div className="bx-wrap">
        <div className="bx-head">
          <h1 className="bx-title">BUSINESS COMMAND</h1>
          {d && (d.autopilot.enabled ? <Chip kind="ok" dot="g">Autopilot · email &amp; DMs</Chip> : <Link href="/dashboard/conversations" className="bx-chip wait">Autopilot off — turn on</Link>)}
          {err && <Chip kind="bad">{err}</Chip>}
          <span style={{ marginLeft: "auto" }} className="bx-dim">{d ? `Updated ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "Loading…"}</span>
        </div>

        <div className="bx-grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))" }}>
          <Kpi label="Revenue today" delay={0} color="#86efac"
            value={d ? (d.payments.connected ? inr(k!.revenueToday) : "—") : null}
            sub={d ? (d.payments.connected ? (change != null ? <><span className={change >= 0 ? "bx-gr" : "bx-rd"}>{change >= 0 ? "▲" : "▼"} {Math.abs(change)}%</span> vs yesterday</> : "Razorpay") : <Link href="/dashboard/payments" className="bx-am">Connect Razorpay →</Link>) : null}
            graph={d?.payments.series.length ? <Spark values={d.payments.series.map((s) => s.amount)} color="#86efac" /> : null} />
          <Kpi label="Pipeline value" delay={.05} color="#eaf6ff" value={d ? inr(k!.pipelineValue, true) : null} sub={d ? `${k!.openQuotes} open quotation${k!.openQuotes === 1 ? "" : "s"}` : null} />
          <Kpi label="Handled by JARVIS" delay={.1} color="#67e5fd" value={d ? String(k!.handledToday) : null}
            sub={d ? (k!.totalToday ? `replies today · ${handledPct}% alone` : "no messages in the last 24h") : null}
            graph={d && k!.totalToday ? <Ring pct={handledPct} color="#67e5fd" size={58} label={<span className="bx-big" style={{ fontSize: 15 }}>{handledPct}%</span>} /> : null} />
          <Kpi label="Instagram" delay={.15} color="#eaf6ff"
            value={d ? (d.instagram && !("error" in d.instagram) ? compact(d.instagram.followers) : "—") : null}
            sub={d ? (d.instagram && !("error" in d.instagram) ? `followers${d.instagram.username ? ` · @${d.instagram.username}` : ""}` : d.instagram ? <span className="bx-rd">{d.instagram.error.slice(0, 60)}</span> : "Instagram isn't connected") : null} />
        </div>

        <div className="bx-grid bx-r3" style={{ gridTemplateColumns: "minmax(0,2fr) minmax(0,1fr) minmax(0,1fr)" }}>
          <Holo delay={.2}><Pipeline p={d?.pipeline} quotes={d?.quotations ?? []} /></Holo>
          <Holo delay={.25}><Websites list={d?.websites} /></Holo>
          <Holo delay={.3}><Quotes list={d?.quotations} /></Holo>
        </div>

        <div className="bx-grid bx-r3" style={{ gridTemplateColumns: "repeat(3,minmax(0,1fr))" }}>
          <Holo delay={.35}><Inbox d={d} /></Holo>
          <Holo delay={.4}><Razor d={d} /></Holo>
          <Holo delay={.45}><Insta d={d} /></Holo>
        </div>

        <CommandBar placeholder="Tell JARVIS… “make a quote for the bakery's app” · “how did my reel do?”" />
      </div>
    </Backdrop>
  );
}

const compact = (n: number) => (n >= 10_000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k` : n.toLocaleString("en-IN"));

function Kpi({ label, value, sub, graph, color, delay }: { label: string; value: string | null; sub: React.ReactNode; graph?: React.ReactNode; color: string; delay: number }) {
  return (
    <Holo delay={delay} style={{ minHeight: 104 }}>
      <div className="bx-sp" style={{ alignItems: "flex-start", height: "100%" }}>
        <div style={{ minWidth: 0 }}>
          <span className="bx-lbl">{label}</span>
          {value == null ? <div style={{ marginTop: 10 }}><Skeleton h={30} w={120} /></div> : <div className="bx-big bx-glow" style={{ fontSize: 36, lineHeight: 1.1, marginTop: 6, color }}>{value}</div>}
          <div className="bx-dim" style={{ fontSize: 12 }}>{sub}</div>
        </div>
        {graph && <div style={{ alignSelf: "flex-end", flex: "none" }}>{graph}</div>}
      </div>
    </Holo>
  );
}

function Pipeline({ p, quotes }: { p?: Overview["pipeline"]; quotes: Overview["quotations"] }) {
  const reduced = useReducedMotion();
  const stages = [["LEADS", p?.leads, "#67e5fd", 60], ["QUOTED", p?.quoted, "#a5b4fc", 230], ["ACCEPTED", p?.accepted, "#c4b5fd", 400], ["PAID", p?.paid, "#86efac", 570]] as const;
  const paths: React.ReactNode[] = [];
  for (let i = 0; i < 3; i++) {
    const x1 = stages[i][3] + 54, x2 = stages[i + 1][3] - 6;
    [-18, 0, 18].forEach((dy, k) => {
      const d = `M${x1} ${120 + dy} C ${x1 + 55} ${120 + dy}, ${x2 - 55} ${120 + dy * 0.4}, ${x2} 120`;
      paths.push(<path key={`p${i}${k}`} d={d} fill="none" stroke="url(#bx-pf)" strokeWidth={1.4} opacity={.55} />);
      if (!reduced && p) for (let j = 0; j < 2; j++) paths.push(<circle key={`c${i}${k}${j}`} r={2.6} fill={stages[i + 1][2]} style={{ filter: `drop-shadow(0 0 5px ${stages[i + 1][2]})` }}><animateMotion dur={`${1.8 + k * 0.4}s`} begin={`${j * 0.9 + k * 0.3 + i * 0.2}s`} repeatCount="indefinite" path={d} /></circle>);
    });
  }
  const top = quotes.filter((q) => q.status === "draft" || q.status === "sent" || q.status === "accepted").slice(0, 3);
  return (
    <>
      <div className="bx-sp"><span className="bx-lbl bx-cy">Sales pipeline · last 30 days</span><span className="bx-dim" style={{ fontSize: 12 }}>Darwin → Rubin → Razorpay</span></div>
      <svg viewBox="0 0 660 200" style={{ width: "100%", height: 196, marginTop: 4 }} role="img" aria-label={p ? `${p.leads} leads, ${p.quoted} quoted, ${p.accepted} accepted, ${p.paid} paid` : "Loading pipeline"}>
        <defs><linearGradient id="bx-pf" x1="0" x2="1"><stop offset="0" stopColor="#67e5fd" stopOpacity=".1" /><stop offset=".5" stopColor="#a5b4fc" stopOpacity=".7" /><stop offset="1" stopColor="#86efac" stopOpacity=".2" /></linearGradient></defs>
        {paths}
        {stages.map(([l, n, c, x], i) => (
          <g key={l}>
            <circle cx={x + 24} cy={120} r={34} fill="rgba(3,10,22,.9)" stroke={c} strokeWidth={1.5} style={{ filter: `drop-shadow(0 0 10px ${c})` }} />
            <circle cx={x + 24} cy={120} r={42} fill="none" stroke={c} strokeOpacity={.3} strokeDasharray="4 6">
              {!reduced && <animateTransform attributeName="transform" type="rotate" from={`0 ${x + 24} 120`} to={`360 ${x + 24} 120`} dur={`${10 + i * 3}s`} repeatCount="indefinite" />}
            </circle>
            <text x={x + 24} y={128} textAnchor="middle" fill="#fff" fontFamily="Barlow Condensed" fontSize={24}>{n ?? "·"}</text>
            <text x={x + 24} y={182} textAnchor="middle" fill={c} fontFamily="Barlow Condensed" fontSize={12} letterSpacing={3}>{l}</text>
          </g>
        ))}
      </svg>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 10, marginTop: 2 }}>
        {top.length ? top.map((q) => {
          const [kind, txt] = QUOTE_CHIP[q.status] ?? ["", q.status];
          return (
            <div key={q.id} style={{ padding: "9px 12px", borderRadius: 10, background: "rgba(255,255,255,.035)", border: "1px solid rgba(103,229,253,.12)", minWidth: 0 }}>
              <div className="bx-sp" style={{ fontSize: 13 }}><span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{q.client}</span><span className="bx-big" style={{ fontSize: 16 }}>{inr(q.total, true)}</span></div>
              <div style={{ marginTop: 4 }}><Chip kind={kind}>{txt}</Chip></div>
            </div>
          );
        }) : p ? <span className="bx-dim" style={{ gridColumn: "1/-1", fontSize: 13 }}>No open deals yet — ask RUBIN for a quotation or let DARWIN find leads.</span> : null}
      </div>
    </>
  );
}

function Websites({ list }: { list?: Overview["websites"] }) {
  const w = list?.[0];
  const live = w && ["designing", "coding", "running", "testing", "refining", "planning", "understanding"].includes(w.state);
  return (
    <>
      <div className="bx-sp"><span className="bx-lbl bx-vi">Website · Aston</span>{live && <Chip kind="vi" dot="c">Building</Chip>}</div>
      {!list ? <div style={{ marginTop: 12 }}><Skeleton h={80} /></div> : !w ? (
        <Empty title="No website projects yet" action={<Link href="/dashboard/aston" className="bx-btn sm ghost">Open ASTON</Link>}>Ask JARVIS “build a website for …” and ASTON shows its progress here.</Empty>
      ) : (
        <>
          <div style={{ fontSize: 17, fontWeight: 600, marginTop: 8 }}>{w.name}</div>
          <div className="bx-dim" style={{ fontSize: 12 }}>{w.client ? `${w.client} · ` : ""}{w.state}{w.note ? ` · ${w.note.slice(0, 60)}` : ""}</div>
          <div style={{ display: "flex", gap: 12, marginTop: 10 }}>
            <div style={{ flex: 1, fontFamily: "ui-monospace,Menlo,monospace", fontSize: 10.5, lineHeight: 1.7, padding: "8px 10px", borderRadius: 8, background: "rgba(0,0,0,.35)", border: "1px solid rgba(196,181,253,.18)", minWidth: 0, overflow: "hidden" }}>
              <div><span className="bx-vi">&lt;section </span><span className="bx-cy">class=&quot;hero&quot;</span>&gt;</div>
              <div>&nbsp;&nbsp;<span className="bx-vi">&lt;h1&gt;</span>{w.name}<span className="bx-vi">&lt;/h1&gt;</span></div>
              <div><span className="bx-vi">&lt;/section&gt;</span>{live && <span style={{ borderRight: "2px solid #67e5fd", animation: "bx-blink .8s step-end infinite", marginLeft: 2 }} />}</div>
            </div>
            <div style={{ width: 104, height: 84, borderRadius: 8, overflow: "hidden", position: "relative", border: "1px solid rgba(196,181,253,.3)", background: "#0a0f1c", flex: "none" }} aria-hidden>
              <div style={{ height: 9, background: "#111a2c" }} /><div style={{ margin: 6, height: 28, borderRadius: 4, background: gradFor(w.name) }} />
              <div style={{ margin: "0 6px", display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 3 }}>{[0, 1, 2].map((i) => <div key={i} style={{ height: 18, borderRadius: 3, background: "rgba(255,255,255,.09)" }} />)}</div>
              {live && <div style={{ position: "absolute", left: 0, right: 0, top: 0, height: 24, background: "linear-gradient(180deg,transparent,rgba(196,181,253,.35),transparent)", animation: "bx-scanv 2.6s linear infinite" }} />}
            </div>
          </div>
          {w.progress != null && <div className="bx-bar" style={{ marginTop: 12 }}><span style={{ width: `${Math.round(w.progress * 100)}%`, background: "linear-gradient(90deg,#818cf8,#c4b5fd,#67e5fd)", boxShadow: "0 0 10px #a5b4fc" }} /></div>}
          <div style={{ marginTop: 8 }}>
            {w.tasks.map((t, i) => <div key={i} className="bx-line" style={{ padding: "6px 0", fontSize: 12.5 }}><span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.title}</span><Chip kind={t.status === "done" ? "ok" : t.status === "failed" ? "bad" : "ai"}>{t.status || "queued"}</Chip></div>)}
          </div>
          <Link href={`/dashboard/aston`} className="bx-dim" style={{ fontSize: 12, marginTop: "auto", paddingTop: 6 }}>Open ASTON →</Link>
        </>
      )}
    </>
  );
}

function Quotes({ list }: { list?: Overview["quotations"] }) {
  return (
    <>
      <div className="bx-sp"><span className="bx-lbl bx-cy">Quotations · Rubin</span><Link href="/dashboard/robin" className="bx-btn pri sm">+ New</Link></div>
      {!list ? <div style={{ marginTop: 12, display: "grid", gap: 10 }}><Skeleton /><Skeleton /><Skeleton /></div> : !list.length ? (
        <Empty title="No quotations yet">Tell JARVIS “make a quote for …” — RUBIN prices it from your services.</Empty>
      ) : (
        <div style={{ marginTop: 6 }}>
          {list.slice(0, 4).map((q) => {
            const [kind, txt] = QUOTE_CHIP[q.status] ?? ["", q.status];
            return (
              <div key={q.id} className="bx-line" style={{ alignItems: "flex-start" }}>
                <span className="bx-av" style={{ width: 30, height: 30, fontSize: 12, background: gradFor(q.client) }}>{initial(q.client)}</span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: "block", fontSize: 13.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{q.client}</span>
                  <span className="bx-dim" style={{ fontSize: 11.5 }}>{q.number} · {ago(q.updatedAt)}</span>
                  <span style={{ display: "block", marginTop: 4 }}><Chip kind={kind}>{txt}</Chip></span>
                </span>
                <span className="bx-big" style={{ fontSize: 16 }}>{inr(q.total, true)}</span>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

function Inbox({ d }: { d: Overview | null }) {
  const replied = d?.feed.filter((f) => f.status === "auto_sent" || f.status === "sent").length ?? 0;
  return (
    <>
      <div className="bx-sp"><span className="bx-lbl bx-cy">Inbox + DMs · autopilot</span><Wave n={10} h={16} /></div>
      {!d ? <div style={{ marginTop: 12 }}><Skeleton h={120} /></div> : !d.feed.length ? (
        <Empty title={d.gmailConnected ? "Nothing handled yet" : "Gmail isn't connected"} action={<Link href={d.gmailConnected ? "/dashboard/conversations" : "/dashboard/settings"} className="bx-btn sm ghost">{d.gmailConnected ? "Set up autopilot" : "Connect Google"}</Link>}>
          {d.gmailConnected ? "Turn the autopilot on in Conversations — JARVIS answers routine mail and DMs and holds the rest for you." : "Connect Google in Settings → Integrations so JARVIS can read and answer your email."}
        </Empty>
      ) : (
        <>
          <div style={{ display: "flex", gap: 20, margin: "8px 0 6px" }}>
            <span><span className="bx-big bx-glow bx-cy" style={{ fontSize: 30 }}>{replied}</span> <span className="bx-dim" style={{ fontSize: 12 }}>replied</span></span>
            <span><span className="bx-big bx-am" style={{ fontSize: 30 }}>{d.kpis.waiting}</span> <span className="bx-dim" style={{ fontSize: 12 }}>need you</span></span>
          </div>
          <div className="bx-scroll" style={{ maxHeight: 150 }}>
            {d.feed.slice(0, 8).map((f, i) => (
              <Link key={f.id} href="/dashboard/conversations" style={{ display: "flex", alignItems: "center", gap: 10, height: 34, fontSize: 13, animation: `bx-feed .5s ease-out ${i * 0.06}s both` }}>
                <span className="bx-cy" style={{ width: 24, height: 24, borderRadius: 7, border: "1px solid rgba(103,229,253,.3)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10, flex: "none" }}>{f.channel === "instagram" ? "IG" : f.channel === "payout" ? "₹" : "✉"}</span>
                <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}><b style={{ fontWeight: 600 }}>{f.who}</b> <span className="bx-dim">· {f.text}</span></span>
                <Chip kind={f.status === "pending" || f.status === "failed" ? "wait" : f.status === "rejected" ? "" : "ok"}>{f.status === "pending" ? "You" : f.status === "failed" ? "Retry" : f.status === "rejected" ? "Skipped" : "Auto"}</Chip>
              </Link>
            ))}
          </div>
        </>
      )}
    </>
  );
}

function Razor({ d }: { d: Overview | null }) {
  const p = d?.payments;
  return (
    <>
      <div className="bx-sp"><span className="bx-lbl bx-gr">Razorpay · today</span>{p?.connected && !p.error && <Chip kind="ok" dot="g">{p.mode === "test" ? "Test mode" : "Live"}</Chip>}</div>
      {!p ? <div style={{ marginTop: 12 }}><Skeleton h={120} /></div> : !p.connected ? (
        <Empty title="Razorpay isn't connected" action={<Link href="/dashboard/payments" className="bx-btn sm ghost">How to connect</Link>}>Add your Razorpay keys on this PC and payments show up here live.</Empty>
      ) : p.error ? <Empty title="Razorpay didn't answer">{p.error}</Empty> : (
        <>
          <div style={{ display: "flex", alignItems: "baseline", gap: 10, marginTop: 6 }}><span className="bx-big bx-glow bx-gr" style={{ fontSize: 40 }}>{inr(p.today)}</span><span className="bx-dim" style={{ fontSize: 12 }}>{p.count30 ?? 0} payments in 30 days</span></div>
          <div style={{ marginTop: 4 }}>{p.series.length > 1 && <Spark values={p.series.map((s) => s.amount)} color="#86efac" w={380} h={100} smooth />}</div>
          <div className="bx-line" style={{ fontSize: 13, marginTop: "auto" }}><span style={{ flex: 1 }}>Owed to you (unpaid links)</span><span className="bx-big bx-am" style={{ fontSize: 17 }}>{inr(p.owed)}</span></div>
        </>
      )}
    </>
  );
}

function Insta({ d }: { d: Overview | null }) {
  const ig = d?.instagram;
  return (
    <>
      <div className="bx-sp"><span className="bx-lbl bx-vi">Instagram · EV</span>{ig && !("error" in ig) && ig.username && <span className="bx-dim" style={{ fontSize: 12 }}>@{ig.username}</span>}</div>
      {!d ? <div style={{ marginTop: 12 }}><Skeleton h={120} /></div> : !ig ? (
        <Empty title="Instagram isn't connected" action={<Link href="/dashboard/chat/ev" className="bx-btn sm ghost">Open EV</Link>}>Connect Instagram for EV and your reach and top posts appear here.</Empty>
      ) : "error" in ig ? <Empty title="Instagram didn't answer">{ig.error}</Empty> : (
        <>
          <div style={{ display: "flex", alignItems: "center", gap: 16, marginTop: 10 }}>
            <Ring pct={Math.min(100, (ig.engagement ?? 0) * 10)} color="#c4b5fd" size={112} stroke={9} label={<><span className="bx-big" style={{ fontSize: 26 }}>{ig.engagement != null ? `${ig.engagement.toFixed(1)}%` : "—"}</span><span className="bx-dim" style={{ fontSize: 9.5, letterSpacing: ".15em" }}>ENGAGEMENT</span></>} />
            <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
              {[["Followers", ig.followers.toLocaleString("en-IN"), "#c4b5fd"], ["Posts", ig.posts.toLocaleString("en-IN"), "#67e5fd"]].map(([a, b, c]) => (
                <div key={a}><div className="bx-sp" style={{ fontSize: 12.5 }}><span className="bx-dim">{a}</span><span>{b}</span></div><div className="bx-bar" style={{ height: 4, marginTop: 4 }}><span style={{ width: "70%", background: `linear-gradient(90deg,#818cf8,${c})`, boxShadow: `0 0 8px ${c}` }} /></div></div>
              ))}
              <span className="bx-dim" style={{ fontSize: 11 }}>engagement = likes + comments per post ÷ followers (last 9 posts)</span>
            </div>
          </div>
          {ig.top && (
            <a href={ig.top.url ?? "#"} target="_blank" rel="noreferrer" className="bx-line" style={{ fontSize: 13, marginTop: "auto" }}>
              <span style={{ width: 34, height: 34, borderRadius: 7, background: "linear-gradient(135deg,#f59e0b,#ec4899,#8b5cf6)", flex: "none" }} aria-hidden />
              <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>Top post · “{ig.top.caption || "untitled"}”</span>
              <span className="bx-big" style={{ fontSize: 16 }}>{(ig.top.likes + ig.top.comments).toLocaleString("en-IN")}</span>
            </a>
          )}
        </>
      )}
    </>
  );
}
