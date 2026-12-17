/**
 * Proactive JARVIS on the laptop: once a minute, ask JARVIS whether there's something worth saying now.
 * JARVIS decides (priority, quiet hours, focus mode, the daily limit, never twice); the laptop only tells it
 * whether you're on a call or JARVIS is already talking, then speaks the one notice it gets back.
 */
import { readLink } from "../maps/finder.mjs";
import { log } from "../log.mjs";

const ACCENT = { crm: "#34d399", comms: "#60a5fa", meeting: "#fbbf24", market: "#a78bfa", project: "#f87171", infra: "#f87171", instagram: "#f472b6", briefing: "#67e8f9", milestone: "#34d399" };

/** The card shown with the voice. Pure (tested). */
export function noticeCard(n) {
  const lines = String(n.body || "").split("\n").map((s) => s.replace(/^[•\-\d.\s]+/, "").trim()).filter(Boolean);
  return { kind: String(n.kind || "jarvis").slice(0, 12), head: n.priority >= 5 ? "JARVIS · URGENT" : `JARVIS · ${String(n.kind || "update").toUpperCase()}`, accent: ACCENT[n.kind] || "#67e8f9", title: String(n.title || "").slice(0, 140), items: lines.slice(0, 5) };
}

export class ProactiveVoice {
  constructor({ orb = null, env = process.env, fetchImpl = fetch, link = readLink } = {}) {
    this.orb = orb; this.env = env; this.fetch = fetchImpl;
    this.link = () => { const l = link(env); const local = String(env.JARVIS_LOCAL_URL || "").replace(/\/+$/, ""); return l && local ? { ...l, url: local } : l; };
    this.timer = null; this.busy = false;
  }
  /** What the laptop knows about you right now. */
  context() {
    const o = this.orb;
    return { inCall: !!o?.inCall, busy: !!o && (o.state !== "idle" || !!o.pending || !!o.busy), awayMin: null };
  }
  async poll() {
    if (this.busy) return null;
    const l = this.link(); if (!l) return null;
    this.busy = true;
    try {
      const r = await this.fetch(`${l.url}/api/proactive`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${l.token}` }, body: JSON.stringify({ action: "next", ...this.context() }), signal: AbortSignal.timeout(30_000) });
      const j = await r.json().catch(() => null);
      const n = j?.ok ? j.data?.notice : null;
      if (!n) return null;
      log.info(`JARVIS (by itself): ${n.spoken}`);
      if (this.orb?.say) await this.orb.say(n.spoken, [], noticeCard(n)).catch(() => {});
      return n;
    } catch { return null; /* offline — next minute */ } finally { this.busy = false; }
  }
  start() {
    if (this.env.OPERATOR_PROACTIVE === "off" || !this.link()) return false;
    this.timer = setInterval(() => void this.poll(), 60_000);
    setTimeout(() => void this.poll(), 45_000);
    log.info("Proactive JARVIS: I'll speak up when something needs you (Intelligence page → Autonomy to tune it).");
    return true;
  }
  stop() { clearInterval(this.timer); this.timer = null; }
}
