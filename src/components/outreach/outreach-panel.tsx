"use client";

import { useCallback, useEffect, useState } from "react";
import { cn } from "@/lib/utils";

interface Row { id: string; channel: "whatsapp" | "instagram"; to: string; name: string; text: string; status: string; error: string | null; sentAt: string | null }
interface Data { rows: Row[]; caps: { whatsapp: number; instagram: number }; sentToday: { whatsapp: number; instagram: number }; whatsapp: { online: boolean; loggedIn: boolean } | null; instagram: { online: boolean; loggedIn: boolean; needsLogin: boolean } | null }

const STATUS: Record<string, string> = { approved: "waiting to go out", sending: "going out", sent: "sent", failed: "failed", skipped: "skipped" };

/**
 * Outreach from your own WhatsApp and Instagram (no API keys): JARVIS drafts a personal first message
 * per lead, you read / edit / approve or skip each one, and approved ones go out slowly from your laptop.
 */
export function OutreachPanel() {
  const [d, setD] = useState<Data | null>(null);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [channel, setChannel] = useState<"whatsapp" | "instagram">("whatsapp");
  const [count, setCount] = useState(10);
  const [pitch, setPitch] = useState("");

  const load = useCallback(() => fetch("/api/outreach").then((r) => r.json()).then((j) => j?.ok && setD(j.data)).catch(() => {}), []);
  useEffect(() => { void load(); const t = setInterval(() => { if (!document.hidden) void load(); }, 15_000); return () => clearInterval(t); }, [load]);

  const act = async (key: string, body: object, done?: (data: Record<string, unknown>) => string) => {
    setBusy(key); setMsg(null);
    try {
      const r = await fetch("/api/outreach", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json();
      if (!r.ok || !j.ok) throw new Error(j.error || `Error ${r.status}`);
      if (done) setMsg({ ok: true, text: done(j.data) });
      await load();
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(null); }
  };

  const drafts = d?.rows.filter((r) => r.status === "draft") ?? [];
  const rest = d?.rows.filter((r) => r.status !== "draft") ?? [];

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 text-white sm:p-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Outreach</h1>
          <p className="text-sm text-white/55">Personal first messages to your leads from <b className="text-white/80">your own</b> WhatsApp and Instagram — no API keys. Nothing goes out until you approve it, and approved messages go out slowly (one every few minutes) so your accounts aren&apos;t flagged. Anyone who replies STOP is never messaged again.</p>
        </div>
      </header>

      <div className="grid gap-3 sm:grid-cols-2">
        {(["whatsapp", "instagram"] as const).map((c) => {
          const s = c === "whatsapp" ? d?.whatsapp : d?.instagram;
          const ready = !!s?.loggedIn;
          return (
            <div key={c} className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
              <span className={cn("h-2.5 w-2.5 rounded-full", ready ? "bg-emerald-400 shadow-[0_0_10px_#34d399]" : s?.online ? "bg-amber-300" : "bg-white/25")} />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">{c === "whatsapp" ? "WhatsApp" : "Instagram"}</div>
                <div className="text-xs text-white/50">{ready ? `Connected · ${d?.sentToday[c] ?? 0}/${d?.caps[c] ?? "?"} sent today` : s?.online ? (c === "whatsapp" ? "Not linked yet" : "Not signed in yet") : "Laptop helper not running"}</div>
              </div>
              {!ready && <button disabled={busy === `c-${c}`} onClick={() => act(`c-${c}`, { action: "connect", channel: c }, () => c === "whatsapp" ? "WhatsApp Web is opening on your laptop — scan the QR from your phone (Linked devices)." : "Instagram is opening on your laptop — sign in there once.")}
                className="rounded-xl border border-cyan-300/30 px-3 py-1.5 text-xs text-cyan-100 hover:bg-cyan-300/10 disabled:opacity-50">Connect</button>}
            </div>
          );
        })}
      </div>

      <section className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
        <h2 className="mb-3 text-sm font-medium">Draft new messages</h2>
        <div className="flex flex-wrap gap-2">
          <select value={channel} onChange={(e) => setChannel(e.target.value as "whatsapp" | "instagram")} className="rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-sm">
            <option value="whatsapp">WhatsApp</option><option value="instagram">Instagram DM</option>
          </select>
          <input type="number" min={1} max={40} value={count} onChange={(e) => setCount(Math.max(1, Math.min(40, Number(e.target.value) || 1)))} className="w-20 rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-sm" aria-label="How many leads" />
          <input value={pitch} onChange={(e) => setPitch(e.target.value)} placeholder="What to offer (optional) — e.g. websites with online ordering for cafés" className="min-w-[16rem] flex-1 rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-sm placeholder:text-white/30" />
          <button disabled={busy === "draft"} onClick={() => act("draft", { action: "draft", channel, count, pitch: pitch || undefined }, (r) => `${r.drafted} drafts written — read them below before approving.`)}
            className="rounded-xl bg-cyan-400 px-4 py-2 text-sm font-semibold text-black disabled:opacity-50">{busy === "draft" ? "Writing…" : "Draft"}</button>
        </div>
      </section>

      {msg && <p className={cn("rounded-xl px-3 py-2 text-sm", msg.ok ? "bg-emerald-400/10 text-emerald-200" : "bg-rose-400/10 text-rose-200")}>{msg.text}</p>}

      {drafts.length > 0 && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-medium">{drafts.length} draft{drafts.length === 1 ? "" : "s"} waiting for you</h2>
            <button disabled={busy === "all"} onClick={() => act("all", { action: "approve", all: true, edits }, (r) => `${r.approved} approved — they go out one every few minutes.`)}
              className="rounded-xl bg-emerald-400 px-4 py-2 text-sm font-semibold text-black disabled:opacity-50">Approve all {drafts.length}</button>
          </div>
          {drafts.map((r) => (
            <div key={r.id} className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
              <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium">{r.name}</span>
                <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] text-white/60">{r.channel === "whatsapp" ? `WhatsApp ${r.to}` : `Instagram @${r.to}`}</span>
              </div>
              <textarea value={edits[r.id] ?? r.text} onChange={(e) => setEdits((x) => ({ ...x, [r.id]: e.target.value }))} rows={4}
                className="w-full rounded-xl border border-white/10 bg-black/40 p-3 text-sm leading-relaxed" />
              <div className="mt-2 flex gap-2">
                <button disabled={!!busy} onClick={() => act(r.id, { action: "approve", ids: [r.id], edits: edits[r.id] ? { [r.id]: edits[r.id] } : undefined }, () => `Approved — ${r.name}.`)} className="rounded-xl bg-emerald-400/90 px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-50">Approve</button>
                <button disabled={!!busy} onClick={() => act(r.id, { action: "skip", ids: [r.id] })} className="rounded-xl border border-white/15 px-3 py-1.5 text-xs text-white/70 disabled:opacity-50">Skip</button>
              </div>
            </div>
          ))}
        </section>
      )}

      {rest.length > 0 && (
        <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
          <h2 className="mb-2 text-sm font-medium">Sent and on the way</h2>
          <ul className="divide-y divide-white/5 text-sm">
            {rest.slice(0, 60).map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2 py-2">
                <span className="min-w-0 flex-1 truncate">{r.name} <span className="text-white/40">· {r.channel === "whatsapp" ? "WhatsApp" : "Instagram"}</span></span>
                <span className={cn("text-xs", r.status === "sent" ? "text-emerald-300" : r.status === "failed" ? "text-rose-300" : "text-white/50")}>{STATUS[r.status] ?? r.status}{r.error ? ` — ${r.error}` : ""}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {d && !d.rows.length && <p className="text-sm text-white/45">No outreach yet. Draft some above, or tell JARVIS: “draft WhatsApp messages for 10 new leads”.</p>}
    </div>
  );
}
