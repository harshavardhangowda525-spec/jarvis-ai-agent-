"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Backdrop, Chip, Empty, Holo, Ring, Skeleton, Toast, Wave, ago, api, clock, gradFor, initial } from "./ui";

interface Rules { enabled: boolean; email: boolean; instagram: boolean; leads: boolean; meetings: boolean }
interface Item { id: string; channel: "email" | "instagram" | "payout"; status: string; counterpart: string; subject: string | null; incoming: string; reply: string | null; reason: string | null; error: string | null; amount: number | null; createdAt: string; decidedAt: string | null; meta: { lead?: boolean } | null }
interface Data { rules: Rules; items: Item[]; counts: { all: number; email: number; instagram: number; waiting: number }; today: { autoSent: number; sent: number; pending: number; total: number }; sources: { gmail: boolean } }

type Filter = "all" | "email" | "instagram" | "waiting";
const STATUS: Record<string, ["ok" | "wait" | "ai" | "bad" | "", string]> = { auto_sent: ["ok", "JARVIS replied"], sent: ["ok", "You approved · sent"], pending: ["wait", "Needs you"], rejected: ["", "Skipped"], failed: ["bad", "Didn't send"] };

export function ConversationsPage() {
  const [d, setD] = useState<Data | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [sel, setSel] = useState<string | null>(null);
  const [toast, setToast] = useState<{ m: string; bad?: boolean } | null>(null);
  const [q, setQ] = useState("");
  const load = useCallback(async () => {
    const r = await api<Data>(`/api/autopilot${filter === "all" ? "" : `?channel=${filter}`}`);
    if (r.ok) setD(r.data); else setToast({ m: r.error, bad: true });
  }, [filter]);
  useEffect(() => { void load(); const t = setInterval(() => { if (!document.hidden) void load(); }, 20_000); return () => clearInterval(t); }, [load]);

  const items = useMemo(() => (d?.items ?? []).filter((i) => !q || `${i.counterpart} ${i.subject ?? ""} ${i.incoming}`.toLowerCase().includes(q.toLowerCase())), [d, q]);
  const cur = items.find((i) => i.id === sel) ?? items.find((i) => i.status === "pending") ?? items[0] ?? null;

  const setRule = async (k: keyof Rules, v: boolean) => {
    if (!d) return;
    setD({ ...d, rules: { ...d.rules, [k]: v } });
    const r = await api<Rules>("/api/autopilot/rules", { method: "PUT", body: JSON.stringify({ [k]: v }) });
    if (r.ok) { setD((x) => (x ? { ...x, rules: r.data } : x)); if (k === "enabled") setToast({ m: v ? "Autopilot on — JARVIS answers routine mail & DMs from now on, and holds the rest for you." : "Autopilot off — everything waits for you." }); }
    else { setToast({ m: r.error, bad: true }); void load(); }
  };
  const decide = async (id: string, decision: "approve" | "reject" | "revise", note?: string) => {
    const r = await api<{ detail: string }>(`/api/autopilot/${id}`, { method: "POST", body: JSON.stringify({ decision, ...(note ? { note } : {}) }) });
    setToast(r.ok ? { m: r.data.detail } : { m: r.error, bad: true });
    void load();
    return r.ok;
  };

  const handledPct = d && d.today.total ? Math.round(((d.today.autoSent) / d.today.total) * 100) : 0;

  return (
    <Backdrop tint={["#0c4a6e", "#4c1d95", "#155e75"]}>
      <div className="bx-wrap">
        <div className="bx-head">
          <h1 className="bx-title">CONVERSATIONS</h1>
          {d && (d.rules.enabled ? <Chip kind="ok" dot="g">Autopilot on</Chip> : <Chip kind="wait">Autopilot off</Chip>)}
          {d && !d.sources.gmail && <Link href="/dashboard/settings" className="bx-chip wait">Connect Google for email →</Link>}
        </div>
        <div className="bx-conv">
          {/* the inbox */}
          <Holo pad={false}>
            <div style={{ padding: "14px 16px 10px" }}>
              <label style={{ display: "flex", alignItems: "center", gap: 10, height: 40, padding: "0 14px", borderRadius: 12, background: "rgba(255,255,255,.04)", border: "1px solid rgba(103,229,253,.16)" }}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="rgba(234,246,255,.5)" strokeWidth="2" aria-hidden><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
                <span className="sr-only">Search</span>
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people, emails, DMs…" style={{ flex: 1, minWidth: 0, background: "transparent", border: 0, outline: "none", color: "#eaf6ff", font: "13px Barlow,sans-serif" }} />
              </label>
              <div style={{ display: "flex", gap: 6, marginTop: 12, flexWrap: "wrap" }} role="tablist" aria-label="Filter">
                {([["all", `All ${d?.counts.all ?? ""}`, "ai"], ["email", `Email ${d?.counts.email ?? ""}`, ""], ["instagram", `Instagram ${d?.counts.instagram ?? ""}`, ""], ["waiting", `Needs you ${d?.counts.waiting ?? ""}`, "wait"]] as const).map(([f, t, k]) => (
                  <button key={f} type="button" role="tab" aria-selected={filter === f} className={`bx-chip ${filter === f ? (k || "ai") : ""}`} onClick={() => setFilter(f)}>{t}</button>
                ))}
              </div>
            </div>
            <div className="bx-scroll" style={{ flex: 1, minHeight: 0 }}>
              {!d ? <div style={{ padding: 16, display: "grid", gap: 12 }}><Skeleton h={50} /><Skeleton h={50} /><Skeleton h={50} /></div>
                : !items.length ? <div style={{ padding: "0 16px" }}><Empty title={filter === "waiting" ? "Nothing waiting for you" : "No conversations yet"}>{d.sources.gmail ? "New emails and Instagram DMs appear here as JARVIS handles them (it checks every 2 minutes while JARVIS runs on your PC)." : "Connect Google in Settings so JARVIS can read your email; Instagram DMs need the Instagram webhook (see Settings)."}</Empty></div>
                : items.map((i) => <Row key={i.id} i={i} on={cur?.id === i.id} onClick={() => setSel(i.id)} />)}
            </div>
          </Holo>

          {/* the thread */}
          <Holo pad={false} delay={.1}>{cur ? <Thread key={cur.id} i={cur} onDecide={decide} /> : <div style={{ padding: 24 }}><Empty title="Pick a conversation">Everything JARVIS answered — and every draft waiting for you — opens here.</Empty></div>}</Holo>

          {/* autopilot */}
          <Holo delay={.2} className="bx-side">
            <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
              <Ring pct={handledPct} color="#67e5fd" size={96} stroke={7} label={<><span className="bx-big bx-glow" style={{ fontSize: 24 }}>{d ? `${handledPct}%` : "—"}</span><span className="bx-dim" style={{ fontSize: 9, letterSpacing: ".18em" }}>HANDLED</span></>} />
              <div><span className="bx-lbl bx-cy">Autopilot · 24h</span><div style={{ fontSize: 14, marginTop: 4 }}>{d ? `${d.today.autoSent} replied by JARVIS` : "…"}</div><div className="bx-dim" style={{ fontSize: 12 }}>{d ? `${d.today.sent} sent by you · ${d.counts.waiting} need you` : ""}</div></div>
            </div>
            <div className="bx-lbl" style={{ marginTop: 14 }}>Rules</div>
            {d ? (
              <div>
                <RuleRow t="Autopilot" s="Master switch — off means every reply waits for you" on={d.rules.enabled} set={(v) => setRule("enabled", v)} />
                <RuleRow t="Reply to routine emails" s="Prices, availability, “got it”" on={d.rules.email} set={(v) => setRule("email", v)} />
                <RuleRow t="Reply to Instagram DMs" s="FAQs, prices, portfolio" on={d.rules.instagram} set={(v) => setRule("instagram", v)} />
                <RuleRow t="Book meetings by itself" s="Off = asks you first" on={d.rules.meetings} set={(v) => setRule("meetings", v)} />
                <RuleRow t="Money or contracts" s="Always asks you" on locked />
              </div>
            ) : <Skeleton h={180} />}
            <div className="bx-lbl" style={{ marginTop: 14, display: "flex", alignItems: "center", gap: 8 }}>Live activity <span className="bx-dot g" style={{ width: 6, height: 6 }} /></div>
            <div className="bx-scroll" style={{ marginTop: 4, flex: 1, minHeight: 0 }}>
              {(d?.items ?? []).filter((i) => i.status !== "pending").slice(0, 8).map((i, n) => (
                <div key={i.id} style={{ display: "flex", gap: 10, padding: "7px 0", animation: `bx-feed .5s ease-out ${n * 0.08}s both` }}>
                  <span className={`bx-dot ${i.status === "failed" ? "a" : "c"}`} style={{ width: 6, height: 6, marginTop: 6, background: i.status === "auto_sent" ? "#86efac" : undefined }} />
                  <span style={{ fontSize: 12.5, lineHeight: 1.35, minWidth: 0 }}>
                    <span>{i.status === "auto_sent" ? "Replied to" : i.status === "sent" ? "Sent your reply to" : i.status === "failed" ? "Couldn't send to" : "Skipped"} {i.counterpart}</span>
                    <span className="bx-dim" style={{ display: "block", fontSize: 11 }}>{i.channel === "instagram" ? "Instagram" : i.channel === "email" ? "Gmail" : "Payout"} · {ago(i.decidedAt ?? i.createdAt)}</span>
                  </span>
                </div>
              ))}
              {d && !d.items.some((i) => i.status !== "pending") && <div className="bx-dim" style={{ fontSize: 12.5 }}>Nothing yet today.</div>}
            </div>
          </Holo>
        </div>
      </div>
      <Toast msg={toast?.m ?? null} bad={toast?.bad} onDone={() => setToast(null)} />
    </Backdrop>
  );
}

