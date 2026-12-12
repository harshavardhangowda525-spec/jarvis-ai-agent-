"use client";

import { useEffect, useRef } from "react";

/**
 * The quotation "printing" screen (approved design): the real quotation slides out of a glowing
 * printer slot under a scan line, gets a READY stamp, and the PDF (with terms + agreement) downloads
 * to this computer by itself. WhatsApp goes out only after the user's yes.
 */
export type QuotePrint = {
  id: string; number: string; business: string; client: string | null; date: string; validUntil: string | null;
  lines: { service: string; description: string | null; quantity: number; amount: string }[];
  portal?: string | null; subtotal: string; discount: string | null; tax: string | null; total: string;
};

const day = (s: string | null) => (s ? new Date(s).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "");

export function QuoteView({ q, onSay, onClose }: { q: QuotePrint; onSay: (t: string) => void; onClose: () => void }) {
  const pdf = `/api/robin/quotations/${encodeURIComponent(q.id)}/pdf`;
  const done = useRef(false);
  // download the PDF by itself once the "print" finishes
  useEffect(() => {
    const t = setTimeout(() => {
      if (done.current) return; done.current = true;
      const a = document.createElement("a"); a.href = pdf; a.download = `${q.number}.pdf`; document.body.appendChild(a); a.click(); a.remove();
    }, 4600);
    return () => clearTimeout(t);
  }, [pdf, q.number]);

  return (
    <div className="qv fixed inset-0 z-[70]">
      <style>{CSS}</style>
      <div className="grid" />
      <div className="hud">JARVIS // QUOTATION<b>PRINTING · {q.business.toUpperCase().slice(0, 28)}</b></div>
      <button className="x" onClick={onClose} aria-label="Close">✕</button>
      <div className="log">
        <div style={{ animationDelay: ".2s" }}>{q.business} in your CRM</div>
        <div style={{ animationDelay: ".6s" }}>Prices from your services</div>
        <div style={{ animationDelay: "1s" }}>Quotation {q.number} created</div>
        <div style={{ animationDelay: "3s" }}>Terms &amp; agreement added</div>
        <div style={{ animationDelay: "4.7s" }}>PDF downloaded to this PC</div>
        {q.portal && <div style={{ animationDelay: "5s" }}>Portal proposal {q.portal} drafted</div>}
      </div>
      <div className="printer"><span>JARVIS PRINT</span><i /></div>
      <div className="clip"><div className="paper"><div className="laser" />
        <div className="top"><div className="brand">QUOTATION<small>{day(q.date)}{q.validUntil ? ` · valid till ${day(q.validUntil)}` : ""}</small></div><div className="qn"><b>{q.number}</b></div></div>
        <div className="to">Prepared for<b>{q.business}</b>{q.client ?? ""}</div>
        <table><thead><tr><th>SERVICE</th><th>QTY</th><th>AMOUNT</th></tr></thead><tbody>
          {q.lines.map((l, i) => <tr key={i}><td>{l.service}{l.description && <small>{l.description}</small>}</td><td>{l.quantity}</td><td>{l.amount}</td></tr>)}
        </tbody></table>
        <div className="sum"><div><span>Subtotal</span><span>{q.subtotal}</span></div>{q.discount && <div><span>Discount</span><span>− {q.discount}</span></div>}{q.tax && <div><span>Tax</span><span>{q.tax}</span></div>}</div>
        <div className="total"><span>TOTAL</span><b>{q.total}</b></div>
        <div className="terms">Includes terms &amp; conditions (third-party charges extra, 50% advance, 2 revision rounds…) and a signature agreement · full text in the PDF</div>
        <div className="stamp">READY</div>
      </div></div>
      <div className="side">
        <a className="btn p" href={`${pdf}?inline=1`} target="_blank" rel="noreferrer">OPEN PDF</a>
        <button className="btn" onClick={() => onSay(`Send the quotation to ${q.business} on WhatsApp`)}>SEND ON WHATSAPP</button>
        <a className="btn" href={pdf} download={`${q.number}.pdf`}>DOWNLOAD AGAIN</a>
      </div>
    </div>
  );
}

