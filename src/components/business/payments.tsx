"use client";

import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { Backdrop, Chip, Empty, Holo, Ring, Skeleton, Toast, ago, api, clock, gradFor, initial, inr, useReducedMotion } from "./ui";

interface Item { id: string; channel: string; status: string; counterpart: string; incoming: string; amount: number | null; reason: string | null; error: string | null; createdAt: string; meta: { fundAccountId?: string | null } | null }
interface Pay {
  connected: boolean; mode: "live" | "test"; error?: string;
  summary?: { today: number; yesterday: number; last30: number; prev30: number; count30: number; avgPerDay: number; series: { date: string; amount: number }[]; methods: { method: string; amount: number; share: number }[] };
  links?: { id: string; url: string; amount: number; paid: number; status: string; name: string; description: string; at: number }[];
  owed?: number; settled?: number;
  recent?: { id: string; amount: number; method: string | null; status: string; who: string; at: number }[];
  payouts: Item[];
  live: { id: string; entityId: string; event: string; amount: number; method: string | null; email: string | null; contact: string | null; at: string }[];
}

const LINK_CHIP: Record<string, ["ok" | "wait" | "ai" | "bad" | "", string]> = { paid: ["ok", "Paid"], created: ["wait", "Sent · unpaid"], partially_paid: ["ai", "Part paid"], expired: ["", "Expired"], cancelled: ["bad", "Cancelled"] };

