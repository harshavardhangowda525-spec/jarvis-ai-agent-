/** Instagram Command styles: dark navy, cyan for data, amber ONLY for "needs your attention". */
export const IG_CSS = `
.ig{--bg:#030a14;--panel:rgba(10,22,40,.72);--line:rgba(120,200,255,.12);--cy:#5fe1ff;--tx:#e6f2ff;--dim:#8aa3bd;--amber:#ffb547;--ok:#5be3a6;--bad:#ff7a7a;
 min-height:calc(100dvh - 56px);background:radial-gradient(1200px 600px at 10% -10%,rgba(95,225,255,.08),transparent),var(--bg);color:var(--tx);padding:20px clamp(12px,3vw,32px) 60px;font:14px/1.5 system-ui,sans-serif;position:relative}
.ig h1,.ig h2,.ig h3{font-family:"Barlow Condensed",system-ui,sans-serif;letter-spacing:.04em;margin:0}
.ig h1{font-size:28px;text-transform:uppercase}.ig h1 span{color:var(--cy);font-size:18px;margin-left:8px}
.ig h2{font-size:16px;text-transform:uppercase;color:#cfe9ff}.ig h3{font-size:20px;margin:6px 0}
.ig h4{margin:12px 0 6px}
.ig a{color:var(--cy)}
.ig-dim{color:var(--dim);font-size:12.5px;display:block}
.ig-k{display:block;font-size:11px;text-transform:uppercase;letter-spacing:.12em;color:var(--dim)}
.ig-mono{font-variant-numeric:tabular-nums;font-family:ui-monospace,monospace;color:var(--cy)}
.ig .attn{color:var(--amber)}
.ig-head{display:grid;grid-template-columns:minmax(220px,1.2fr) 1fr 1fr auto;gap:18px;align-items:center;padding:16px 18px;border:1px solid var(--line);border-radius:14px;background:var(--panel);margin-bottom:16px}
@media(max-width:1000px){.ig-head{grid-template-columns:1fr 1fr}}
@media(max-width:600px){.ig-head{grid-template-columns:1fr}}
.ig-pulse{display:flex;gap:14px;align-items:center}
.ig-next,.ig-focus{display:flex;flex-direction:column;gap:2px}
.ig-controls{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end}
.ig-seg{display:inline-flex;border:1px solid var(--line);border-radius:8px;overflow:hidden}
.ig-seg button{background:none;border:0;color:var(--dim);padding:6px 10px;cursor:pointer}.ig-seg button.on{background:rgba(95,225,255,.14);color:var(--tx)}
.ig-btn,.ig-file,.ig-kill{background:rgba(95,225,255,.12);border:1px solid rgba(95,225,255,.35);color:var(--tx);border-radius:8px;padding:6px 12px;cursor:pointer;font-size:13px}
.ig-file input{display:none}
.ig-kill{background:rgba(255,122,122,.08);border-color:rgba(255,122,122,.35)}.ig-kill.on{background:var(--amber);color:#1a1000;border-color:var(--amber)}
.ig-link{background:none;border:0;color:var(--cy);cursor:pointer;padding:2px 6px;font-size:12.5px}
.ig-link:disabled{opacity:.5}
.ig-panel{border:1px solid var(--line);border-radius:14px;background:var(--panel);padding:16px 18px;margin-bottom:16px;min-width:0}
.ig-ph{display:flex;gap:12px;align-items:baseline;flex-wrap:wrap;margin-bottom:12px}.ig-ph .ig-ask{margin-left:auto}
.ig-two{display:grid;grid-template-columns:1fr 1fr;gap:16px}.ig-two>.ig-panel{margin-bottom:16px}
@media(max-width:900px){.ig-two{grid-template-columns:1fr}}
.ig-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}@media(max-width:700px){.ig-stats{grid-template-columns:1fr 1fr}}
.ig-stat b{font-size:30px;font-family:"Barlow Condensed",sans-serif;display:block;font-variant-numeric:tabular-nums}
.ig-delta{font-size:12px;color:var(--dim)}.ig-delta.up{color:var(--ok)}.ig-delta.down{color:var(--bad)}
.ig-funnel{position:relative}
.ig-flow{width:100%;height:46px;display:block;margin-bottom:8px}
.ig-funnel ol{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(7,1fr);gap:6px}
@media(max-width:700px){.ig-funnel ol{grid-template-columns:repeat(4,1fr)}}
.ig-funnel li{display:flex;flex-direction:column;padding:6px;border-radius:8px;border:1px solid transparent}
.ig-funnel li b{font-size:18px;font-variant-numeric:tabular-nums}.ig-funnel li span{font-size:11px;color:var(--dim)}.ig-funnel li em{font-size:11px;font-style:normal;color:var(--cy)}
.ig-funnel li.attn{border-color:rgba(255,181,71,.5)}.ig-funnel li.attn em{color:var(--amber)}
.ig-note{margin:10px 0 0}
.ig-ev{margin:6px 0 10px;padding-left:18px;color:#cfe0f2}
.ig-bn p{margin:6px 0}
.ig-tag{font-size:11px;border:1px solid var(--line);border-radius:20px;padding:1px 8px;color:var(--dim);vertical-align:middle}
.ig-checks{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
.ig-chk{font-size:11.5px;border:1px solid var(--line);border-radius:20px;padding:2px 9px;color:var(--dim)}.ig-chk.ok{color:var(--ok)}.ig-chk.attn{border-color:rgba(255,181,71,.5)}
.ig-reels{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:10px}
.ig-reel{text-align:left;background:rgba(255,255,255,.02);border:1px solid var(--line);border-radius:10px;padding:10px 12px;color:var(--tx);cursor:pointer;display:flex;flex-direction:column;gap:6px;transition:border-color .2s,transform .2s}
.ig-reel:hover{border-color:rgba(95,225,255,.45);transform:translateY(-1px)}
.ig-hook{font-weight:600;background:none;border:0;color:var(--tx);text-align:left;padding:0;cursor:pointer;font-size:14px}
.ig-row{display:flex;gap:10px;flex-wrap:wrap;font-size:12px;color:var(--dim);align-items:center}
.ig-vs{font-size:12px;color:var(--dim)}.ig-vs.up{color:var(--ok)}.ig-vs.down{color:var(--dim)}
.ig-trends{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:10px}
.ig-trends li{display:flex;gap:10px}.ig-trends li>div{display:flex;flex-direction:column;gap:2px;min-width:0}
.ig-lab{font-size:10.5px;text-transform:uppercase;letter-spacing:.08em;border-radius:6px;padding:2px 6px;height:fit-content;border:1px solid var(--line);color:var(--dim)}
.ig-lab.confirmed{color:var(--ok);border-color:rgba(91,227,166,.4)}.ig-lab.likely{color:var(--cy);border-color:rgba(95,225,255,.4)}
.ig-bar{position:relative;display:flex;align-items:center;gap:6px;height:14px}.ig-bar i{display:block;width:120px;height:4px;background:var(--cy);transform-origin:left;border-radius:2px;transition:transform .8s ease}.ig-bar em{font-style:normal;font-size:11px;color:var(--cy)}
.ig-idea{border-top:1px solid var(--line);padding:8px 0}
.ig-idea-body{margin-top:6px}
.ig-step{animation:igUp .45s ease both;margin:6px 0}
.ig-pipe{display:grid;grid-template-columns:repeat(7,minmax(120px,1fr));gap:8px;overflow-x:auto}
.ig-col{border:1px solid var(--line);border-radius:10px;padding:8px;min-height:80px}.ig-col.attn{border-color:rgba(255,181,71,.5)}
.ig-col h4 span{color:var(--tx);margin-left:4px}
.ig-card{background:rgba(255,255,255,.03);border-radius:8px;padding:6px 8px;margin-top:6px;display:flex;flex-direction:column;gap:2px;font-size:12.5px;word-break:break-word}
.ig-card.is-pub{box-shadow:0 0 0 1px rgba(95,225,255,.4);animation:igGlow 1.6s ease-in-out infinite}
.ig-steps{display:flex;gap:4px}.ig-steps i{font-style:normal;font-size:10.5px;color:var(--dim)}.ig-steps i.on{color:var(--cy)}
.ig-heat{display:flex;flex-direction:column;gap:3px}
.ig-hrow{display:grid;grid-template-columns:34px repeat(24,1fr);gap:2px;align-items:center}.ig-hrow span{font-size:11px;color:var(--dim)}
.ig-hrow i{display:block;height:14px;border-radius:2px;background:var(--cy)}
.ig-list{list-style:none;padding:0;margin:0;display:flex;flex-direction:column;gap:6px}
.ig-empty{color:var(--dim);font-style:italic;margin:4px 0}
.ig-err{border:1px solid rgba(255,181,71,.5);color:var(--amber);border-radius:10px;padding:10px 14px;margin-bottom:16px}
.ig-skel{display:grid;gap:16px}.ig-skel i{display:block;height:120px;border-radius:14px;background:linear-gradient(90deg,rgba(255,255,255,.03),rgba(255,255,255,.07),rgba(255,255,255,.03));background-size:200% 100%;animation:igShim 1.4s linear infinite}
.ig-toast{position:fixed;bottom:22px;left:50%;transform:translateX(-50%);background:#0b1a2e;border:1px solid rgba(95,225,255,.4);padding:10px 16px;border-radius:10px;z-index:60;max-width:90vw;animation:igUp .3s ease both}
.ig-live{position:fixed;top:72px;left:50%;transform:translateX(-50%);background:linear-gradient(90deg,#0a2a3a,#0b1a2e);border:1px solid var(--cy);padding:12px 20px;border-radius:12px;z-index:61;animation:igPop .5s cubic-bezier(.2,1.4,.4,1) both;box-shadow:0 0 40px rgba(95,225,255,.35)}.ig-live b{color:var(--cy);margin-right:6px}
.ig-drop{position:fixed;inset:12px;border:2px dashed var(--cy);border-radius:18px;display:grid;place-items:center;font-size:20px;background:rgba(3,10,20,.85);z-index:70;pointer-events:none}
.ig-ask{position:relative}
.ig-answer{display:block;position:absolute;right:0;top:100%;z-index:20;width:min(420px,80vw);background:#0b1a2e;border:1px solid rgba(95,225,255,.35);border-radius:10px;padding:10px 28px 10px 12px;font-size:13px;white-space:pre-wrap;animation:igUp .25s ease both}
.ig-x{position:absolute;top:4px;right:6px;background:none;border:0;color:var(--dim);font-size:18px;cursor:pointer}
.ig-modal{position:fixed;inset:0;background:rgba(0,0,0,.6);display:grid;place-items:center;z-index:65;padding:16px}
.ig-detail{position:relative;width:min(620px,100%);max-height:90vh;overflow:auto;background:#07121f;border:1px solid rgba(95,225,255,.3);border-radius:14px;padding:18px}
.ig-curve{width:100%;height:auto;margin:10px 0}.ig-curve text{fill:var(--dim);font-size:9px}
.ig-table{width:100%;border-collapse:collapse;font-size:13px}.ig-table td{padding:4px 0;border-bottom:1px solid var(--line)}.ig-table td:last-child{text-align:right;font-variant-numeric:tabular-nums}
.ig-setup form{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:10px;align-items:end}
.ig-setup input{width:100%;background:rgba(255,255,255,.04);border:1px solid var(--line);border-radius:8px;color:var(--tx);padding:7px 9px}
.ig-orb{width:46px;height:46px;border-radius:50%;background:radial-gradient(circle at 35% 35%,#bff4ff,#2bb8e6 55%,#063049);box-shadow:0 0 22px rgba(95,225,255,.5);flex-shrink:0;transition:transform .08s linear}
.ig-in{animation:igUp .5s ease both;animation-delay:calc(var(--i,0) * 60ms)}
@keyframes igUp{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
@keyframes igPop{from{opacity:0;transform:translate(-50%,-10px) scale(.9)}to{opacity:1;transform:translate(-50%,0) scale(1)}}
@keyframes igGlow{50%{box-shadow:0 0 0 1px rgba(95,225,255,.8),0 0 18px rgba(95,225,255,.35)}}
@keyframes igShim{to{background-position:-200% 0}}
@media (prefers-reduced-motion: reduce){.ig *{animation:none!important;transition:none!important}}
`;
