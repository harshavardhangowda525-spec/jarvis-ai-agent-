"use client";

import { useEffect, useState } from "react";


/**
 * The Swiggy order screen (approved design): steps on the left, a floating dish, the live bill on the
 * right with "YES, PLACE IT". Everything shown comes from Swiggy's own checkout — nothing is invented.
 * Cash on delivery only; placing still needs the user's yes (spoken, or the button, which just says it).
 */
export type SwiggyState = { steps: string[]; bill?: unknown; placed?: boolean };

type Item = { name?: string; itemName?: string; quantity?: number; price?: unknown; final_price?: unknown; total?: unknown; subtotal?: unknown; totalPrice?: unknown; discountedFinalPrice?: unknown; mrp?: unknown; variant?: string };
type Bill = { restaurant?: unknown; items?: Item[]; bill?: unknown; totalINR?: unknown; address?: string; domain?: string };

const STEP_LABEL: [RegExp, string][] = [
  [/address/i, "Delivery address picked"],
  [/search.*(rest|food)|restaurant/i, "Found the restaurant"],
  [/search|product/i, "Found the items"],
  [/menu/i, "Read the menu"],
  [/cart/i, "Added to cart"],
];
const stepText = (n: string) => STEP_LABEL.find(([re]) => re.test(n))?.[1] ?? n.replace(/_/g, " ");
const money = (v: unknown) => {
  if (v == null || v === "") return "";
  const s = String(v).replace(/^(₹|INR)\s*/i, "");
  return /^-?\d+(\.\d+)?$/.test(s) ? `₹${Number(s) % 1 ? Number(s).toFixed(2) : Number(s)}` : String(v);
};
const pretty = (k: string) => k.replace(/[_-]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/\b\w/, (c) => c.toUpperCase());

/** Bill lines from Swiggy's pricing block, whatever its shape (object of amounts or a list of {label,value}). */
function lines(b: unknown): [string, string][] {
  if (!b || typeof b !== "object") return [];
  const li = (b as { lineItems?: unknown }).lineItems; // Instamart: {toPay, lineItems:[{label,value}]}
  if (Array.isArray(li)) return lines(li);
  if (Array.isArray(b)) return b.flatMap((x) => {
    const o = x as Record<string, unknown>;
    const l = o.label ?? o.name ?? o.title; const v = o.value ?? o.amount ?? o.total;
    return l != null && v != null && v !== "" ? [[String(l), /^free$/i.test(String(v)) ? "FREE" : money(v)] as [string, string]] : [];
  });
  return Object.entries(b as Record<string, unknown>)
    .filter(([k, v]) => !/to_?pay|grand_?total/i.test(k) && (typeof v === "number" || /^(₹|INR)?\s*-?\d+(\.\d+)?$/.test(String(v))))
    .slice(0, 8).map(([k, v]) => [pretty(k), money(v)]);
}