export function PaymentsPage() {
  const [d, setD] = useState<Pay | null>(null);
  const [toast, setToast] = useState<{ m: string; bad?: boolean } | null>(null);
  const [showNew, setShowNew] = useState(false);
  const load = useCallback(async () => { const r = await api<Pay>("/api/payments"); if (r.ok) setD(r.data); else setToast({ m: r.error, bad: true }); }, []);
  useEffect(() => { void load(); const t = setInterval(() => { if (!document.hidden) void load(); }, 45_000); return () => clearInterval(t); }, [load]);
  const s = d?.summary;
  const growth = s && s.prev30 ? Math.round(((s.last30 - s.prev30) / s.prev30) * 100) : null;
  const latest = d?.live?.[0];

  return (
    <Backdrop tint={["#065f46", "#0369a1", "#155e75"]}>
      <div className="bx-wrap">
        <div className="bx-head">
          <h1 className="bx-title">PAYMENTS</h1>
          {d && (d.connected ? <Chip kind={d.error ? "bad" : "ok"} dot={d.error ? undefined : "g"}>{d.error ? "Razorpay error" : `Razorpay · ${d.mode === "test" ? "test mode" : "live"}`}</Chip> : <Chip kind="wait">Razorpay not connected</Chip>)}
          <span style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
            <button type="button" className="bx-btn pri" disabled={!d?.connected} onClick={() => setShowNew((v) => !v)}>+ Payment link</button>
            <a className="bx-btn ghost" href="https://dashboard.razorpay.com/app/invoices" target="_blank" rel="noreferrer">Invoices ↗</a>
          </span>
        </div>

        {showNew && <NewLink onDone={(m, bad) => { setToast({ m, bad }); if (!bad) { setShowNew(false); void load(); } }} />}

        {d && !d.connected ? <ConnectCard /> : (
          <>
            <div className="bx-grid bx-r2" style={{ gridTemplateColumns: "minmax(0,1.6fr) minmax(0,1fr)" }}>
              <Holo delay={0} style={{ minHeight: 316 }}>
                <div className="bx-sp" style={{ alignItems: "flex-start", flexWrap: "wrap" }}>
                  <div><span className="bx-lbl bx-gr">Received · last 30 days</span>
                    <div style={{ display: "flex", alignItems: "baseline", gap: 12, marginTop: 4, flexWrap: "wrap" }}>
                      {s ? <span className="bx-big bx-glow" style={{ fontSize: 52, lineHeight: 1 }}>{inr(s.last30)}</span> : <Skeleton h={46} w={220} />}
                      {growth != null && <Chip kind={growth >= 0 ? "ok" : "bad"}>{growth >= 0 ? "▲" : "▼"} {Math.abs(growth)}% vs last month</Chip>}
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 18 }}>
                    {[["Today", s?.today, "#86efac"], ["Avg / day", s?.avgPerDay, "#eaf6ff"], ["Owed to you", d?.owed, "#fcd34d"]].map(([a, b, c]) => (
                      <div key={a as string} style={{ textAlign: "right" }}><div className="bx-lbl" style={{ fontSize: 10 }}>{a as string}</div><div className="bx-big" style={{ fontSize: 22, color: c as string }}>{inr(b as number | undefined)}</div></div>
                    ))}
                  </div>
                </div>
                {d?.error ? <Empty title="Razorpay didn't answer">{d.error}</Empty> : s ? <HeroChart series={s.series} /> : <div style={{ marginTop: 16 }}><Skeleton h={200} /></div>}
              </Holo>
              <Holo delay={.1}><MoneyFlow methods={s?.methods ?? []} total={s?.last30 ?? 0} settled={d?.settled ?? 0} ready={!!s} /></Holo>
            </div>

            <div className="bx-grid bx-r2" style={{ gridTemplateColumns: "minmax(0,1.6fr) minmax(0,1fr)" }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}>
                <Holo delay={.2}>
                  <div className="bx-sp" style={{ flexWrap: "wrap" }}>
                    <span className="bx-lbl bx-cy">Payment links</span>
                    {latest && <span style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, height: 28, padding: "0 12px", borderRadius: 999, background: "rgba(134,239,172,.08)", border: "1px solid rgba(134,239,172,.3)" }}><span className="bx-dot g" /><span className="bx-gr">{inr(latest.amount)} received{latest.method ? ` · ${latest.method.toUpperCase()}` : ""}{latest.email || latest.contact ? ` · ${latest.email ?? latest.contact}` : ""} · {ago(latest.at)}</span></span>}
                  </div>
                  <div style={{ marginTop: 6 }}>
                    {!d ? <Skeleton h={160} /> : !d.links?.length ? <Empty title="No payment links yet">Press “+ Payment link”, or tell JARVIS “send Sweet Crumbs a payment link for ₹9,250”.</Empty> : d.links.slice(0, 6).map((l, i) => {
                      const [k, t] = LINK_CHIP[l.status] ?? ["", l.status];
                      const fresh = l.status === "paid" && Date.now() - l.at < 3600_000;
                      return (
                        <div key={l.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: 10, borderRadius: 10, borderTop: i ? "1px solid rgba(103,229,253,.07)" : 0, animation: fresh ? "bx-flash 2.5s ease-out infinite" : undefined }}>
                          <span className="bx-av" style={{ width: 32, height: 32, fontSize: 13, background: gradFor(l.name) }}>{initial(l.name)}</span>
                          <span style={{ flex: 1.3, minWidth: 0 }}><span style={{ display: "block", fontSize: 14, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{l.name}</span><span className="bx-dim" style={{ fontSize: 12, display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{l.description || "—"}</span></span>
                          <span className="bx-big" style={{ flex: .6, fontSize: 18 }}>{inr(l.amount)}</span>
                          <span style={{ flex: 1 }}><Chip kind={k}>{t}</Chip></span>
                          <span style={{ flex: .8 }}><span className="bx-bar" style={{ height: 4, display: "block" }}><span style={{ width: `${l.amount ? Math.round((l.paid / l.amount) * 100) : 0}%`, background: "linear-gradient(90deg,#22d3ee,#86efac)" }} /></span></span>
                          <a href={l.url} target="_blank" rel="noreferrer" className="bx-dim" style={{ flex: .4, textAlign: "right", fontSize: 12 }} aria-label={`Open payment link for ${l.name}`}>{ago(l.at)} ↗</a>
                        </div>
                      );
                    })}
                  </div>
                </Holo>
                <Holo delay={.3}>
                  <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
                    <Ring pct={s && s.prev30 ? Math.min(100, (s.last30 / Math.max(s.prev30 * 1.15, 1)) * 100) : 0} color="#86efac" size={84} stroke={8} label={<span className="bx-big" style={{ fontSize: 18 }}>{s && s.prev30 ? `${Math.round((s.last30 / (s.prev30 * 1.15)) * 100)}%` : "—"}</span>} />
                    <div style={{ flex: 1, minWidth: 200 }}>
                      <span className="bx-lbl bx-gr">This month vs goal (+15% on last month)</span>
                      <div className="bx-big" style={{ fontSize: 24, marginTop: 2 }}>{inr(s?.last30, true)} <span className="bx-dim" style={{ fontSize: 16 }}>/ {s && s.prev30 ? inr(s.prev30 * 1.15, true) : "—"}</span></div>
                    </div>
                    <div style={{ minWidth: 220 }}>
                      <span className="bx-lbl">Latest payments</span>
                      {(d?.recent ?? []).slice(0, 3).map((p) => <div key={p.id} className="bx-sp" style={{ fontSize: 12.5, marginTop: 4 }}><span className="bx-dim" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.who} · {clock(p.at)}</span><span className={p.status === "captured" ? "bx-gr" : p.status === "failed" ? "bx-rd" : ""}>{inr(p.amount)}</span></div>)}
                      {d && !d.recent?.length && <div className="bx-dim" style={{ fontSize: 12.5, marginTop: 4 }}>No payments yet.</div>}
                    </div>
                  </div>
                </Holo>
              </div>
              <Payouts items={d?.payouts} onChanged={(m, bad) => { setToast({ m, bad }); void load(); }} />
            </div>
          </>
        )}
      </div>
      <Toast msg={toast?.m ?? null} bad={toast?.bad} onDone={() => setToast(null)} />
    </Backdrop>
  );
}

