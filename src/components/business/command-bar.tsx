"use client";

import { useState } from "react";
import { useAgent } from "@/hooks/useAgent";
import { Holo, Wave } from "./ui";

/** Talk to JARVIS from any business screen; the answer appears right above the bar. */
export function CommandBar({ placeholder }: { placeholder: string }) {
  const [text, setText] = useState("");
  const agent = useAgent();
  const last = [...agent.messages].reverse().find((m) => m.role === "assistant");
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t || agent.streaming) return;
    setText("");
    void agent.send(t, { agent: "jarvis" });
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {(agent.streaming || last) && (
        <Holo style={{ maxHeight: 220 }}>
          <div className="bx-sp" style={{ marginBottom: 6 }}><span className="bx-lbl bx-cy">JARVIS</span>{agent.streaming && <span className="bx-dim" style={{ fontSize: 12 }}>{agent.activity[0]?.label ?? "Thinking…"}</span>}</div>
          <div className="bx-scroll" style={{ fontSize: 14, lineHeight: 1.55, whiteSpace: "pre-wrap", overflow: "auto" }}>{last?.content || "…"}</div>
        </Holo>
      )}
      <Holo style={{ borderRadius: 24 }} pad={false}>
        <form onSubmit={submit} style={{ display: "flex", alignItems: "center", gap: 12, padding: "5px 6px 5px 20px" }}>
          <Wave n={5} h={14} />
          <label htmlFor="bx-cmd" className="sr-only">Tell JARVIS</label>
          <input id="bx-cmd" value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} autoComplete="off"
            style={{ flex: 1, minWidth: 0, background: "transparent", border: 0, outline: "none", color: "#eaf6ff", font: "14px Barlow,sans-serif", height: 36 }} />
          <button type="submit" className="bx-btn pri" disabled={agent.streaming || !text.trim()} aria-label="Send to JARVIS" style={{ width: 36, height: 36, padding: 0, borderRadius: "50%" }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#02121c" strokeWidth="2.4" strokeLinecap="round" aria-hidden><path d="M5 12h14M13 6l6 6-6 6" /></svg>
          </button>
        </form>
      </Holo>
    </div>
  );
}