function Avatar({ i, size = 38 }: { i: Item; size?: number }) {
  if (i.channel === "instagram") return <span className="bx-ring"><span className="bx-av" style={{ width: size, height: size, fontSize: size * 0.37, background: gradFor(i.counterpart), border: "2px solid #050b16" }}>{initial(i.counterpart)}</span></span>;
  return (
    <span className="bx-av" style={{ width: size + 4, height: size + 4, background: "rgba(103,229,253,.1)", border: "1px solid rgba(103,229,253,.35)" }} aria-hidden>
      {i.channel === "payout" ? <span className="bx-am" style={{ fontWeight: 700 }}>₹</span> : <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#67e5fd" strokeWidth="1.8"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></svg>}
    </span>
  );
}

function Row({ i, on, onClick }: { i: Item; on: boolean; onClick: () => void }) {
  const [k, t] = STATUS[i.status] ?? ["", i.status];
  return (
    <button type="button" className={`bx-item ${on ? "on" : ""}`} onClick={onClick} aria-current={on}>
      <Avatar i={i} />
      <span style={{ flex: 1, minWidth: 0 }}>
        <span className="bx-sp"><span style={{ fontWeight: 600, fontSize: 14, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{i.counterpart.replace(/<.*>/, "").trim() || i.counterpart}</span><span className="bx-dim" style={{ fontSize: 11, display: "flex", alignItems: "center", gap: 6, flex: "none" }}>{clock(i.createdAt)}{i.status === "pending" && <span className="bx-dot c" />}</span></span>
        <span className="bx-dim" style={{ display: "block", fontSize: 12.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", marginTop: 1 }}>{i.subject ? `${i.subject} — ` : ""}{i.incoming}</span>
        <span style={{ display: "flex", gap: 6, marginTop: 6 }}><Chip kind={k}>{t}</Chip>{i.meta?.lead && <Chip kind="vi">Lead</Chip>}</span>
      </span>
    </button>
  );
}

function Thread({ i, onDecide }: { i: Item; onDecide: (id: string, d: "approve" | "reject" | "revise", note?: string) => Promise<boolean> }) {
  const [draft, setDraft] = useState(i.reply ?? "");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = i.status === "pending" || i.status === "failed";
  const run = async (d: "approve" | "reject" | "revise", note?: string) => { setBusy(true); await onDecide(i.id, d, note); setBusy(false); setEditing(false); };
  const name = i.counterpart.replace(/<.*>/, "").trim() || i.counterpart;
  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      <div style={{ padding: "14px 22px", borderBottom: "1px solid rgba(103,229,253,.12)", display: "flex", alignItems: "center", gap: 14 }}>
        <Avatar i={i} size={40} />
        <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: "block", fontWeight: 600, fontSize: 15, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{name}</span><span className="bx-dim" style={{ fontSize: 12 }}>{i.channel === "instagram" ? "Instagram DM" : i.channel === "email" ? `Email${i.subject ? ` · ${i.subject}` : ""}` : "Payout request"}</span></span>
        {pending && <Chip kind="wait" dot="a">Waiting for you</Chip>}
      </div>
      <div className="bx-scroll" style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: 14, padding: "18px 24px" }}>
        <div style={{ alignSelf: "center" }}><Chip>{new Date(i.createdAt).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })}</Chip></div>
        <div style={{ alignSelf: "flex-start", maxWidth: "78%", animation: "bx-rise .6s ease-out .1s both" }}>
          <div className="bx-bub">{i.incoming}</div>
          <div className="bx-dim" style={{ fontSize: 11, marginTop: 5 }}>{name} · {clock(i.createdAt)}</div>
        </div>
        {!pending && i.reply && (
          <div style={{ alignSelf: "flex-end", maxWidth: "80%", animation: "bx-rise .6s ease-out .25s both" }}>
            <section className="bx-holo" style={{ borderRadius: "16px 16px 4px 16px", background: "linear-gradient(135deg,rgba(14,165,233,.28),rgba(99,102,241,.22))", animation: "none" }}>
              <div className="bx-in" style={{ padding: "12px 15px", fontSize: 14, lineHeight: 1.5, whiteSpace: "pre-wrap" }}>{i.reply}</div>
            </section>
            <div className="bx-cy" style={{ fontSize: 11, marginTop: 5, display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 6 }}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="#67e5fd" aria-hidden><path d="M12 2l2.2 6.6L21 11l-6.8 2.4L12 20l-2.2-6.6L3 11l6.8-2.4z" /></svg>
              {i.status === "auto_sent" ? "Sent by JARVIS · autopilot" : i.status === "sent" ? "Sent after your OK" : "Not sent"}{i.decidedAt ? ` · ${secs(i.createdAt, i.decidedAt)}` : ""}
            </div>
          </div>
        )}
        {pending && i.channel !== "payout" && (
          <section className="bx-holo gold" style={{ alignSelf: "flex-end", width: "min(100%, 560px)", animationDelay: ".35s" }}>
            <div className="bx-in">
              <div className="bx-sp"><span className="bx-lbl bx-am">Draft · waiting for you</span><Wave n={6} h={12} /></div>
              {editing ? (
                <textarea className="bx-input" rows={6} value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="Reply" style={{ marginTop: 8 }} />
              ) : <div style={{ fontSize: 14.5, lineHeight: 1.5, marginTop: 8, whiteSpace: "pre-wrap" }}>{draft ? `“${draft}”` : <span className="bx-dim">No draft yet — press Edit to write the reply.</span>}</div>}
              <div className="bx-dim" style={{ fontSize: 12, marginTop: 6 }}>Why I'm asking: {i.reason ?? "it needs your OK"}.{i.error ? ` Last try: ${i.error}` : ""}</div>
              <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
                <button type="button" className="bx-btn pri" disabled={busy || !draft.trim()} onClick={() => void run("approve", draft !== i.reply ? draft : undefined)}>{busy ? "Sending…" : i.channel === "email" ? "Send email" : "Send DM"}</button>
                {editing ? <button type="button" className="bx-btn ghost" disabled={busy || draft.trim().length < 2} onClick={() => void run("revise", draft)}>Save draft</button> : <button type="button" className="bx-btn ghost" onClick={() => setEditing(true)}>Edit</button>}
                <button type="button" className="bx-btn ghost" disabled={busy} onClick={() => void run("reject")}>Don&apos;t reply</button>
              </div>
            </div>
          </section>
        )}
        {i.channel === "payout" && <div className="bx-dim" style={{ fontSize: 13 }}>Approve or decline payouts on the <Link href="/dashboard/payments" className="bx-cy">Payments</Link> page.</div>}
      </div>
      {i.channel !== "payout" && (
        <form onSubmit={(e) => { e.preventDefault(); if (!pending) return; void run("approve", draft); }} style={{ padding: "0 18px 16px" }}>
          <div style={{ display: "flex", gap: 6, marginBottom: 8, flexWrap: "wrap" }}>
            {["Thanks! I'll share an exact quote shortly.", "Here's our recent work — want a quick call?", "Could you tell me a bit about your business?"].map((t) => (
              <button key={t} type="button" className="bx-chip ai" disabled={!pending} style={{ fontFamily: "Barlow", letterSpacing: ".02em", textTransform: "none", fontWeight: 500, fontSize: 12 }} onClick={() => { setDraft(t); setEditing(true); }}>✦ {t}</button>
            ))}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 46, padding: "0 6px 0 16px", borderRadius: 14, background: "rgba(255,255,255,.04)", border: "1px solid rgba(103,229,253,.2)" }}>
            <label htmlFor="bx-reply" className="sr-only">Your reply</label>
            <input id="bx-reply" disabled={!pending} value={pending ? draft : ""} onChange={(e) => setDraft(e.target.value)} placeholder={pending ? "Write your own reply…" : "This conversation is handled — nothing to send."} style={{ flex: 1, minWidth: 0, background: "transparent", border: 0, outline: "none", color: "#eaf6ff", font: "13.5px Barlow,sans-serif", height: 44 }} />
            <button className="bx-btn pri" style={{ height: 34 }} disabled={!pending || busy || !draft.trim()}>Send</button>
          </div>
        </form>
      )}
    </div>
  );
}

const secs = (a: string, b: string) => { const s = Math.max(1, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 1000)); return s < 120 ? `replied in ${s}s` : s < 7200 ? `replied in ${Math.round(s / 60)}m` : `replied ${ago(b)}`; };

function RuleRow({ t, s, on, set, locked }: { t: string; s: string; on: boolean; set?: (v: boolean) => void; locked?: boolean }) {
  return (
    <div className="bx-line" style={{ padding: "8px 0" }}>
      <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: "block", fontSize: 13.5 }}>{t}{locked && <span className="bx-am"> 🔒</span>}</span><span className="bx-dim" style={{ fontSize: 11.5 }}>{s}</span></span>
      <button type="button" role="switch" aria-checked={on} aria-label={t} disabled={locked} className={`bx-tg ${on ? "" : "off"}`} onClick={() => set?.(!on)} />
    </div>
  );
}
