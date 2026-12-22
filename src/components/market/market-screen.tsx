"use client";

import { useEffect, useRef, useState } from "react";
import type { Driver, MarketReport as Report } from "@/lib/market/analysis";
import type { MyPosition } from "@/lib/market/report";
import { riskPlan } from "@/lib/market/trading";
import { CandleChart, type Bar } from "./candle-chart";

type MarketReport = Report & { position?: MyPosition | null };

/**
 * The full-screen animated market page (NIFTYBEES by default). Every number is
 * live from the server; the motion is transform/opacity only (no animated blur),
 * so it stays smooth on the laptop. Refreshes itself every minute.
 */

const fmt = (n: number, d = 2) => n.toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d });
const sign = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "");
const pct = (n: number) => `${sign(n)}${Math.abs(n).toFixed(2)}%`;
const crore = (n: number) => `${sign(n)}₹${Math.abs(Math.round(n)).toLocaleString("en-IN")} cr`;

function istTime(ms: number) {
  return new Date(ms).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", day: "numeric", month: "short", hour12: false });
}

function useRollUp(target: number, delay = 350) {
  const [v, setV] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    let raf = 0; let start = 0;
    const a = from.current, b = target;
    const step = (t: number) => {
      if (!start) start = t;
      const k = Math.min(1, (t - start) / 1500), e = 1 - Math.pow(1 - k, 4);
      setV(a + (b - a) * e);
      if (k < 1) raf = requestAnimationFrame(step); else from.current = b;
    };
    const to = setTimeout(() => { raf = requestAnimationFrame(step); }, delay);
    return () => { clearTimeout(to); cancelAnimationFrame(raf); };
  }, [target, delay]);
  return v;
}

function Spark({ d, up }: { d: number[]; up: boolean }) {
  if (d.length < 2) return null;
  const lo = Math.min(...d), hi = Math.max(...d), span = hi - lo || 1;
  const p = d.map((v, i) => `${i ? "L" : "M"}${((i / (d.length - 1)) * 62 + 1).toFixed(1)},${(22 - ((v - lo) / span) * 20).toFixed(1)}`).join(" ");
  return <svg width="64" height="24" aria-hidden><path d={p} fill="none" stroke={up ? "#2bffb0" : "#ff4d6d"} strokeWidth="2" strokeLinejoin="round" /></svg>;
}

function driverValue(d: Driver) {
  if (d.unit === "price") return `${fmt(d.last, d.last >= 1000 ? 0 : 2)} ${d.changePct >= 0 ? "▲" : "▼"} ${pct(d.changePct)}`;
  return pct(d.changePct);
}