export function SwiggyView({ state, onSay, onClose }: { state: SwiggyState; onSay: (t: string) => void; onClose: () => void }) {
  // no bill 40 s after the last step → say so (with Retry), never a silent endless spinner
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    setStuck(false);
    if (state.bill || state.placed) return;
    const t = setTimeout(() => setStuck(true), 40_000);
    return () => clearTimeout(t);
  }, [state.steps.length, state.bill, state.placed]);
  const b = (state.bill && typeof state.bill === "object" ? state.bill : {}) as Bill;
  const rest = typeof b.restaurant === "string" ? b.restaurant : (b.restaurant as { name?: string } | undefined)?.name ?? (b.domain === "im" ? "Instamart" : "");
  const items = Array.isArray(b.items) ? b.items.slice(0, 12) : [];
  const done = Array.from(new Set(state.steps.map(stepText)));
  const hasBill = !!state.bill;
  const flow: { t: string; s: "ok" | "now" | "" }[] = [
    ...done.map((t) => ({ t, s: "ok" as const })),
    { t: hasBill ? "Bill ready — waiting for your yes" : "Building your order…", s: state.placed ? "ok" : hasBill ? "now" : "now" },
    { t: "Place order (cash on delivery)", s: state.placed ? "ok" : "" },
    { t: state.placed ? "Ordered — track it in Swiggy" : "Track delivery", s: state.placed ? "now" : "" },
  ];

  return (
    <div className="sw fixed inset-0 z-[70]">
      <style>{CSS}</style>
      <div className="hud">JARVIS // SWIGGY<b>{state.placed ? "ORDER PLACED" : hasBill ? "CONFIRM ORDER" : "ORDERING"}</b></div>
      <button className="x" onClick={onClose} aria-label="Close">✕</button>
      <div className="flow glass edge">
        {flow.map((f, i) => <div key={f.t + i} className={`stp ${f.s}`} style={{ animationDelay: `${i * .15}s` }}><i>{f.s === "ok" ? "✓" : ""}</i>{f.t}</div>)}
        {stuck && <div className="stuck">The bill didn&apos;t come through — JARVIS may have lost the thread.
          <div><button onClick={() => { setStuck(false); onSay("Check out my Swiggy cart and show me the bill (cash on delivery)."); }}>RETRY</button><button onClick={onClose}>CLOSE</button></div></div>}
      </div>
      <div className="dish"><div className="orbit"><b /></div><div className="plate" /><div className="steam" /><div className="steam" /><div className="steam" /></div>
      {hasBill && (
        <div className="bill glass edge">
          <h3>YOUR BILL</h3>
          {rest && <div className="rest"><div className="lg">{rest.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase()}</div><div><b>{rest}</b></div></div>}
          <div className="items">
            {items.map((it, i) => (
              <div key={i} className="it" style={{ animationDelay: `${.3 + i * .12}s` }}>
                <div>{it.name ?? it.itemName} × {it.quantity ?? 1}{it.variant && <span>{it.variant}</span>}</div>
                <div>{money(it.final_price ?? it.totalPrice ?? it.total ?? it.subtotal ?? it.price ?? it.discountedFinalPrice ?? it.mrp)}</div>
              </div>
            ))}
          </div>
          <div style={{ marginTop: 12 }}>{lines(b.bill).map(([l, v]) => <div key={l} className="ln"><span>{l}</span><span>{v}</span></div>)}</div>
          <div className="tot">
            <div className="big"><span>TO PAY</span>{money(b.totalINR)}</div>
            <div className="cod">● Cash on delivery</div>
            {b.address && <div className="addr">📍 {b.address}</div>}
            {!state.placed && <div className="ask"><button className="y" onClick={() => onSay("Yes, place it")}>YES, PLACE IT</button><button className="n" onClick={() => onSay("No, change the order")}>CHANGE</button></div>}
          </div>
        </div>
      )}
    </div>
  );
}