function ConnectCard() {
  return (
    <Holo>
      <span className="bx-lbl bx-gr">Connect Razorpay</span>
      <div style={{ fontSize: 20, fontWeight: 600, marginTop: 8 }}>Payments appear here as soon as JARVIS has your Razorpay keys.</div>
      <ol className="bx-dim" style={{ fontSize: 14, lineHeight: 1.9, margin: "10px 0 0 18px", padding: 0 }}>
        <li>Razorpay Dashboard → Account &amp; Settings → API Keys → generate a <b>test</b> key first.</li>
        <li>On this PC: <code>npm run set-key -- RAZORPAY_KEY_ID rzp_test_…</code></li>
        <li><code>npm run set-key -- RAZORPAY_KEY_SECRET …</code> then restart JARVIS.</li>
        <li>For live updates: Razorpay → Webhooks → URL <code>/api/webhooks/razorpay</code> on your public JARVIS address, with a secret saved as <code>RAZORPAY_WEBHOOK_SECRET</code>.</li>
      </ol>
      <p className="bx-dim" style={{ fontSize: 12.5, marginTop: 12 }}>🔒 Paying anyone always needs your OK.</p>
    </Holo>
  );
}

function HeroChart({ series }: { series: { date: string; amount: number }[] }) {
  const id = useId().replace(/:/g, "");
  const reduced = useReducedMotion();
  const W = 760, H = 190;
  const { d, P, max } = useMemo(() => {
    const max = Math.max(1, ...series.map((s) => s.amount));
    const P = series.map((s, i) => [(i * W) / Math.max(1, series.length - 1), H - 8 - (s.amount / max) * (H - 30)] as const);
    let d = `M${P[0][0].toFixed(1)} ${P[0][1].toFixed(1)}`;
    for (let i = 1; i < P.length; i++) { const mx = (P[i - 1][0] + P[i][0]) / 2; d += ` C ${mx.toFixed(1)} ${P[i - 1][1].toFixed(1)}, ${mx.toFixed(1)} ${P[i][1].toFixed(1)}, ${P[i][0].toFixed(1)} ${P[i][1].toFixed(1)}`; }
    return { d, P, max };
  }, [series]);
  const last = P[P.length - 1], today = series[series.length - 1];
  const fmt = (k: string) => new Date(`${k}T12:00:00`).toLocaleDateString([], { day: "numeric", month: "short" });
  return (
    <svg viewBox={`0 0 ${W} ${H + 20}`} style={{ width: "100%", height: 218, marginTop: 8, overflow: "visible" }} role="img" aria-label={`Payments per day for the last 30 days; today ${inr(today.amount)}, best day ${inr(max)}`}>
      <defs>
        <linearGradient id={`pa${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#34d399" stopOpacity=".55" /><stop offset=".6" stopColor="#22d3ee" stopOpacity=".12" /><stop offset="1" stopColor="#22d3ee" stopOpacity="0" /></linearGradient>
        <linearGradient id={`pl${id}`} x1="0" x2="1"><stop offset="0" stopColor="#22d3ee" /><stop offset=".7" stopColor="#67e5fd" /><stop offset="1" stopColor="#86efac" /></linearGradient>
      </defs>
      {[40, 85, 130, 175].map((y) => <line key={y} x1={0} x2={W} y1={y} y2={y} stroke="rgba(255,255,255,.05)" strokeDasharray="3 5" />)}
      {series.map((s, i) => { const h = (s.amount / max) * (H - 30) * 0.35; return <rect key={s.date} x={P[i][0] - 5} y={H - h} width={10} height={h} rx={2} fill="rgba(103,229,253,.14)" style={{ transformOrigin: "bottom", transformBox: "fill-box", animation: `bx-up .8s ease-out ${i * 0.02}s both` }} />; })}
      <path d={`${d} L${W} ${H} L0 ${H} Z`} fill={`url(#pa${id})`} style={{ animation: "bx-fade 1.5s ease both" }} />
      <path d={d} fill="none" stroke={`url(#pl${id})`} strokeWidth={2.6} strokeDasharray={1600} style={{ animation: "bx-draw 2.6s ease-out both", filter: "drop-shadow(0 0 8px #22d3ee)" }} />
      {!reduced && <circle r={5} fill="#fff" style={{ filter: "drop-shadow(0 0 10px #34d399)" }}><animateMotion dur="7s" repeatCount="indefinite" path={d} /></circle>}
      <circle cx={last[0]} cy={last[1]} r={6} fill="#86efac" />
      {!reduced && <circle cx={last[0]} cy={last[1]} r={6} fill="none" stroke="#86efac"><animate attributeName="r" from="6" to="22" dur="1.6s" repeatCount="indefinite" /><animate attributeName="opacity" from="1" to="0" dur="1.6s" repeatCount="indefinite" /></circle>}
      <g transform={`translate(${Math.max(0, last[0] - 148)},${Math.max(0, Math.min(H - 44, last[1] - 12))})`}>
        <rect width={128} height={40} rx={8} fill="rgba(3,12,24,.9)" stroke="rgba(134,239,172,.5)" />
        <text x={12} y={17} fill="rgba(234,246,255,.6)" fontFamily="Barlow Condensed" fontSize={11} letterSpacing={2}>TODAY</text>
        <text x={12} y={33} fill="#86efac" fontFamily="Barlow Condensed" fontSize={17}>{inr(today.amount)}</text>
      </g>
      {[0, 7, 14, 21, series.length - 1].map((i) => <text key={i} x={P[i][0]} y={H + 16} fill="rgba(234,246,255,.35)" fontFamily="Barlow Condensed" fontSize={11} textAnchor={i === 0 ? "start" : i === series.length - 1 ? "end" : "middle"}>{i === series.length - 1 ? "Today" : fmt(series[i].date)}</text>)}
    </svg>
  );
}

function MoneyFlow({ methods, total, settled, ready }: { methods: { method: string; amount: number; share: number }[]; total: number; settled: number; ready: boolean }) {
  const reduced = useReducedMotion();
  const COLORS = ["#67e5fd", "#a5b4fc", "#c4b5fd", "#f0abfc"];
  const src = methods.slice(0, 3);
  const ys = src.length === 1 ? [140] : src.length === 2 ? [90, 190] : [52, 122, 192];
  const p2 = "M380 140 C 420 140, 420 140, 452 140";
  return (
    <>
      <div className="bx-sp"><span className="bx-lbl bx-cy">Money flow · 30 days</span><span className="bx-dim" style={{ fontSize: 12 }}>settles to your bank</span></div>
      {!ready ? <div style={{ marginTop: 12 }}><Skeleton h={220} /></div> : !src.length ? <Empty title="No payments in the last 30 days">When clients pay, you'll see UPI / cards / netbanking flow into your bank here.</Empty> : (
        <svg viewBox="0 0 500 250" style={{ width: "100%", height: 236, marginTop: 6 }} role="img" aria-label={src.map((m) => `${m.method} ${Math.round(m.share * 100)}%`).join(", ") + `; ${inr(settled)} settled`}>
          {src.map((m, i) => {
            const y = ys[i], c = COLORS[i], p = `M110 ${y} C 210 ${y}, 220 140, 300 140`;
            return (
              <g key={m.method}>
                <path d={p} fill="none" stroke={c} strokeOpacity={.22} strokeWidth={Math.max(3, Math.round(m.share * 20))} strokeLinecap="round" />
                <path d={p} fill="none" stroke={c} strokeWidth={1.4} strokeDasharray="6 10" />
                {!reduced && [0, 1, 2].map((j) => <circle key={j} r={3} fill={c} style={{ filter: `drop-shadow(0 0 6px ${c})` }}><animateMotion dur="2.4s" begin={`${j * 0.8}s`} repeatCount="indefinite" path={p} /></circle>)}
                <rect x={8} y={y - 20} width={100} height={40} rx={10} fill="rgba(3,12,24,.85)" stroke={c} strokeOpacity={.5} />
                <text x={20} y={y - 3} fill="#eaf6ff" fontFamily="Barlow" fontSize={13}>{m.method}</text>
                <text x={20} y={y + 13} fill={c} fontFamily="Barlow Condensed" fontSize={13}>{Math.round(m.share * 100)}% · {inr(m.amount, true)}</text>
              </g>
            );
          })}
          <path d={p2} fill="none" stroke="#86efac" strokeOpacity={.3} strokeWidth={16} strokeLinecap="round" />
          {!reduced && [0, 1, 2].map((j) => <circle key={j} r={3.4} fill="#86efac" style={{ filter: "drop-shadow(0 0 6px #4ade80)" }}><animateMotion dur="1.2s" begin={`${j * 0.4}s`} repeatCount="indefinite" path={p2} /></circle>)}
          <circle cx={340} cy={140} r={38} fill="rgba(3,12,24,.95)" stroke="#67e5fd" strokeWidth={1.5} style={{ filter: "drop-shadow(0 0 14px #38bdf8)" }} />
          <circle cx={340} cy={140} r={48} fill="none" stroke="#67e5fd" strokeOpacity={.35} strokeDasharray="3 7">{!reduced && <animateTransform attributeName="transform" type="rotate" from="0 340 140" to="360 340 140" dur="12s" repeatCount="indefinite" />}</circle>
          <text x={340} y={137} textAnchor="middle" fill="#eaf6ff" fontFamily="Barlow Condensed" fontSize={13} letterSpacing={1}>RAZORPAY</text>
          <text x={340} y={153} textAnchor="middle" fill="#67e5fd" fontFamily="Barlow Condensed" fontSize={11}>{inr(total, true)}</text>
          <rect x={452} y={112} width={44} height={56} rx={10} fill="rgba(3,24,16,.9)" stroke="#86efac" strokeOpacity={.6} />
          <path d="M462 128h24M462 138h24M462 148h16" stroke="#86efac" strokeWidth={2} strokeLinecap="round" />
          <text x={474} y={190} textAnchor="middle" fill="#86efac" fontFamily="Barlow Condensed" fontSize={12} letterSpacing={2}>YOUR BANK</text>
          <text x={474} y={206} textAnchor="middle" fill="rgba(234,246,255,.55)" fontFamily="Barlow" fontSize={11}>{inr(settled, true)} settled</text>
        </svg>
      )}
    </>
  );
}

function Payouts({ items, onChanged }: { items?: Item[]; onChanged: (m: string, bad?: boolean) => void }) {
  const p = items?.[0];
  const [busy, setBusy] = useState(false);
  const [slid, setSlid] = useState(0);
  const act = async (decision: "approve" | "reject") => {
    if (!p) return;
    setBusy(true);
    const r = await api<{ detail: string }>(`/api/autopilot/${p.id}`, { method: "POST", body: JSON.stringify({ decision }) });
    setBusy(false); setSlid(0);
    onChanged(r.ok ? r.data.detail : r.error, !r.ok);
  };
  return (
    <Holo gold={!!p} delay={.25}>
      <div className="bx-sp"><span className={`bx-lbl ${p ? "bx-am" : ""}`}>Payouts · need your OK</span>{p && <Chip kind="wait" dot="a">{items!.length} waiting</Chip>}</div>
      {!items ? <div style={{ marginTop: 12 }}><Skeleton h={260} /></div> : !p ? (
        <Empty title="Nothing to pay right now">When you ask JARVIS to pay a vendor, the payment waits here for you — it never pays by itself.</Empty>
      ) : (
        <>
          <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 14 }}>
            <span className="bx-av" style={{ width: 46, height: 46, fontSize: 18, background: "linear-gradient(135deg,#fcd34d,#f97316)" }}>{initial(p.counterpart)}</span>
            <div style={{ minWidth: 0 }}><div style={{ fontSize: 16, fontWeight: 600 }}>{p.counterpart}</div><div className="bx-dim" style={{ fontSize: 12 }}>{p.incoming.slice(0, 80)} · {ago(p.createdAt)}</div></div>
          </div>
          <div className="bx-big" style={{ fontSize: 54, marginTop: 10, lineHeight: 1.1, background: "linear-gradient(90deg,#fff7d6,#fcd34d,#fb923c,#fff7d6)", backgroundSize: "200% 100%", WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent", animation: "bx-shimmer 4s linear infinite" }}>{inr(p.amount)}</div>
          <div style={{ marginTop: 8 }}>
            {[["You asked for this payout", true], ["RazorpayX fund account on file", !!p.meta?.fundAccountId], [(p.amount ?? 0) > 10_000 ? "Large amount — check it twice" : "Within everyday amounts", (p.amount ?? 0) <= 10_000]].map(([t, okk], i) => (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13, padding: "5px 0", animation: `bx-rise .5s ease-out ${0.6 + i * 0.15}s both` }}>
                <span style={{ width: 18, height: 18, borderRadius: "50%", background: okk ? "rgba(134,239,172,.15)" : "rgba(252,211,77,.12)", border: `1px solid ${okk ? "#86efac" : "#fcd34d"}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10 }} aria-hidden>{okk ? "✓" : "!"}</span>{t as string}
              </div>
            ))}
          </div>
          {p.error && <div className="bx-rd" style={{ fontSize: 12.5, marginTop: 6 }}>Last try: {p.error}</div>}
          <label style={{ position: "relative", display: "block", marginTop: 18, height: 54, borderRadius: 27, background: "rgba(252,211,77,.07)", border: "1px solid rgba(252,211,77,.4)", overflow: "hidden" }}>
            <span style={{ position: "absolute", inset: 0, background: "linear-gradient(90deg,transparent,rgba(252,211,77,.18),transparent)", backgroundSize: "200% 100%", animation: "bx-shimmer 2.4s linear infinite" }} aria-hidden />
            <span style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, letterSpacing: ".12em", color: "#fde68a", pointerEvents: "none" }}>{busy ? "PAYING…" : "SLIDE TO APPROVE ›››"}</span>
            <input type="range" min={0} max={100} value={slid} disabled={busy} aria-label={`Slide to approve paying ${inr(p.amount)} to ${p.counterpart}`}
              onChange={(e) => setSlid(Number(e.target.value))}
              onPointerUp={() => { if (slid >= 95) void act("approve"); else setSlid(0); }}
              onKeyUp={(e) => { if (e.key === "Enter") void act("approve"); }}
              style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: 0, cursor: "grab", margin: 0 }} />
            <span aria-hidden style={{ position: "absolute", left: `calc(5px + (100% - 54px) * ${slid / 100})`, top: 5, width: 44, height: 44, borderRadius: "50%", background: "linear-gradient(135deg,#fde68a,#f59e0b)", boxShadow: "0 0 22px rgba(252,211,77,.8)", display: "flex", alignItems: "center", justifyContent: "center", pointerEvents: "none", color: "#1a1200", fontWeight: 800 }}>›</span>
          </label>
          <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
            <button type="button" className="bx-btn ghost" style={{ flex: 1 }} disabled={busy} onClick={() => void act("reject")}>Don&apos;t pay</button>
            <a className="bx-btn ghost" style={{ flex: 1 }} href="/dashboard/activity">All approvals</a>
          </div>
          <div className="bx-dim" style={{ fontSize: 11.5, marginTop: 12, lineHeight: 1.5 }}>🔒 Paying anyone always needs your OK. It never pays by itself.</div>
        </>
      )}
    </Holo>
  );
}

function NewLink({ onDone }: { onDone: (m: string, bad?: boolean) => void }) {
  const [f, setF] = useState({ amount: "", description: "", name: "", email: "", contact: "" });
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const body = { amount: Number(f.amount), description: f.description, ...(f.name ? { name: f.name } : {}), ...(f.email ? { email: f.email } : {}), ...(f.contact ? { contact: f.contact } : {}) };
    const r = await api<{ url: string }>("/api/payments/links", { method: "POST", body: JSON.stringify(body) });
    setBusy(false);
    if (r.ok) { void navigator.clipboard?.writeText(r.data.url).catch(() => {}); onDone(`Payment link ready (copied): ${r.data.url}`); }
    else onDone(r.error, true);
  };
  const field = (k: keyof typeof f, label: string, type = "text", req = false) => (
    <label style={{ display: "flex", flexDirection: "column", gap: 4, flex: 1, minWidth: 140 }}><span className="bx-lbl" style={{ fontSize: 10.5 }}>{label}</span>
      <input className="bx-input" type={type} required={req} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} {...(type === "number" ? { min: 1, step: "1" } : {})} /></label>
  );
  return (
    <Holo>
      <form onSubmit={submit} style={{ display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap" }}>
        {field("amount", "Amount ₹", "number", true)}{field("description", "For", "text", true)}{field("name", "Client name")}{field("email", "Email", "email")}{field("contact", "Phone", "tel")}
        <button className="bx-btn pri" disabled={busy}>{busy ? "Creating…" : "Create link"}</button>
      </form>
    </Holo>
  );
}
