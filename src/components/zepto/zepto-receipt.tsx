"use client";

import { useEffect, useState } from "react";
import type { Receipt, ReceiptItem } from "@/lib/zepto-bill";

/**
 * The Zepto bill pop-up (approved design): the receipt prints out on the left, the products float on the
 * right with their names as subtitles. Everything shown comes from Zepto's own bill — nothing is invented.
 * Cash on delivery only; "Place order" just says yes to JARVIS, which places it with the reviewed token.
 */
export type ZeptoState = { receipt: Receipt; placed?: boolean };

const rupees = (n: number | null | undefined) => (n == null ? "—" : `₹${Math.abs(n) % 1 ? Math.abs(n).toFixed(2) : Math.abs(n)}`);

/** Cut the product out of Zepto's white studio background (flood fill from the edges), so it floats. */
function useCutout(src?: string) {
  const [out, setOut] = useState<string | null>(null);
  useEffect(() => {
    if (!src) return;
    let dead = false;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const scale = Math.min(1, 420 / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale)), h = Math.max(1, Math.round(img.height * scale));
        const c = document.createElement("canvas"); c.width = w; c.height = h;
        const x = c.getContext("2d", { willReadFrequently: true }); if (!x) return;
        x.drawImage(img, 0, 0, w, h);
        const d = x.getImageData(0, 0, w, h), p = d.data;
        const bg = (i: number) => p[i + 3] < 20 || (p[i] > 228 && p[i + 1] > 228 && p[i + 2] > 228 && Math.max(p[i], p[i + 1], p[i + 2]) - Math.min(p[i], p[i + 1], p[i + 2]) < 22);
        const seen = new Uint8Array(w * h), stack: number[] = [];
        for (let i = 0; i < w; i++) stack.push(i, (h - 1) * w + i);
        for (let j = 0; j < h; j++) stack.push(j * w, j * w + w - 1);
        while (stack.length) {
          const k = stack.pop()!;
          if (seen[k] || !bg(k * 4)) continue;
          seen[k] = 1; p[k * 4 + 3] = 0;
          const cx = k % w, cy = (k / w) | 0;
          if (cx > 0) stack.push(k - 1); if (cx < w - 1) stack.push(k + 1);
          if (cy > 0) stack.push(k - w); if (cy < h - 1) stack.push(k + w);
        }
        // soften the cut edge by a pixel
        for (let k = 0; k < w * h; k++) if (!seen[k] && ((k % w > 0 && seen[k - 1]) || (k % w < w - 1 && seen[k + 1]) || seen[k - w] || seen[k + w])) p[k * 4 + 3] = 150;
        x.putImageData(d, 0, 0);
        if (!dead) setOut(c.toDataURL("image/png"));
      } catch { /* tainted or odd image: show it as it is */ }
    };
    img.src = "/api/zepto/image?u=" + encodeURIComponent(src);
    return () => { dead = true; };
  }, [src]);
  return out;
}

function Floating({ it, i }: { it: ReceiptItem; i: number }) {
  const cut = useCutout(it.image);
  const tilt = [-6, 5, 4, -8, 6, -4, 7, -5][i % 8];
  const glow = ["0,229,255", "255,196,87", "125,180,255", "195,155,255", "61,255,168", "255,107,129"][i % 6];
  const lift = [0, 56, 18, 72, 8, 44, 26, 64][i % 8];
  return (
    <div className="zr-item" style={{ animationDelay: `${1 + i * 0.22}s`, marginTop: lift }}>
      <div className="zr-bob" style={{ ["--r" as string]: `${tilt}deg`, animationDelay: `${-i * 1.3}s` }}>
        {it.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={cut ?? it.image} alt={it.name} className={cut ? "zr-photo" : "zr-photo zr-raw"} />
        ) : (
          <div className="zr-none" style={{ background: `radial-gradient(circle at 40% 35%, rgba(${glow},.55), rgba(${glow},.08) 70%)` }} aria-label={it.name} role="img">{it.name.slice(0, 1)}</div>
        )}
      </div>
      <div className="zr-shade" style={{ animationDelay: `${-i * 1.3}s`, background: `radial-gradient(rgba(${glow},.5), transparent 70%)` }} aria-hidden="true" />
      <p className="zr-sub">{it.name}{it.size ? ` · ${it.size}` : ""}{it.qty > 1 ? <span> ×{it.qty}</span> : null}</p>
    </div>
  );
}