const CSS = `
.qv{--c:#38e8ff;--g:#4dffa6;--v:#8b7bff;overflow:hidden;background:radial-gradient(ellipse at 50% 0%,#0b2a3a,#03060c 60%);color:#e8f7ff;font-family:Rajdhani,ui-sans-serif,sans-serif}
.qv .grid{position:fixed;inset:0;background-image:linear-gradient(#38e8ff10 1px,transparent 1px),linear-gradient(90deg,#38e8ff10 1px,transparent 1px);background-size:44px 44px;transform:perspective(600px) rotateX(58deg) translateY(30%);transform-origin:bottom;opacity:.6;pointer-events:none}
.qv .hud{position:fixed;top:22px;left:32px;font-family:Orbitron,ui-monospace,monospace;letter-spacing:.28em;font-size:11px;color:var(--c);text-shadow:0 0 12px var(--c)}.qv .hud b{display:block;font-size:24px;color:#fff;letter-spacing:.08em;margin-top:4px}
.qv .x{position:fixed;top:20px;right:24px;z-index:5;width:36px;height:36px;border-radius:50%;border:1px solid #ffffff33;background:#0006;color:#fff}
.qv .printer{position:fixed;left:50%;top:70px;transform:translateX(-50%);width:min(600px,94vw);height:54px;border-radius:18px;background:linear-gradient(#1a2a38,#0a121a);border:1px solid #38e8ff55;box-shadow:0 0 40px #38e8ff33,inset 0 1px 0 #ffffff22;z-index:3}
.qv .printer::after{content:"";position:absolute;left:40px;right:40px;bottom:10px;height:6px;border-radius:6px;background:#000;box-shadow:0 0 18px var(--c),inset 0 0 6px var(--c)}
.qv .printer i{position:absolute;right:18px;top:14px;width:8px;height:8px;border-radius:50%;background:var(--g);box-shadow:0 0 12px var(--g);animation:qbl 1s infinite}@keyframes qbl{50%{opacity:.2}}
.qv .printer span{position:absolute;left:20px;top:12px;font-family:Orbitron,monospace;font-size:10px;letter-spacing:.3em;color:#9fe9ff}
.qv .clip{position:fixed;left:50%;top:114px;transform:translateX(-50%);width:min(540px,88vw);height:calc(100vh - 130px);overflow:hidden;z-index:2}
.qv .paper{width:100%;max-height:100%;overflow:auto;background:#fbfdff;color:#0d1b2a;border-radius:0 0 10px 10px;padding:30px 34px;font-family:Inter,ui-sans-serif,sans-serif;box-shadow:0 30px 60px #0009;transform:translateY(-100%);animation:qfeed 4.2s cubic-bezier(.3,.1,.2,1) .4s forwards;position:relative}
@keyframes qfeed{to{transform:translateY(0)}}
.qv .paper::before{content:"";position:absolute;left:0;right:0;top:0;height:3px;background:linear-gradient(90deg,var(--v),var(--c))}
.qv .laser{position:absolute;left:0;right:0;height:2px;background:var(--c);box-shadow:0 0 16px 3px var(--c);top:0;animation:qscan 4.2s linear .4s forwards;opacity:.9}@keyframes qscan{to{top:100%;opacity:0}}
.qv .top{display:flex;justify-content:space-between;align-items:flex-start}
.qv .brand{font-weight:800;font-size:13px;letter-spacing:.2em;color:#5b6b7b}.qv .brand small{display:block;font-weight:400;letter-spacing:0;font-size:11px;margin-top:4px}
.qv .qn b{font-size:22px;color:#0d1b2a;letter-spacing:.04em}
.qv .to{margin:20px 0 14px;font-size:12px;color:#5b6b7b}.qv .to b{display:block;font-size:16px;color:#0d1b2a}
.qv table{width:100%;border-collapse:collapse;font-size:13px}.qv th{text-align:left;font-size:10px;letter-spacing:.12em;color:#7a8a9a;border-bottom:1px solid #e3e9ef;padding:6px 0}.qv td{padding:10px 0;border-bottom:1px dashed #e3e9ef;vertical-align:top}.qv td:not(:first-child),.qv th:not(:first-child){text-align:right;padding-left:12px}
.qv td small{display:block;color:#7a8a9a;font-size:11px}
.qv .sum{margin-top:12px;font-size:13px}.qv .sum div{display:flex;justify-content:space-between;padding:3px 0;color:#43536a}
.qv .total{margin-top:10px;padding:14px 16px;border-radius:12px;background:linear-gradient(135deg,#0d1b2a,#1b3350);color:#fff;display:flex;justify-content:space-between;align-items:center}.qv .total span{font-size:11px;letter-spacing:.2em;color:#9fe9ff}.qv .total b{font-size:26px}
.qv .terms{margin-top:14px;font-size:10.5px;color:#7a8a9a;line-height:1.5}
.qv .stamp{position:absolute;right:44px;top:112px;border:3px solid #18b26b;color:#18b26b;font-weight:800;letter-spacing:.2em;padding:6px 12px;border-radius:8px;transform:rotate(-12deg) scale(3);opacity:0;animation:qst .35s ease-out 4.8s forwards}
@keyframes qst{to{transform:rotate(-12deg) scale(1);opacity:.85}}
.qv .side{position:fixed;right:32px;top:140px;width:250px;display:flex;flex-direction:column;gap:12px;opacity:0;animation:qin .6s 5.1s forwards;z-index:4}
@keyframes qin{from{opacity:0;transform:translateX(20px)}to{opacity:1}}
.qv .btn{display:block;padding:14px;border-radius:14px;text-align:center;font-family:Orbitron,monospace;font-size:11px;letter-spacing:.16em;border:1px solid #38e8ff66;background:#38e8ff14;color:#e8f7ff;box-shadow:0 0 20px #38e8ff22}
.qv .btn.p{background:linear-gradient(135deg,#1fd6a0,#18a0ff);border:0;color:#02131c;font-weight:700}
.qv .log{position:fixed;left:32px;top:140px;width:260px;font-size:15px}
.qv .log div{padding:7px 0;opacity:0;animation:qin .4s forwards}.qv .log div::before{content:"✓ ";color:var(--g)}
@media (max-width:1000px){.qv .log{display:none}.qv .side{top:auto;bottom:16px;left:16px;right:16px;width:auto;flex-direction:row}.qv .side .btn{flex:1;padding:10px 4px;font-size:9px}.qv .clip{height:calc(100vh - 200px)}}
`;
