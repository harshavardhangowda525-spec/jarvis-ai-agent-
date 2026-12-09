"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useAgent, type ChatMessage } from "@/hooks/useAgent";
import { Icon, Orb } from "./ui";
import { isWakeCommand, wakeLaptop } from "@/lib/wake/client";
import { getConversation, getRunOn, rememberCloudTask, setConversation as saveConversation, setRunOn as saveRunOn, type RunOn } from "./store";

const RUN_ON: { v: RunOn; label: string }[] = [{ v: "auto", label: "Auto" }, { v: "cloud", label: "Cloud PC" }, { v: "laptop", label: "My laptop" }];

/** B2 · messaging JARVIS. It answers here, and does computer work on its cloud PC or your laptop. */
export function ChatScreen({ initial = "" }: { initial?: string }) {
  const [text, setText] = useState(initial);
  const [runOn, setRunOnState] = useState<RunOn>("auto");
  const [wakeNote, setWakeNote] = useState<string | null>(null);
  const lastAsk = useRef("");
  const scroller = useRef<HTMLDivElement>(null);
  const agent = useAgent({
    onCloudTask: (t) => rememberCloudTask({ id: t.id, liveUrl: t.liveUrl, goal: lastAsk.current || "Cloud PC task", at: Date.now() }),
  });
  const { messages, streaming, send, conversationId, loadConversation, reset, activity } = agent;

  // pick the chat back up where you left it
  useEffect(() => {
    setRunOnState(getRunOn());
    const id = getConversation();
    if (!id) return;
    fetch(`/api/conversations/${encodeURIComponent(id)}`).then((r) => r.json()).then((j) => {
      if (!j?.ok) { saveConversation(null); return; }
      const msgs: ChatMessage[] = (j.data.messages as { id: string; role: "user" | "assistant"; content: string }[])
        .filter((m) => m.content?.trim()).slice(-60).map((m) => ({ id: m.id, role: m.role, content: m.content }));
      loadConversation(id, msgs);
    }).catch(() => {});
  }, [loadConversation]);
  useEffect(() => { if (conversationId) saveConversation(conversationId); }, [conversationId]);
  useEffect(() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" }); }, [messages]);

  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const t = text.trim();
    if (!t || streaming) return;
    lastAsk.current = t;
    setText("");
    if (isWakeCommand(t)) {
      setWakeNote("Waking your laptop…");
      void wakeLaptop().then((w) => {
        setWakeNote(w.message);
        void send(`${t} — welcome me home: tell me what happened yesterday (welcome_home_report).`, { runOn });
      });
      return;
    }
    void send(t, { runOn });
  };
  const pickRunOn = (v: RunOn) => { setRunOnState(v); saveRunOn(v); };
  const newChat = () => { reset(); saveConversation(null); };
  const working = streaming ? (activity[0]?.label ?? "Thinking…") : null;

  return (
    <main className="m-shell" style={{ paddingTop: "max(12px, env(safe-area-inset-top))", height: "100dvh" }}>
      <header className="m-glass" style={{ padding: "8px 10px", borderRadius: 26, display: "flex", alignItems: "center", gap: 10, zIndex: 2 }}>
        <Link href="/m" aria-label="Back" className="m-icon-btn" style={{ background: "transparent" }}><Icon name="back" /></Link>
        <Orb size={38} mood={streaming ? "think" : "idle"} />
        <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
          <h1 className="m-h" style={{ fontWeight: 800, fontSize: 17, letterSpacing: ".06em" }}>JARVIS</h1>
          <span style={{ fontSize: 12, color: "var(--m-dim)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{working ?? wakeNote ?? "online"}</span>
        </span>
        <button type="button" onClick={newChat} aria-label="New chat" className="m-icon-btn"><Icon name="plus" size={19} /></button>
        <Link href="/m/call" aria-label="Call JARVIS" className="m-icon-btn"><Icon name="mic" size={19} /></Link>
      </header>

      <div ref={scroller} style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "14px 2px 8px", display: "flex", flexDirection: "column", gap: 10 }}>
        {messages.length === 0 && (
          <div className="m-rise" style={{ margin: "auto 0", textAlign: "center", padding: "0 20px", color: "var(--m-dim)" }}>
            <div style={{ display: "grid", placeItems: "center", marginBottom: 14 }}><Orb size={120} /></div>
            <p className="m-h" style={{ fontSize: 20, fontWeight: 700, color: "var(--m-text)", margin: 0 }}>Tell me what to do.</p>
            <p style={{ margin: "6px 0 0", fontSize: 14 }}>I&apos;ll answer here, hand it to the right agent, or do it on my cloud PC or your laptop.</p>
          </div>
        )}
        {messages.map((m, i) => m.role === "user"
          ? <div key={m.id} className="m-bubble me">{m.content}</div>
          : <Reply key={m.id} m={m} live={streaming && i === messages.length - 1} />)}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "4px 0 8px" }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: "var(--m-faint)" }}>Run on</span>
        <div role="group" aria-label="Where JARVIS works" className="m-seg m-glass" style={{ flex: 1, boxShadow: "none" }}>
          {RUN_ON.map((o) => <button key={o.v} type="button" aria-pressed={runOn === o.v} onClick={() => pickRunOn(o.v)}>{o.label}</button>)}
        </div>
        <Link href="/m/computers" aria-label="Computers" className="m-icon-btn" style={{ width: 36, height: 36, background: "rgba(255,255,255,.08)" }}><Icon name="monitor" size={17} /></Link>
      </div>

      <form onSubmit={submit} className="m-glass" style={{ padding: "6px 6px 6px 16px", borderRadius: 30, display: "flex", alignItems: "center", gap: 6 }}>
        <label htmlFor="m-msg" className="m-sr">Message JARVIS</label>
        <input id="m-msg" value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask JARVIS anything…" autoComplete="off"
          style={{ flex: 1, minWidth: 0, height: 44, background: "transparent", border: 0, outline: "none", color: "var(--m-text)", fontSize: 16 }} />
        <button type="submit" aria-label="Send" disabled={!text.trim() || streaming}
          style={{ width: 46, height: 46, flex: "none", border: 0, background: "var(--m-iris)", display: "grid", placeItems: "center", boxShadow: "0 0 22px rgba(129,140,248,.55)", animation: "m-liquid 5s ease-in-out infinite", opacity: !text.trim() || streaming ? 0.55 : 1 }}>
          <Icon name="send" size={20} stroke="#05040a" width={2.4} />
        </button>
      </form>
    </main>
  );
}