export function ZeptoReceiptView({ state, onSay, onClose }: { state: ZeptoState; onSay: (t: string) => void; onClose: () => void }) {
  const { receipt, placed } = state;
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (placed) setBusy(false); }, [placed]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  const shown = receipt.items.slice(0, 8);
  const now = new Date().toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

  return (
    <div className="zr fixed inset-0 z-[72]" role="dialog" aria-modal="true" aria-label="Your Zepto bill">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <button type="button" aria-label="Close the bill" className="zr-scrim" onClick={onClose} />
      <div className="zr-pop">
        <div className="zr-holo" aria-hidden="true" />
        <div className="zr-orb" aria-hidden="true" /><div className="zr-ring" aria-hidden="true" />
        {[0, 1, 2, 3].map((n) => <span key={n} className="zr-dust" style={{ left: `${48 + n * 12}%`, top: `${70 + (n % 2) * 8}%`, animationDelay: `${n * 1.7}s` }} aria-hidden="true" />)}

        <header className="zr-head">
          <div className="zr-tag"><span className="zr-live" />JARVIS · ZEPTO CART{receipt.eta ? ` · arriving in ${receipt.eta}` : ""}</div>
          <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
            <span className="zr-cod">Cash on delivery</span>
            <button type="button" aria-label="Close" className="zr-x" onClick={onClose}>
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
            </button>
          </div>
        </header>

        <div className="zr-body">
          <div className="zr-left">
            <div className="zr-slot" aria-hidden="true" />
            <div className="zr-paperwrap">
              <div className="zr-laser" aria-hidden="true" />
              <div className="zr-paper">
                <div className="zr-top"><b>ZEPTO</b><span className="zr-chip" aria-hidden="true" /></div>
                <div className="zr-meta">{now}{receipt.address ? ` · ${receipt.address}` : ""}</div>
                <hr />
                <div className="zr-rows">
                  {receipt.items.map((it, i) => (
                    <div key={i} className="zr-row" style={{ animationDelay: `${1.2 + Math.min(i, 10) * 0.12}s` }}>
                      <span>{it.name}{it.size ? ` ${it.size}` : ""}</span><span>×{it.qty}</span><span>{it.price == null ? "" : rupees(it.price)}</span>
                    </div>
                  ))}
                </div>
                {receipt.lines.length > 0 && <><hr />
                  <div className="zr-fees">
                    {receipt.lines.map((l, i) => <div key={i} className={l.amount < 0 ? "zr-save" : ""}><span>{l.label}</span><span>{l.amount < 0 ? "− " : ""}{rupees(l.amount)}</span></div>)}
                  </div></>}
                <hr className="zr-solid" />
                <div className="zr-total"><span>TO PAY</span><strong>{receipt.total == null ? "See Zepto" : rupees(receipt.total)}</strong></div>
                <div className="zr-bar" aria-hidden="true" />
                {placed && <div className="zr-stamp">ORDER PLACED</div>}
              </div>
            </div>
            {!placed ? (
              <div className="zr-actions">
                <button type="button" className="zr-go" disabled={busy} onClick={() => { setBusy(true); onSay("Yes, place this Zepto order — cash on delivery."); }}>{busy ? "Placing…" : "Place order · cash"}</button>
                <button type="button" className="zr-edit" onClick={() => { onSay("I want to change the Zepto cart."); onClose(); }}>Edit</button>
              </div>
            ) : (
              <div className="zr-done">Placed · keep {rupees(receipt.total)} cash ready</div>
            )}
          </div>

          <div className="zr-right" aria-label="Items in this order">
            {shown.map((it, i) => <Floating key={it.name + i} it={it} i={i} />)}
            {receipt.items.length > shown.length && <p className="zr-sub zr-more">+{receipt.items.length - shown.length} more on the bill</p>}
          </div>
        </div>
      </div>
    </div>
  );
}