export function MarketScreen({ symbol, name, k, initial, error: firstError }: { symbol: string; name: string; k: string | null; initial: MarketReport | null; error: string | null }) {
  const [r, setR] = useState<MarketReport | null>(initial);
  const [error, setError] = useState<string | null>(firstError);

  useEffect(() => {
    const load = async () => {
      try {
        const q = new URLSearchParams({ symbol, ...(k ? { k } : {}) });
        const j = await fetch(`/api/market/report?${q}`, { cache: "no-store" }).then((x) => x.json());
        if (j?.ok && j.data) { setR(j.data); setError(null); }
        else if (!r) setError(j?.error ?? "Couldn't load live prices.");
      } catch { /* keep what's on screen */ }
    };
    if (!initial) void load();
    const iv = setInterval(() => { if (!document.hidden) void load(); }, 30_000); // signal, levels and reasons (the candles refresh on their own)
    return () => clearInterval(iv);
  }, [symbol, k]); // eslint-disable-line react-hooks/exhaustive-deps

  const price = useRollUp(r?.price ?? 0);
  // the risk calculator: your units (prefilled with what you hold) at today's price, JARVIS's stop and target
  const [units, setUnits] = useState<string>(initial?.position?.units ? String(initial.position.units) : "100");
  // entry defaults to JARVIS's buy zone (or today's price when it's already below it)
  const [entry, setEntry] = useState<string>(initial ? String(Math.min(initial.price, initial.signal.buyBelow)) : "");
  // the real chart: candles on the chosen timeframe, refreshed every few seconds (Zerodha) / 30 s (free feed)
  const [tf, setTf] = useState<"1m" | "5m" | "15m" | "1d">("5m");
  const [feed, setFeed] = useState<{ candles: Bar[]; ltp: number | null; source: string; realtime: boolean; note: string } | null>(null);
  const [feedErr, setFeedErr] = useState<string | null>(null);
  useEffect(() => {
    let alive = true, timer: ReturnType<typeof setTimeout> | null = null;
    const pull = async () => {
      try {
        const q = new URLSearchParams({ symbol, tf, ...(k ? { k } : {}) });
        const j = await fetch(`/api/market/candles?${q}`, { cache: "no-store" }).then((x) => x.json());
        if (!alive) return;
        if (j?.ok && j.data) { setFeed(j.data); setFeedErr(null); } else setFeedErr(j?.error ?? "Couldn't load candles.");
        timer = setTimeout(pull, j?.data?.realtime ? 3000 : 30_000);
      } catch { if (alive) timer = setTimeout(pull, 10_000); }
    };
    setFeed(null); void pull();
    return () => { alive = false; if (timer) clearTimeout(timer); };
  }, [symbol, tf, k]);


  if (!r) {
    return (
      <div className="mk"><style dangerouslySetInnerHTML={{ __html: CSS }} />
        <div className="mk-empty glass"><div className="sym">{symbol}</div><p>{error ?? "Pulling live prices…"}</p></div>
      </div>
    );
  }

  const v = r.signal.verdict;
  const vColor = v === "BUY" ? "var(--g)" : v === "SELL" ? "var(--r)" : "var(--a)";
  // the needle: 0 = strong sell … 1 = strong buy, on an arc from 200° to 452° (clockwise from the top)
  const strength = (r.signal.confidence - 50) / 80;
  const pos = Math.max(0.04, Math.min(0.96, v === "BUY" ? 0.62 + strength : v === "SELL" ? 0.38 - strength : r.move === "falling" ? 0.44 : r.move === "rising" ? 0.56 : 0.5));
  const needle = 200 + pos * 252 + 180;
  const up = r.change >= 0;
  const head = r.move === "falling" ? "WHY IT'S FALLING" : r.move === "rising" ? "WHY IT'S RISING" : "WHAT'S MOVING IT";
  const tickerItems = [
    ...(r.flows ? [{ id: "fii", name: "FII flow", value: crore(r.flows.fii), up: r.flows.fii >= 0, spark: [] as number[] }, { id: "dii", name: "DII flow", value: crore(r.flows.dii), up: r.flows.dii >= 0, spark: [] as number[] }] : []),
    ...r.drivers.map((d) => ({ id: d.id, name: d.name, value: driverValue(d), up: d.id === "crude" || d.id === "usdinr" || d.id === "vix" ? d.changePct <= 0 : d.changePct >= 0, spark: d.spark })),
  ];

  return (
    <div className="mk">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div className="wrap">
        <header className="glass hdr">
          <div>
            <div className="lab"><span>JARVIS // MARKET INTELLIGENCE</span></div>
            <div className="sym">{r.symbol}</div>
            <div className="chip"><span className={r.freshness === "live" ? "live" : "live off"} />{r.freshness === "live" ? "LIVE" : "CLOSED"} · {r.name} · {istTime(r.asOf)} IST · <span className="muted">{r.note}</span></div>
          </div>
          <div className="trendbox">
            <div className={`tb tb-${r.trend.label}`}>{r.trend.label.toUpperCase()}</div>
            <div className="muted small">{r.trend.line}</div>
            {r.position && (
              <div className={`mine ${r.position.pnl >= 0 ? "pos" : "neg"}`}>YOU HOLD {r.position.units.toLocaleString("en-IN")} @ ₹{fmt(r.position.avg)} · {r.position.pnl >= 0 ? "+" : "−"}₹{Math.abs(r.position.pnl).toLocaleString("en-IN")} ({pct(r.position.pnlPct)})</div>
            )}
          </div>
          <div className="px">
            <div className="n">₹{fmt(price)}</div>
            <div className="d" style={{ color: up ? "var(--g)" : "var(--r)" }}>{up ? "▲" : "▼"} {sign(r.change)}{fmt(Math.abs(r.change))} ({pct(r.changePct)}) · {r.pressure.sellers >= 55 ? (up ? "sellers still heavy" : "selling pressure") : r.pressure.buyers >= 55 ? (up ? "buyers in control" : "dip being bought") : "balanced"}</div>
          </div>
        </header>

        <section className="glass chart">
          <div className="lab"><span>
              {(["1m", "5m", "15m", "1d"] as const).map((x) => <button key={x} className={`tfb${tf === x ? " on" : ""}`} onClick={() => setTf(x)}>{x === "1d" ? "1D" : x.toUpperCase()}</button>)}
              <em className={feed?.realtime ? "rt" : "dl"}>{feed ? feed.note : "loading candles…"}</em>
            </span>
            <span className="stats">
              {r.indicators.rsi != null && <b>RSI <i>{Math.round(r.indicators.rsi)}</i></b>}
              {r.indicators.sma20 != null && <b>20D <i>{fmt(r.indicators.sma20)}</i></b>}
              {r.indicators.sma50 != null && <b>50D <i>{fmt(r.indicators.sma50)}</i></b>}
            </span>
          </div>
          <div className="plotbox">
            {feed && feed.candles.length ? (
              <CandleChart bars={feed.candles} ltp={feed.ltp} daily={tf === "1d"} live={feed.realtime}
                levels={[
                  { price: r.levels.resistance, label: "RESISTANCE", color: "#ef5350" },
                  { price: r.levels.support, label: "SUPPORT", color: "#26a69a" },
                  { price: r.signal.stopLoss, label: "STOP", color: "#ff8aa0" },
                  { price: r.signal.target, label: "TARGET", color: "#6fffcf" },
                  ...(r.position ? [{ price: r.position.avg, label: "YOUR AVG", color: "#93c5fd" }] : []),
                ]} />
            ) : <div className="muted small" style={{ padding: 20 }}>{feedErr ?? "Loading candles…"}</div>}
          </div>
        </section>

        <div className="side">
          <section className="glass sig">
            <div className="lab"><span>JARVIS SIGNAL</span><em>{r.signal.horizon.toUpperCase()}</em></div>
            <div className="gauge">
              <div className="orbit" /><div className="disc" />
              <div className="needle" style={{ ["--to" as string]: `${needle}deg`, background: `linear-gradient(#fff,${vColor} 35%,transparent)`, boxShadow: `0 0 14px ${vColor}` }} />
              <div className="mid"><div className="verdict" style={{ color: vColor, textShadow: `0 0 22px ${vColor}` }}>{v}</div><div className="conf">CONFIDENCE {r.signal.confidence}%</div></div>
            </div>
            <div className="lv">
              <div><small>BUY BELOW</small><b>{fmt(r.signal.buyBelow)}</b></div>
              <div><small>TARGET</small><b style={{ color: "var(--g)" }}>{fmt(r.signal.target)}</b></div>
              <div><small>STOP-LOSS</small><b style={{ color: "var(--r)" }}>{fmt(r.signal.stopLoss)}</b></div>
            </div>
            <p className="sline">{r.signal.line}</p>
            {(() => {
              const n = Math.max(0, Math.floor(Number(units) || 0));
              const e = Number(entry) > 0 ? Number(entry) : Math.min(r.price, r.signal.buyBelow);
              const p = riskPlan({ units: n, entry: e, stop: r.signal.stopLoss, target: r.signal.target });
              const atMarket = e !== r.price ? riskPlan({ units: n, entry: r.price, stop: r.signal.stopLoss, target: r.signal.target }) : null;
              return (
                <div className="calc">
                  <label>UNITS<input inputMode="numeric" value={units} onChange={(ev) => setUnits(ev.target.value.replace(/[^0-9]/g, "").slice(0, 7))} aria-label="Units to buy" /></label>
                  <label>ENTRY ₹<input inputMode="decimal" value={entry} onChange={(ev) => setEntry(ev.target.value.replace(/[^0-9.]/g, "").slice(0, 9))} aria-label="Entry price" /></label>
                  {p.verdict === "invalid" ? <span className="muted small">{p.line}</span> : (
                    <div className="cv">
                      <span>Cost <b>₹{Math.round(p.cost).toLocaleString("en-IN")}</b></span>
                      <span>Risk <b className="dn">₹{Math.round(p.risk).toLocaleString("en-IN")}</b></span>
                      <span>Reward <b className="up">₹{Math.round(p.reward).toLocaleString("en-IN")}</b></span>
                      <span>R:R <b style={{ color: p.verdict === "good" ? "var(--g)" : p.verdict === "ok" ? "var(--a)" : "var(--r)" }}>{p.rr}:1</b></span>
                      <span className="muted">{atMarket && atMarket.verdict !== "invalid" ? `at today's ₹${fmt(r.price)}: ${atMarket.rr}:1` : `win ${p.breakEvenWinRate}%+ of such trades to profit`}</span>
                    </div>
                  )}
                </div>
              );
            })()}
          </section>
          <section className="glass why">
            <div className="lab"><span>{head}</span><em>JARVIS EXPLAINS</em></div>
            <div className="tug"><div className="s" style={{ ["--w" as string]: `${r.pressure.sellers}%` }} /><div className="b" style={{ ["--w" as string]: `${r.pressure.buyers}%` }} /></div>
            <div className="tl"><span>Sellers {r.pressure.sellers}%</span><span>Buyers {r.pressure.buyers}%{r.pressure.volVsAvg != null ? ` · ${r.freshness === "live" ? "today's vol so far" : "vol"} ${r.pressure.volVsAvg.toFixed(1)}× avg` : ""}</span></div>
            {r.reasons.map((x, i) => (
              <div className={`reason t-${x.tone}`} key={i} style={{ animationDelay: `${1.7 + i * 0.25}s` }}><i>{i + 1}</i><div><b>{x.bold}</b> {x.text}</div></div>
            ))}
          </section>
        </div>

        <footer className="glass drv">
          <div className="track">
            {[0, 1].map((rep) => tickerItems.map((d) => (
              <div className="m" key={`${rep}-${d.id}`}>{d.name}<Spark d={d.spark} up={d.up} /><span className={d.up ? "up" : "dn"}>{d.value}</span></div>
            )))}
          </div>
        </footer>
      </div>
      <div className="foot">Live data: Yahoo Finance{r.flows ? ` · NSE FII/DII (${r.flows.date})` : ""} · JARVIS's signal is analysis, not financial advice — you decide every trade.</div>
    </div>
  );
}