function Reply({ m, live }: { m: ChatMessage; live: boolean }) {
  const tools = (m.tools ?? []).filter((t) => t.summary);
  return (
    <div className="m-bubble jv m-glass" style={{ display: "flex", flexDirection: "column", gap: 10, maxWidth: m.cloudTask ? "100%" : "84%", alignSelf: m.cloudTask ? "stretch" : "flex-start" }}>
      {m.content ? <span>{m.content}</span> : live ? <span className="m-typing" aria-label="JARVIS is typing" style={{ padding: 0 }}><i /><i /><i /></span> : null}
      {tools.length > 0 && (
        <span style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13 }}>
          {tools.map((t, i) => (
            <span key={i} style={{ display: "flex", alignItems: "center", gap: 8, color: t.status === "error" ? "#fecdd3" : "var(--m-dim)" }}>
              <span className="m-dot" style={{ background: t.status === "error" ? "#fb7185" : "#4ade80", width: 8, height: 8 }} />{t.summary}
            </span>
          ))}
        </span>
      )}
      {m.cloudTask && (
        <Link href={`/m/cloud?id=${encodeURIComponent(m.cloudTask.id)}`} style={{ position: "relative", height: 104, borderRadius: 16, background: "rgba(5,4,10,.55)", border: "1px solid rgba(255,255,255,.1)", overflow: "hidden", display: "block" }}>
          <span style={{ position: "absolute", left: 10, right: 10, top: 9, height: 12, borderRadius: 6, background: "rgba(255,255,255,.1)" }} />
          <span style={{ position: "absolute", left: 10, top: 28, width: 60, bottom: 9, borderRadius: 8, background: "rgba(255,255,255,.06)" }} />
          <span style={{ position: "absolute", left: 78, right: 10, top: 28, height: 14, borderRadius: 6, background: "rgba(34,211,238,.3)" }} />
          <span style={{ position: "absolute", left: 78, right: 40, top: 50, height: 9, borderRadius: 5, background: "rgba(255,255,255,.12)" }} />
          <span className="m-pill" style={{ position: "absolute", left: 8, bottom: 8, padding: "5px 10px", fontSize: 11, background: "rgba(34,211,238,.18)", border: "1px solid rgba(34,211,238,.45)", color: "#a5f3fc" }}><Icon name="cloud" size={13} />Cloud PC</span>
          <span className="m-pill" style={{ position: "absolute", right: 8, bottom: 8, padding: "5px 10px", fontSize: 11, background: "rgba(255,255,255,.14)" }}>Watch live ›</span>
        </Link>
      )}
      {(m.links ?? []).map((l) => <a key={l.url} href={l.url} target="_blank" rel="noreferrer" style={{ color: "#a5f3fc", fontSize: 13, fontWeight: 600 }}>{l.label} ↗</a>)}
    </div>
  );
}