const CSS = `
.sw{position:fixed;inset:0;z-index:70;--o:#ff7a1a;--o2:#ffb547;--g:#4dffa6;--m:#c9b8a8;background:radial-gradient(60% 70% at 42% 50%,#2a1206 0%,#07040a 70%);color:#fff3e6;font-family:Rajdhani,ui-sans-serif,sans-serif;overflow:hidden}
.sw .glass{background:rgba(28,16,10,.92);border:1px solid rgba(255,190,120,.28);border-radius:24px;box-shadow:0 20px 50px rgba(0,0,0,.5)}
.sw .edge{position:fixed}
.sw .hud{position:fixed;top:22px;left:32px;font-family:Orbitron,ui-monospace,monospace;letter-spacing:.28em;font-size:11px;color:var(--o2);text-shadow:0 0 14px var(--o)}.sw .hud b{display:block;font-size:26px;letter-spacing:.08em;color:#fff;margin-top:4px}
.sw .x{position:fixed;top:20px;right:24px;z-index:2;width:36px;height:36px;border-radius:50%;border:1px solid #ffffff33;background:#0006;color:#fff}
.sw .flow{left:32px;top:110px;width:330px;padding:18px}
.sw .stuck{margin-top:10px;padding:12px;border-radius:14px;border:1px solid #ff5a6e66;background:#ff5a6e14;color:#ffd0d6;font-size:15px}.sw .stuck div{display:flex;gap:8px;margin-top:10px}.sw .stuck button{flex:1;padding:8px;border-radius:10px;border:1px solid #ffffff40;background:transparent;color:#fff;font-family:Orbitron,monospace;letter-spacing:.15em;font-size:11px}.sw .stuck button:first-child{background:linear-gradient(135deg,var(--o),#ff3d6e);border:0}
.sw .stp{display:flex;gap:12px;align-items:center;padding:10px 4px;font-size:16px;opacity:0;animation:swin .6s forwards}
.sw .stp i{width:22px;height:22px;flex:none;border-radius:50%;display:grid;place-items:center;font-style:normal;font-size:12px;border:2px solid #ffffff33}
.sw .stp.ok i{background:var(--g);border-color:var(--g);color:#032;box-shadow:0 0 14px var(--g)}
.sw .stp.now i{border-color:var(--o);border-top-color:transparent;animation:swrot .8s linear infinite}
.sw .stp.now{color:#fff;}@keyframes swrot{to{transform:rotate(360deg)}}@keyframes swin{from{opacity:0;transform:translateX(-16px)}to{opacity:1}}
.sw .dish{position:fixed;left:50%;top:50%;transform:translate(-58%,-50%);width:300px;height:300px;pointer-events:none}
.sw .plate{position:absolute;inset:40px;border-radius:50%;background:radial-gradient(circle at 40% 35%,#fff7ee,#ffd9b0 35%,#ff9a4a 62%,#7a2e08 80%);box-shadow:0 0 40px #ff7a1a55;animation:swfl 3s ease-in-out infinite}
.sw .steam{position:absolute;left:50%;top:-10px;width:12px;height:80px;border-radius:12px;background:linear-gradient(transparent,#ffffff55,transparent);animation:swst 2.4s ease-in infinite}
.sw .steam:nth-of-type(2){margin-left:-40px;animation-delay:.6s}.sw .steam:nth-of-type(3){margin-left:30px;animation-delay:1.2s}
@keyframes swst{from{transform:translateY(40px) scaleX(.6);opacity:0}50%{opacity:1}to{transform:translateY(-40px) scaleX(1.4);opacity:0}}@keyframes swfl{50%{transform:translateY(-10px) rotate(4deg)}}
.sw .orbit{position:absolute;inset:0;border-radius:50%;border:1px dashed #ffb54766;animation:swrot 14s linear infinite}
.sw .orbit b{position:absolute;top:-7px;left:50%;width:14px;height:14px;border-radius:50%;background:var(--o2);box-shadow:0 0 16px var(--o)}
.sw .bill{right:32px;top:60px;bottom:60px;width:430px;padding:22px 24px;display:flex;flex-direction:column}
.sw .bill h3{margin:0;font-family:Orbitron,ui-monospace,monospace;font-size:11px;letter-spacing:.26em;color:var(--o2)}
.sw .items{overflow:auto;min-height:0}
.sw .rest{display:flex;gap:12px;align-items:center;margin:12px 0 8px}.sw .rest .lg{width:46px;height:46px;border-radius:14px;background:linear-gradient(135deg,var(--o),#ff3d6e);display:grid;place-items:center;font-family:Orbitron,monospace;font-weight:900}.sw .rest b{font-size:20px}
.sw .it{display:flex;justify-content:space-between;gap:12px;padding:9px 0;border-bottom:1px dashed #ffffff1f;font-size:16px;opacity:0;animation:swin .5s forwards}.sw .it span{color:var(--m);font-size:13px;display:block}
.sw .ln{display:flex;justify-content:space-between;font-size:14.5px;color:#e9d9c8;padding:4px 0}
.sw .tot{margin-top:auto;padding-top:14px;border-top:1px solid #ffb54755}
.sw .big{display:flex;justify-content:space-between;align-items:baseline;font-family:Orbitron,monospace;font-size:30px;font-weight:700}.sw .big span{font-size:12px;letter-spacing:.2em;color:var(--o2)}
.sw .cod{display:inline-flex;gap:8px;align-items:center;margin-top:8px;padding:5px 10px;border-radius:999px;background:#4dffa61a;border:1px solid #4dffa655;color:var(--g);font-size:13px}
.sw .addr{margin-top:8px;color:var(--m);font-size:13.5px}
.sw .ask{display:flex;gap:10px;margin-top:14px}.sw .ask button{flex:1;padding:12px;border-radius:14px;font-family:Orbitron,monospace;font-size:11px;letter-spacing:.16em;color:#fff}
.sw .ask .y{background:linear-gradient(135deg,var(--o),#ff3d6e);box-shadow:0 0 24px #ff7a1a88;}.sw .ask .n{border:1px solid #ffffff40;background:transparent;color:#ddd}
@media (max-width:900px){.sw .dish{display:none}.sw .flow{top:90px;left:16px;right:16px;width:auto;padding:12px}.sw .bill{left:16px;right:16px;width:auto;top:auto;bottom:16px;max-height:62vh}}
`;