const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Orbitron:wght@500;700;900&family=Space+Grotesk:wght@400;500;700&display=swap');
.mk .tfb{font:700 11px 'Space Grotesk',sans-serif;letter-spacing:.06em;color:#8ea6bd;background:transparent;border:1px solid #ffffff1a;border-radius:7px;padding:3px 9px;margin-right:6px;cursor:pointer}.mk .tfb.on{color:#04060d;background:var(--c);border-color:var(--c)}
.mk .lab em.rt{color:var(--g);margin-left:6px;letter-spacing:.08em}.mk .lab em.dl{color:var(--a);margin-left:6px;letter-spacing:.08em}
.mk{--c:#3df5ff;--v:#8b5cff;--p:#ff3d9a;--g:#2bffb0;--r:#ff4d6d;--a:#ffb020;position:fixed;inset:0;overflow:hidden;background:#04060d;color:#eaf6ff;font-family:'Space Grotesk',system-ui,sans-serif;z-index:0}
.mk *{box-sizing:border-box;margin:0}
.mk .mesh{position:absolute;inset:0;overflow:hidden;opacity:.55}
.mk .mesh i{position:absolute;border-radius:50%;will-change:transform;animation:mk-drift 16s ease-in-out infinite alternate}
.mk .mesh i:nth-child(1){width:70vw;height:70vw;left:-15vw;top:-30vw;background:radial-gradient(circle,#0c3bff88,transparent 62%)}
.mk .mesh i:nth-child(2){width:60vw;height:60vw;right:-15vw;top:-10vw;background:radial-gradient(circle,#7a1cff77,transparent 62%);animation-duration:20s}
.mk .mesh i:nth-child(3){width:55vw;height:55vw;left:25vw;bottom:-30vw;background:radial-gradient(circle,#00b8d966,transparent 62%);animation-duration:18s}
.mk .mesh i:nth-child(4){width:40vw;height:40vw;right:5vw;bottom:-15vw;background:radial-gradient(circle,#ff2d8a44,transparent 62%);animation-duration:22s}
@keyframes mk-drift{to{transform:translate3d(8vw,-5vw,0) scale(1.15)}}
.mk .grain{position:absolute;inset:0;opacity:.08;pointer-events:none;background-image:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='200' height='200'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3' stitchTiles='stitch'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>")}
.mk .floorwrap{position:absolute;left:-20%;right:-20%;bottom:-38%;height:70%;transform:perspective(600px) rotateX(70deg);overflow:hidden;opacity:.45;-webkit-mask-image:linear-gradient(to top,#000 10%,transparent 80%);mask-image:linear-gradient(to top,#000 10%,transparent 80%)}
.mk .floor{position:absolute;left:0;right:0;top:-60px;bottom:0;background-image:linear-gradient(#3df5ff33 1px,transparent 1px),linear-gradient(90deg,#3df5ff33 1px,transparent 1px);background-size:60px 60px;will-change:transform;animation:mk-floor 3s linear infinite}
@keyframes mk-floor{to{transform:translate3d(0,60px,0)}}
.mk .scan{position:absolute;left:0;right:0;top:0;height:180px;background:linear-gradient(transparent,#3df5ff10,transparent);will-change:transform;animation:mk-scan 6s linear infinite;pointer-events:none}
@keyframes mk-scan{from{transform:translate3d(0,-200px,0)}to{transform:translate3d(0,110vh,0)}}
.mk .wrap{position:relative;padding:18px 28px 28px;display:grid;grid-template-columns:minmax(0,1.6fr) minmax(340px,1fr);grid-template-rows:auto minmax(0,1fr) auto;gap:16px;height:100%}
.mk .glass{position:relative;border-radius:22px;background:linear-gradient(145deg,#0b1224d9,#070c18ee);border:1px solid #ffffff1f;box-shadow:0 30px 80px #0009,inset 0 1px 0 #ffffff26;overflow:hidden;opacity:0;transform:translateY(30px) scale(.97);animation:mk-rise .9s cubic-bezier(.2,.9,.2,1.2) forwards}
.mk .glass::before{display:none;content:"";position:absolute;inset:0;border-radius:22px;padding:1px;background:conic-gradient(from var(--mk-ang),transparent 0 70%,var(--c),var(--v),transparent 95%);-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask-composite:exclude;animation:mk-spin 6s linear infinite;pointer-events:none}
@property --mk-ang{syntax:"<angle>";inherits:false;initial-value:0deg}
@keyframes mk-spin{to{--mk-ang:360deg}}
@keyframes mk-rise{to{opacity:1;transform:none}}
.mk .lab{font-family:Orbitron,sans-serif;font-size:10px;letter-spacing:.3em;color:#9fd8ff;display:flex;justify-content:space-between;align-items:center;gap:10px}
.mk .lab em{font-style:normal;color:var(--c)}
.mk .muted{color:#8ea6bd}.mk .small{font-size:12px}
.mk .hdr{grid-column:1/3;display:flex;justify-content:space-between;align-items:flex-end;gap:20px;padding:14px 24px;animation-delay:.05s}
.mk .sym{font-family:Orbitron,sans-serif;font-weight:900;font-size:clamp(30px,3.2vw,48px);letter-spacing:.04em;background:linear-gradient(90deg,#fff,var(--c),var(--v),#fff);background-size:300% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:mk-sheen 5s linear infinite}
@keyframes mk-sheen{to{background-position:300% 0}}
.mk .chip{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:6px;font-size:13px;color:#a9c6dd}
.mk .live{width:8px;height:8px;border-radius:50%;background:var(--g);box-shadow:0 0 0 0 #2bffb099;animation:mk-ping 1.4s infinite}
.mk .live.off{background:#8ea6bd;animation:none}
@keyframes mk-ping{to{box-shadow:0 0 0 12px #2bffb000}}
.mk .trendbox{flex:1;max-width:340px;text-align:center;padding-bottom:4px}
.mk .tb{display:inline-block;font-family:Orbitron,sans-serif;font-weight:700;font-size:12px;letter-spacing:.28em;padding:6px 14px;border-radius:999px;margin-bottom:6px;border:1px solid}
.mk .tb-uptrend{color:var(--g);border-color:#2bffb055;background:#2bffb012}.mk .tb-downtrend{color:var(--r);border-color:#ff4d6d55;background:#ff4d6d12}.mk .tb-sideways{color:var(--a);border-color:#ffb02055;background:#ffb02012}
.mk .px{text-align:right}.mk .px .n{font-family:Orbitron,sans-serif;font-weight:900;font-size:clamp(36px,3.9vw,58px);text-shadow:0 0 30px #3df5ff66;font-variant-numeric:tabular-nums}
.mk .px .d{font-weight:700;font-size:17px}
.mk .chart{padding:16px 18px 10px;animation-delay:.2s;display:flex;flex-direction:column;min-height:0}
.mk .stats{display:flex;gap:14px;letter-spacing:.12em}.mk .stats b{font-weight:500;color:#9fb6cc}.mk .stats i{font-style:normal;color:#eaf6ff;font-family:'Space Grotesk';letter-spacing:0;font-size:12px}
.mk .plotbox{flex:1;min-height:0;margin-top:6px;position:relative}.mk .plot{position:absolute;inset:0;width:100%;height:100%}
.mk svg text{font-family:'Space Grotesk',sans-serif;font-size:12px}
.mk .line{stroke-dasharray:1;stroke-dashoffset:1;animation:mk-draw 2.6s .6s cubic-bezier(.6,0,.2,1) forwards}
.mk .glow{opacity:.35;stroke-dasharray:1;stroke-dashoffset:1;animation:mk-draw 2.6s .6s cubic-bezier(.6,0,.2,1) forwards}
@keyframes mk-draw{to{stroke-dashoffset:0}}
.mk .area{opacity:0;animation:mk-fade 1.4s 2.2s forwards}@keyframes mk-fade{to{opacity:1}}
.mk .cdl{transform-box:fill-box;transform-origin:center bottom;transform:scaleY(0);animation:mk-grow .5s cubic-bezier(.2,.9,.3,1.4) forwards}
@keyframes mk-grow{to{transform:scaleY(1)}}
.mk .lvl{stroke-dasharray:6 7;animation:mk-dash 1.5s linear infinite}@keyframes mk-dash{to{stroke-dashoffset:-26}}
.mk .beam{animation:mk-beam 3.4s 1s ease-in-out infinite;opacity:0}@keyframes mk-beam{0%{transform:translateX(-60px);opacity:0}20%{opacity:.9}100%{transform:translateX(840px);opacity:0}}
.mk .dot{animation:mk-pulse 1.2s ease-in-out infinite}@keyframes mk-pulse{50%{r:9}}
.mk .ring{animation:mk-ripple 1.8s ease-out infinite;transform-origin:center;transform-box:fill-box}@keyframes mk-ripple{from{transform:scale(1);opacity:.8}to{transform:scale(4);opacity:0}}
.mk .side{display:flex;flex-direction:column;gap:14px;min-height:0}
@media (max-height:940px){.mk .sline{display:none}}
@media (max-height:800px){.mk .sym{font-size:34px}.mk .px .n{font-size:42px}}
.mk .sig{padding:14px 18px 12px;animation-delay:.35s}
.mk .gauge{position:relative;width:min(180px,19vh);height:min(180px,19vh);margin:8px auto 2px}
.mk .gauge .disc{position:absolute;inset:0;border-radius:50%;background:conic-gradient(from 200deg,var(--r),var(--a) 35%,var(--g) 70%,transparent 70%);-webkit-mask:radial-gradient(circle,transparent 62%,#000 63%);mask:radial-gradient(circle,transparent 62%,#000 63%)}
.mk .gauge .orbit{position:absolute;inset:-10px;border-radius:50%;border:1px dashed #ffffff22;animation:mk-rot 12s linear infinite}
.mk .gauge .orbit::after{content:"";position:absolute;top:-5px;left:50%;width:10px;height:10px;border-radius:50%;background:var(--c);box-shadow:0 0 14px var(--c)}
@keyframes mk-rot{to{transform:rotate(360deg)}}
.mk .needle{position:absolute;left:calc(50% - 3px);top:50%;width:6px;height:42%;z-index:2;transform-origin:50% 0;border-radius:4px;transform:rotate(380deg);animation:mk-needle 2s 1s cubic-bezier(.3,1.6,.4,1) forwards}
@keyframes mk-needle{to{transform:rotate(var(--to))}}
.mk .gauge .mid{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center}
.mk .verdict{font-family:Orbitron,sans-serif;font-weight:900;font-size:clamp(26px,2.6vw,36px);letter-spacing:.08em;animation:mk-glitch 4s 2.5s infinite}
@keyframes mk-glitch{0%,92%,100%{transform:none}93%{transform:translate(2px,-1px);filter:drop-shadow(-3px 0 var(--p)) drop-shadow(3px 0 var(--c))}95%{transform:translate(-2px,1px)}}
.mk .conf{font-size:11px;color:#a9c6dd;letter-spacing:.2em}
.mk .lv{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:8px}
.mk .lv div{border-radius:14px;padding:7px 10px;background:#ffffff08;border:1px solid #ffffff14;opacity:0;transform:translateY(12px);animation:mk-rise .6s forwards}
.mk .lv div:nth-child(1){animation-delay:1.6s}.mk .lv div:nth-child(2){animation-delay:1.75s}.mk .lv div:nth-child(3){animation-delay:1.9s}
.mk .lv small{font-family:Orbitron,sans-serif;font-size:9px;letter-spacing:.2em;color:#9fb6cc}.mk .lv b{display:block;font-family:Orbitron,sans-serif;font-size:clamp(16px,1.5vw,22px);margin-top:3px}
.mk .mine{margin-top:6px;display:inline-block;font-size:12px;font-weight:700;letter-spacing:.06em;padding:4px 10px;border-radius:999px;border:1px solid}.mk .mine.pos{color:var(--g);border-color:#2bffb055;background:#2bffb010}.mk .mine.neg{color:var(--r);border-color:#ff4d6d55;background:#ff4d6d10}
.mk .calc{display:flex;align-items:center;gap:12px;margin-top:8px;padding:8px 10px;border-radius:14px;background:#ffffff06;border:1px solid #ffffff12;opacity:0;animation:mk-fade .8s 2.4s forwards}
.mk .calc label{font-family:Orbitron,sans-serif;font-size:9px;letter-spacing:.2em;color:#9fb6cc;display:flex;flex-direction:column;gap:3px}
.mk .calc input{width:78px;background:#0b1224;border:1px solid #3df5ff55;border-radius:8px;color:#eaf6ff;font:700 15px "Space Grotesk",sans-serif;padding:4px 8px;outline:none}.mk .calc input:focus{border-color:var(--c);box-shadow:0 0 0 3px #3df5ff22}
.mk .cv{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:12.5px;color:#a9c6dd}.mk .cv b{color:#eaf6ff}
.mk .sline{margin-top:8px;font-size:12.5px;line-height:1.4;color:#cfe3f5;opacity:0;animation:mk-fade .8s 2.2s forwards}
.mk .why{padding:14px 18px;animation-delay:.5s;flex:1;min-height:0;overflow:hidden}
.mk .tug{position:relative;height:14px;border-radius:10px;background:#ffffff0d;margin:10px 0 4px;overflow:hidden}
.mk .tug .s,.mk .tug .b{position:absolute;top:0;bottom:0;width:var(--w);transform:scaleX(0);animation:mk-bar 1.6s 1.2s cubic-bezier(.2,.9,.2,1) forwards}
.mk .tug .s{left:0;transform-origin:left;background:linear-gradient(90deg,#ff2d55,var(--r));box-shadow:0 0 16px #ff4d6d}
.mk .tug .b{right:0;transform-origin:right;background:linear-gradient(90deg,var(--g),#19d18f)}
@keyframes mk-bar{to{transform:scaleX(1)}}
.mk .tl{font-size:12px;color:#a9c6dd;display:flex;justify-content:space-between}
.mk .reason{display:flex;gap:10px;align-items:flex-start;margin-top:7px;font-size:13.5px;line-height:1.35;color:#d6e8f7;opacity:0;transform:translateX(-14px);animation:mk-slide .6s forwards}
@keyframes mk-slide{to{opacity:1;transform:none}}
.mk .reason i{flex:none;width:22px;height:22px;border-radius:7px;display:grid;place-items:center;font-style:normal;font-size:12px}
.mk .t-down i{background:#ff4d6d22;color:var(--r);border:1px solid #ff4d6d55}.mk .t-up i{background:#2bffb022;color:var(--g);border:1px solid #2bffb055}.mk .t-flat i{background:#ffb02022;color:var(--a);border:1px solid #ffb02055}
.mk .drv{grid-column:1/3;padding:11px 0;animation-delay:.6s}
.mk .track{display:flex;gap:14px;width:max-content;will-change:transform;animation:mk-tick 36s linear infinite;padding-left:20px}
@keyframes mk-tick{to{transform:translate3d(-50%,0,0)}}
.mk .m{display:flex;align-items:center;gap:12px;padding:8px 14px;border-radius:14px;background:#ffffff08;border:1px solid #ffffff14;font-size:14px;white-space:nowrap}
.mk .m svg{display:block}.mk .dn{color:var(--r);font-weight:700}.mk .up{color:var(--g);font-weight:700}
.mk .foot{position:absolute;left:30px;right:30px;bottom:7px;font-size:11px;color:#7f93a8}
.mk .mk-empty{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);padding:30px 40px;text-align:center;animation:none;opacity:1}
.mk .mk-empty p{margin-top:10px;color:#a9c6dd}
@media (max-width:900px){.mk{position:absolute;min-height:100%;overflow:auto}.mk .wrap{grid-template-columns:1fr;height:auto;padding:16px}.mk .hdr{grid-column:1;flex-wrap:wrap}.mk .drv{grid-column:1}.mk .plotbox{height:300px;flex:none}.mk .trendbox{order:3;max-width:none;text-align:left}.mk .foot{position:static;padding:0 16px 12px}}
@media (prefers-reduced-motion:reduce){.mk *{animation-duration:.01s!important;animation-iteration-count:1!important}}
`;