const CSS = `
.zr{font-family:'Space Grotesk',ui-sans-serif,system-ui,sans-serif;color:#e8f4f8;display:grid;place-items:center}
.zr-scrim{position:absolute;inset:0;border:0;background:rgba(2,4,8,.6);backdrop-filter:blur(8px);cursor:default}
.zr-pop{position:relative;width:min(1220px,94vw);height:min(780px,92vh);border-radius:34px;overflow:hidden;background:linear-gradient(150deg,rgba(20,32,44,.78),rgba(8,12,18,.88));border:1px solid rgba(125,249,255,.2);box-shadow:0 60px 140px -30px rgba(0,0,0,.9),0 0 80px -20px rgba(0,229,255,.3);backdrop-filter:blur(30px);animation:zrPop .8s cubic-bezier(.16,1,.3,1) both}
.zr-holo{position:absolute;left:0;right:0;top:0;height:2px;background:linear-gradient(90deg,transparent,#7df9ff,#c39bff,#ffd58a,#7df9ff,transparent);background-size:200% 100%;animation:zrHolo 3s linear infinite}
.zr-orb{position:absolute;right:-180px;top:-180px;width:760px;height:760px;border-radius:50%;background:radial-gradient(circle,rgba(0,229,255,.16),rgba(140,82,255,.08) 45%,transparent 70%);pointer-events:none}
.zr-ring{position:absolute;right:6%;top:12%;width:min(600px,48vw);aspect-ratio:1;border-radius:50%;border:1px dashed rgba(125,249,255,.14);animation:zrSpin 18s linear infinite;pointer-events:none}
.zr-dust{position:absolute;width:3px;height:3px;border-radius:50%;background:#7df9ff;box-shadow:0 0 10px #7df9ff;animation:zrDrift 7s linear infinite;pointer-events:none}
.zr-head{position:absolute;left:44px;right:44px;top:28px;display:flex;justify-content:space-between;align-items:center;z-index:2}
.zr-tag{display:flex;align-items:center;gap:12px;font-size:13px;letter-spacing:.28em;color:#8fb3bf}
.zr-live{width:10px;height:10px;border-radius:50%;background:#3dffa8;box-shadow:0 0 14px #3dffa8}
.zr-cod{padding:8px 14px;border-radius:999px;border:1px solid rgba(255,196,87,.35);color:#ffd58a;font-size:13px}
.zr-x{width:44px;height:44px;border-radius:50%;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.04);color:#c8fdff;display:grid;place-items:center;cursor:pointer}
.zr-body{position:absolute;inset:88px 40px 36px 44px;display:flex;gap:40px}
.zr-left{width:390px;flex:none;display:flex;flex-direction:column;min-height:0}
.zr-slot{height:12px;border-radius:8px;background:linear-gradient(180deg,#23323f,#0a1117);border:1px solid rgba(125,249,255,.35);box-shadow:0 0 30px rgba(0,229,255,.4);flex:none}
.zr-paperwrap{position:relative;margin:-4px 12px 0;min-height:0;overflow:hidden;flex:0 1 auto}
.zr-laser{position:absolute;left:0;right:0;height:2px;background:#7df9ff;box-shadow:0 0 18px 4px rgba(0,229,255,.7);z-index:2;animation:zrLaser 1.5s cubic-bezier(.16,1,.3,1) .5s both}
.zr-paper{position:relative;max-height:calc(min(780px,92vh) - 230px);overflow-y:auto;background:linear-gradient(180deg,#f7f2e8,#ece4d4);color:#17191d;font-family:'JetBrains Mono',ui-monospace,monospace;padding:22px 22px 30px;display:flex;flex-direction:column;gap:11px;-webkit-mask:radial-gradient(circle 7px at 50% 100%,transparent 98%,#000) 0 0/18px 100% repeat-x;mask:radial-gradient(circle 7px at 50% 100%,transparent 98%,#000) 0 0/18px 100% repeat-x;animation:zrPrint 1.5s cubic-bezier(.16,1,.3,1) .5s both}
.zr-paper hr{border:0;border-top:1.5px dashed #b5ad9c;margin:0;width:100%}.zr-paper hr.zr-solid{border-top:2px solid #17191d}
.zr-top{display:flex;justify-content:space-between;align-items:center}.zr-top b{font-family:'Space Grotesk',sans-serif;font-size:20px;letter-spacing:.2em}
.zr-chip{width:54px;height:26px;border-radius:6px;background:linear-gradient(110deg,#9ff,#f9c,#ffd58a,#9cf,#9ff);background-size:200% 100%;animation:zrHolo 3s linear infinite;opacity:.85}
.zr-meta{font-size:11px;color:#5a5d63}
.zr-rows{display:flex;flex-direction:column;gap:8px;font-size:13px}
.zr-row{display:grid;grid-template-columns:1fr auto 64px;gap:12px;animation:zrRow .5s ease both}.zr-row span:last-child{text-align:right}
.zr-fees{display:flex;flex-direction:column;gap:6px;font-size:12px;color:#3c3f45}.zr-fees div{display:flex;justify-content:space-between}.zr-save{color:#0d7446}
.zr-total{display:flex;justify-content:space-between;align-items:baseline;font-family:'Space Grotesk',sans-serif;font-weight:600}.zr-total strong{font-size:32px;letter-spacing:-.02em}
.zr-bar{height:34px;flex:none;background:repeating-linear-gradient(90deg,#17191d 0 2px,transparent 2px 4px,#17191d 4px 7px,transparent 7px 9px,#17191d 9px 10px,transparent 10px 14px)}
.zr-stamp{position:absolute;right:8px;top:90px;transform:rotate(-12deg);border:3px solid #0d7446;color:#0d7446;border-radius:10px;padding:6px 12px;font-family:'Space Grotesk',sans-serif;font-weight:700;font-size:20px;letter-spacing:.12em;background:rgba(247,242,232,.82);animation:zrStamp .5s cubic-bezier(.2,1.4,.4,1) both}
.zr-actions{display:flex;gap:10px;margin:20px 12px 0;flex:none}
.zr-go{flex:1;min-height:54px;border:0;border-radius:16px;cursor:pointer;font:600 16px 'Space Grotesk',sans-serif;color:#021016;background:linear-gradient(135deg,#b8fcff,#00e5ff 50%,#8c52ff);box-shadow:0 14px 40px -10px rgba(0,229,255,.75)}.zr-go:disabled{opacity:.7;cursor:wait}
.zr-edit{min-height:54px;padding:0 18px;border-radius:16px;cursor:pointer;font:15px 'Space Grotesk',sans-serif;color:#c8fdff;background:rgba(255,255,255,.04);border:1px solid rgba(125,249,255,.25)}
.zr-done{margin:20px 12px 0;padding:16px;border-radius:16px;border:1px solid rgba(61,255,168,.4);background:rgba(61,255,168,.08);color:#6dffbe;text-align:center}
.zr-right{flex:1;min-width:0;display:flex;flex-wrap:wrap;align-content:center;justify-content:center;gap:24px 48px;overflow:hidden}
.zr-item{display:flex;flex-direction:column;align-items:center;animation:zrAppear 1s cubic-bezier(.2,1.2,.4,1) both}
.zr-bob{animation:zrFloat 6s ease-in-out infinite}
.zr-photo{width:170px;height:200px;object-fit:contain;filter:drop-shadow(0 24px 30px rgba(0,0,0,.55)) saturate(1.08)}
.zr-raw{border-radius:24px;-webkit-mask:radial-gradient(closest-side,#000 70%,transparent);mask:radial-gradient(closest-side,#000 70%,transparent)}
.zr-none{width:150px;height:150px;border-radius:50%;display:grid;place-items:center;font-size:56px;font-weight:700;color:#fff}
.zr-shade{width:130px;height:18px;margin-top:6px;border-radius:50%;animation:zrShadow 6s ease-in-out infinite}
.zr-sub{margin:10px 0 0;padding:5px 12px;border-radius:6px;background:rgba(0,0,0,.55);font-size:15px;text-align:center;max-width:230px}.zr-sub span{color:#7df9ff}.zr-more{align-self:center}
.zr button:focus-visible{outline:2px solid #7df9ff;outline-offset:3px}
@keyframes zrPop{from{opacity:0;transform:translateY(30px) scale(.94);filter:blur(10px)}}
@keyframes zrPrint{from{clip-path:inset(0 0 100% 0);transform:translateY(-40px)}}
@keyframes zrLaser{0%{top:0;opacity:1}85%{opacity:1}100%{top:100%;opacity:0}}
@keyframes zrRow{from{opacity:0;transform:translateX(-12px)}}
@keyframes zrHolo{to{background-position:200% 0}}
@keyframes zrFloat{0%,100%{transform:translateY(0) rotate(var(--r))}50%{transform:translateY(-22px) rotate(calc(var(--r) * -1))}}
@keyframes zrShadow{0%,100%{transform:scale(1);opacity:.55}50%{transform:scale(.72);opacity:.28}}
@keyframes zrAppear{from{opacity:0;transform:translateY(60px) scale(.6)}}
@keyframes zrDrift{to{transform:translateY(-120px);opacity:0}}
@keyframes zrSpin{to{transform:rotate(360deg)}}
@keyframes zrStamp{from{opacity:0;transform:rotate(-12deg) scale(2.6)}}
@media (max-width:900px){.zr-body{flex-direction:column;overflow-y:auto}.zr-left{width:auto}.zr-right{min-height:320px}}
@media (prefers-reduced-motion:reduce){.zr *{animation:none!important}.zr-laser{display:none}}
`;
