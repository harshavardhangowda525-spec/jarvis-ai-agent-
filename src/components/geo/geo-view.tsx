"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { Map as MlMap, Marker, GeoJSONSource } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { GeoState, LngLat, Place } from "@/lib/geo/rules";
import { fmtKm, fmtMin } from "@/lib/geo/rules";

/**
 * JARVIS's geo view: a satellite globe that flies down to you, scans for what you asked
 * ("show me the nearest cafés"), pins them closest-first, and on "show me the first one"
 * zooms into it from above and draws the road route with the distance. The voice tools
 * (geo_nearby / geo_focus) change the shared state; this page follows it.
 */
const SAT = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
function tileFor(lng: number, lat: number, z: number) {
  const x = Math.floor(((lng + 180) / 360) * 2 ** z);
  const r = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
  return SAT.replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y));
}
async function api(body?: object) {
  const r = await fetch("/api/geo", body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j?.ok === false) throw new Error(j?.error?.message || j?.error || `HTTP ${r.status}`);
  return (j.data ?? j) as { state?: GeoState | null };
}

export function GeoView({ q: qProp, onClose }: { q?: string; onClose?: () => void } = {}) {
  const router = useRouter();
  const params = useSearchParams();
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const ml = useRef<typeof import("maplibre-gl") | null>(null);
  const markers = useRef<Marker[]>([]);
  const me = useRef<Marker | null>(null);
  const spin = useRef(true);
  const shownAt = useRef<string>("");
  const [ready, setReady] = useState(false);
  const [state, setState] = useState<GeoState | null>(null);
  const [phase, setPhase] = useState("GLOBAL VIEW");
  const [status, setStatus] = useState("SATELLITE LINK · LIVE");
  const [line, setLine] = useState("Standing by.");
  const [scan, setScan] = useState(false);
  const asked = useRef(false);

  // the globe
  useEffect(() => {
    let dead = false;
    void import("maplibre-gl").then((m) => {
      if (dead || !box.current) return;
      ml.current = m;
      const mp = new m.Map({
        container: box.current, center: [78, 18], zoom: 1.3, attributionControl: { compact: true },
        style: {
          version: 8, projection: { type: "globe" },
          sources: { sat: { type: "raster", tiles: [SAT], tileSize: 256, maxzoom: 19, attribution: "Imagery © Esri, Maxar, Earthstar Geographics · Places © OpenStreetMap / Geoapify · Routes © OSRM" } },
          layers: [{ id: "bg", type: "background", paint: { "background-color": "#01060b" } }, { id: "sat", type: "raster", source: "sat" }],
          sky: { "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 1, 6, 0.4, 9, 0] },
        } as never,
      });
      map.current = mp;
      const rotate = () => { if (!spin.current || !map.current) return; const c = mp.getCenter(); c.lng += 0.3; mp.jumpTo({ center: c }); requestAnimationFrame(rotate); };
      mp.on("load", () => {
        mp.addSource("route", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [] } } });
        mp.addLayer({ id: "route-glow", type: "line", source: "route", paint: { "line-color": "#38e8ff", "line-width": 12, "line-opacity": 0.25, "line-blur": 6 } });
        mp.addLayer({ id: "route", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#7cf7ff", "line-width": 3.5, "line-dasharray": [2, 1.2] } });
        rotate();
        setReady(true);
      });
      mp.on("mousedown", () => { spin.current = false; });
    });
    return () => { dead = true; map.current?.remove(); map.current = null; };
  }, []);

  // where you are → then the search you asked for
  useEffect(() => {
    if (!ready || asked.current) return;
    asked.current = true;
    const q = qProp ?? params.get("q");
    if (!("geolocation" in navigator)) { setLine("This browser can't share your location."); return; }
    setStatus("LOCATING · GPS FIX");
    if (q) setLine(`Locating you, sir… scanning for ${q} nearby.`);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          await api({ action: "here", lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy });
          setStatus("LOCATION LOCKED");
          if (q) { setScan(true); setState((await api({ action: "nearby", q })).state ?? null); }
          else { const s = (await api()).state ?? null; if (s?.places.length) setState(s); }
        } catch (e) { setLine(`I couldn't search: ${(e as Error).message}`); setScan(false); }
      },
      () => { setStatus("LOCATION BLOCKED"); setLine("I need your location — allow it for this site in the address bar, then ask again."); },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
    );
  }, [ready, params, qProp]);

  // follow what JARVIS's voice tools change (search / pick)
  useEffect(() => {
    if (!ready) return;
    const t = setInterval(() => { void api().then((r) => { if (r.state && r.state.at !== shownAt.current && r.state.places.length) setState(r.state); }).catch(() => {}); }, 2500);
    return () => clearInterval(t);
  }, [ready]);

  const drawRoute = useCallback(async (coords: LngLat[]) => {
    const src = map.current?.getSource("route") as GeoJSONSource | undefined;
    if (!src) return;
    const step = Math.max(1, Math.ceil(coords.length / 40));
    for (let i = 2; i <= coords.length + step; i += step) {
      src.setData({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: coords.slice(0, i) } });
      await new Promise((r) => setTimeout(r, 25));
    }
  }, []);

  // show a new state on the map
  useEffect(() => {
    const mp = map.current, m = ml.current;
    if (!mp || !m || !state || state.at === shownAt.current) return;
    const first = !shownAt.current || markers.current.length !== state.places.length || state.pick == null;
    shownAt.current = state.at;
    spin.current = false;
    const here = state.here;
    if (here) {
      if (!me.current) { const el = document.createElement("div"); el.className = "geo-me"; me.current = new m.Marker({ element: el }).setLngLat([here.lng, here.lat]).addTo(mp); }
      else me.current.setLngLat([here.lng, here.lat]);
    }
    if (first) {
      markers.current.forEach((x) => x.remove());
      markers.current = state.places.map((p, i) => {
        const el = document.createElement("div"); el.className = "geo-pin"; el.textContent = String(i + 1);
        el.onclick = () => { void api({ action: "pick", index: i }).then((r) => r.state && setState(r.state)); };
        return new m.Marker({ element: el }).setLngLat([p.lng, p.lat]).addTo(mp);
      });
      (mp.getSource("route") as GeoJSONSource | undefined)?.setData({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [] } });
    }
    markers.current.forEach((x, i) => x.getElement().classList.toggle("sel", i === state.pick));
    if (state.pick == null) {
      setPhase(state.places.length ? `SCAN · ${state.label.toUpperCase()}` : "NOTHING FOUND");
      setStatus(state.places.length ? `${state.places.length} FOUND · NEAREST FIRST` : "SCAN COMPLETE");
      if (here) mp.flyTo({ center: [here.lng, here.lat], zoom: 14.6, pitch: 35, bearing: 0, duration: 4200, curve: 1.6, essential: true });
      setScan(true); setTimeout(() => setScan(false), 4600);
      const p = state.places[0];
      setLine(p ? `I found ${state.places.length} ${state.label} near you, sir. The closest is ${p.name}, ${fmtKm(p.drive?.km ?? p.km)} away.` : state.error || `No ${state.label} found nearby.`);
      return;
    }
    const p = state.places[state.pick];
    if (!p) return;
    setPhase("TARGET LOCKED");
    setScan(false);
    mp.flyTo({ center: [p.lng, p.lat], zoom: 18.2, pitch: 55, bearing: -25, duration: 3200, essential: true });
    setLine(`Here's ${p.name} from above, sir. ${p.drive ? `${fmtKm(p.drive.km)} by road — about ${fmtMin(p.drive.min)} by car${p.walk ? ` or ${fmtMin(p.walk.min)} on foot` : ""}.` : `${fmtKm(p.km)} away in a straight line.`}`);
    const route = state.route?.length ? state.route : here ? ([[here.lng, here.lat], [p.lng, p.lat]] as LngLat[]) : null;
    if (route && here) {
      const t = setTimeout(() => {
        const b = new m.LngLatBounds(); route.forEach((c) => b.extend(c));
        setPhase("ROUTE · FROM YOU");
        mp.fitBounds(b, { padding: { top: 140, bottom: 170, left: 400, right: 400 }, pitch: 40, duration: 2200, maxZoom: 16.5 });
        setTimeout(() => void drawRoute(route), 2100);
      }, 5200);
      return () => clearTimeout(t);
    }
  }, [state, drawRoute]);

  const pick = state?.pick != null ? state.places[state.pick] : null;
  const pickIt = (i: number) => void api({ action: "pick", index: i }).then((r) => r.state && setState(r.state)).catch((e) => setLine(String((e as Error).message)));

  return (
    <div className="geo-root">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div ref={box} className="geo-map" />
      <div className="geo-grid" /><div className="geo-fx" />
      <div className={`geo-sweep${scan ? " on" : ""}`} />
      <i className="geo-c tl" /><i className="geo-c tr" /><i className="geo-c bl" /><i className="geo-c br" />
      <div className="geo-title">JARVIS // GEO-INTEL<b>{phase}</b></div>
      <div className="geo-status"><span className="dot" />{status}</div>
      <button className="geo-back" onClick={() => (onClose ? onClose() : router.push("/dashboard"))}>✕ CLOSE</button>

      <div className={`geo-list geo-glass${state?.places.length ? " on" : ""}`}>
        <h3>{(state?.label || "places").toUpperCase()} · NEAREST FIRST</h3>
        {state?.places.map((p: Place, i: number) => (
          <div key={p.id} className={`geo-item${state.pick === i ? " sel" : ""}`} style={{ transitionDelay: `${i * 110}ms` }} onClick={() => pickIt(i)}>
            <div className="num">{i + 1}</div>
            <div><div className="nm">{p.name}</div><div className="sub">{p.address || p.kind.replace(/[._]/g, " ")}</div></div>
            <div className="km">{fmtKm(p.drive?.km ?? p.km)}<small>{p.drive ? `${fmtMin(p.drive.min)} drive` : "straight line"}</small></div>
          </div>
        ))}
      </div>

      {pick && (
        <div className="geo-card geo-glass on" key={pick.id}>
          <div className="zoom">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={tileFor(pick.lng, pick.lat, 19)} alt={`Satellite view of ${pick.name}`} />
            <div className="reticle" /><div className="tag">SATELLITE · CLOSE-UP</div>
          </div>
          <div className="cbody">
            <h2>{pick.name}</h2>
            <div className="meta">{[pick.address, pick.hours].filter(Boolean).join(" · ") || "—"}</div>
            <div className="stats">
              <div className="stat"><b>{fmtKm(pick.drive?.km ?? pick.km)}</b><span>{pick.drive ? "BY ROAD" : "STRAIGHT"}</span></div>
              <div className="stat"><b>{pick.drive ? fmtMin(pick.drive.min) : "—"}</b><span>BY CAR</span></div>
              <div className="stat"><b>{pick.walk ? fmtMin(pick.walk.min) : "—"}</b><span>WALKING</span></div>
            </div>
            <div className="btns">
              <a className="btn" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/dir/?api=1&destination=${pick.lat},${pick.lng}`}>DIRECTIONS</a>
              {pick.phone ? <a className="btn warm" href={`tel:${pick.phone.replace(/[^\d+]/g, "")}`}>CALL</a> : <span className="btn dim">NO PHONE LISTED</span>}
            </div>
          </div>
        </div>
      )}

      <div className="geo-say geo-glass"><span className="who">JARVIS</span>{line}</div>
    </div>
  );
}

const CSS = `
.geo-root{position:fixed;inset:0;z-index:60;background:#01060b;color:#d8f6ff;font-family:Rajdhani,ui-sans-serif,system-ui,sans-serif;overflow:hidden;--c:#38e8ff;--c2:#7cf7ff;--warm:#ffb547;--line:rgba(56,232,255,.35)}
.geo-map{position:absolute;inset:0;z-index:0;isolation:isolate}
.geo-root .maplibregl-ctrl-attrib{background:rgba(0,0,0,.45)!important;color:#7aa;font-size:9px}.geo-root .maplibregl-ctrl-attrib a{color:#7aa}
.geo-fx{position:absolute;inset:0;pointer-events:none;background:radial-gradient(ellipse at center,transparent 45%,rgba(0,8,14,.75) 100%),repeating-linear-gradient(0deg,rgba(56,232,255,.035) 0 1px,transparent 1px 3px)}
.geo-grid{position:absolute;inset:0;pointer-events:none;opacity:.18;background-image:linear-gradient(var(--line) 1px,transparent 1px),linear-gradient(90deg,var(--line) 1px,transparent 1px);background-size:80px 80px;-webkit-mask-image:radial-gradient(ellipse at center,transparent 30%,#000 90%);mask-image:radial-gradient(ellipse at center,transparent 30%,#000 90%)}
.geo-c{position:absolute;width:46px;height:46px;border:2px solid var(--c);opacity:.7;pointer-events:none}
.geo-c.tl{top:14px;left:14px;border-right:0;border-bottom:0}.geo-c.tr{top:14px;right:14px;border-left:0;border-bottom:0}.geo-c.bl{bottom:14px;left:14px;border-right:0;border-top:0}.geo-c.br{bottom:14px;right:14px;border-left:0;border-top:0}
.geo-glass{z-index:5;background:rgba(8,22,34,.55);backdrop-filter:blur(14px) saturate(140%);-webkit-backdrop-filter:blur(14px) saturate(140%);border:1px solid var(--line);border-radius:14px;box-shadow:0 0 30px rgba(56,232,255,.12),inset 0 0 22px rgba(56,232,255,.06)}
.geo-title{position:absolute;z-index:5;top:26px;left:72px;font-family:Orbitron,ui-monospace,monospace;letter-spacing:.22em;font-size:13px;color:var(--c);text-shadow:0 0 12px var(--c);pointer-events:none}
.geo-title b{display:block;font-size:22px;color:#fff;letter-spacing:.12em;margin-top:4px}
.geo-status{position:absolute;z-index:5;top:28px;right:72px;font-family:Orbitron,ui-monospace,monospace;font-size:11px;letter-spacing:.18em;color:var(--c2)}
.geo-status .dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--c);box-shadow:0 0 10px var(--c);margin-right:8px;animation:geoBlink 1.1s infinite}
@keyframes geoBlink{50%{opacity:.25}}
.geo-back{position:absolute;z-index:6;top:56px;right:72px;background:transparent;border:1px solid var(--line);color:var(--c2);font-family:Orbitron,monospace;font-size:10px;letter-spacing:.16em;padding:6px 10px;border-radius:8px;cursor:pointer}
.geo-list{position:absolute;left:26px;top:110px;width:340px;max-height:calc(100vh - 260px);overflow:auto;padding:14px;opacity:0;transform:translateX(-30px);transition:all .8s cubic-bezier(.2,.8,.2,1);pointer-events:none}
.geo-list.on{opacity:1;transform:none;pointer-events:auto}
.geo-list h3{margin:0 0 10px;font-family:Orbitron,monospace;font-size:11px;letter-spacing:.2em;color:var(--c);font-weight:500}
.geo-item{display:grid;grid-template-columns:26px 1fr auto;gap:10px;align-items:center;padding:10px;border-radius:10px;margin-bottom:6px;cursor:pointer;border:1px solid transparent;transition:.3s}
.geo-item:hover,.geo-item.sel{border-color:var(--c);background:rgba(56,232,255,.09);box-shadow:0 0 18px rgba(56,232,255,.18)}
.geo-item .num{width:26px;height:26px;border-radius:50%;display:grid;place-items:center;font-family:Orbitron,monospace;font-size:11px;border:1px solid var(--c);color:var(--c)}
.geo-item.sel .num{background:var(--c);color:#001}
.geo-item .nm{font-weight:600;font-size:16px;color:#fff;line-height:1.1}
.geo-item .sub{font-size:12.5px;color:#8fc6d4;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:190px}
.geo-item .km{font-family:Orbitron,monospace;font-size:12px;color:var(--warm);text-align:right}
.geo-item .km small{display:block;color:#8fc6d4;font-family:Rajdhani,sans-serif;font-size:11px}
.geo-card{position:absolute;right:26px;top:110px;width:340px;overflow:hidden;animation:geoIn .8s cubic-bezier(.2,.8,.2,1)}
@keyframes geoIn{from{opacity:0;transform:translateX(30px)}}
.geo-card .zoom{height:190px;position:relative;overflow:hidden;border-bottom:1px solid var(--line)}
.geo-card .zoom img{position:absolute;inset:-20%;width:140%;height:140%;object-fit:cover;animation:geoKb 14s ease-in-out infinite alternate}
@keyframes geoKb{to{transform:scale(1.18) translate(-3%,2%)}}
.geo-card .reticle{position:absolute;left:50%;top:50%;width:90px;height:90px;margin:-45px;border:1.5px solid var(--warm);border-radius:50%;box-shadow:0 0 18px var(--warm);animation:geoPulse 1.8s infinite}
@keyframes geoPulse{50%{transform:scale(1.12);opacity:.7}}
.geo-card .tag{position:absolute;left:10px;top:10px;font-family:Orbitron,monospace;font-size:10px;letter-spacing:.18em;color:var(--warm);background:rgba(0,0,0,.45);padding:4px 8px;border-radius:6px}
.geo-card .cbody{padding:14px 16px 16px}
.geo-card h2{margin:0;font-size:22px;color:#fff;font-weight:600}
.geo-card .meta{color:#8fc6d4;font-size:13px;margin:2px 0 12px}
.geo-card .stats{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.geo-card .stat{border:1px solid var(--line);border-radius:10px;padding:8px;text-align:center}
.geo-card .stat b{display:block;font-family:Orbitron,monospace;font-size:16px;color:var(--c);text-shadow:0 0 10px rgba(56,232,255,.6)}
.geo-card .stat span{font-size:11.5px;color:#8fc6d4;letter-spacing:.06em}
.geo-card .btns{display:flex;gap:8px;margin-top:12px}
.geo-card .btn{flex:1;text-align:center;padding:8px;border-radius:9px;border:1px solid var(--c);color:var(--c);font-family:Orbitron,monospace;font-size:10px;letter-spacing:.14em;text-decoration:none}
.geo-card .btn.warm{border-color:var(--warm);color:var(--warm)}.geo-card .btn.dim{opacity:.45;border-color:#557;color:#9ab}
.geo-say{position:absolute;left:50%;bottom:40px;transform:translateX(-50%);max-width:min(760px,86vw);padding:12px 22px;text-align:center;font-size:19px;color:#fff}
.geo-say .who{font-family:Orbitron,monospace;font-size:10px;letter-spacing:.3em;color:var(--c);display:block;margin-bottom:3px}
.geo-pin{width:30px;height:30px;border-radius:50%;display:grid;place-items:center;font-family:Orbitron,monospace;font-size:11px;color:#001;background:var(--c);box-shadow:0 0 0 4px rgba(56,232,255,.25),0 0 22px var(--c);cursor:pointer;transition:.3s}
.geo-pin.sel{background:var(--warm);box-shadow:0 0 0 6px rgba(255,181,71,.3),0 0 30px var(--warm);transform:scale(1.25)}
.geo-me{width:18px;height:18px;border-radius:50%;background:#fff;box-shadow:0 0 0 5px rgba(255,255,255,.25),0 0 24px #fff;position:relative}
.geo-me::after{content:"";position:absolute;inset:-30px;border-radius:50%;border:2px solid rgba(255,255,255,.6);animation:geoPing 2s infinite}
@keyframes geoPing{from{transform:scale(.3);opacity:1}to{transform:scale(1.4);opacity:0}}
.geo-sweep{position:absolute;left:50%;top:50%;width:70vmin;height:70vmin;margin:-35vmin;border-radius:50%;pointer-events:none;opacity:0;transition:opacity 1s;background:conic-gradient(from 0deg,rgba(56,232,255,0) 0deg,rgba(56,232,255,.22) 40deg,transparent 60deg);animation:geoSpin 2.6s linear infinite;border:1px solid rgba(56,232,255,.25)}
.geo-sweep.on{opacity:1}
@keyframes geoSpin{to{transform:rotate(360deg)}}
@media (max-width:760px){.geo-list{left:12px;right:12px;width:auto;top:auto;bottom:130px;max-height:30vh}.geo-card{left:12px;right:12px;width:auto;top:92px}.geo-title{left:20px}.geo-status{right:20px;top:76px}.geo-back{right:20px;top:20px}.geo-say{bottom:16px;font-size:16px}}
`;
