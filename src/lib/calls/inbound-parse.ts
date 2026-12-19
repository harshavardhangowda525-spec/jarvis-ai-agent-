/** Reading Sarvam's report of an incoming call. Pure (tested). */

export type InboundPayload = {
  attempt_id?: unknown; call_id?: unknown; id?: unknown; status?: unknown; duration?: number | null;
  app_id?: unknown; agent_id?: unknown; application_id?: unknown; app?: unknown; summary?: unknown;
  final_agent_variables?: Record<string, unknown> | null; interaction_transcript?: { role: string; en_text: string }[] | null;
  [k: string]: unknown;
};

const KEYS = ["CALLER_NAME", "BUSINESS", "CALLBACK_NUMBER", "EMAIL", "TYPE", "PRIORITY", "NEEDS", "CALLBACK_TIME", "NOTES"];

/** The agent's "AFTER THE CALL — SUMMARY" block (KEY: value lines), wherever it appears. Last value wins. */
export function parseSummary(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of KEYS) {
    const re = new RegExp(`["']?${key}["']?\\s*[:=]\\s*["']?([^\\n"]{1,300})`, "gi");
    let m: RegExpExecArray | null, last = "";
    while ((m = re.exec(text))) last = m[1].trim().replace(/[",}]+$/, "").trim();
    if (last && !/^(n\/?a|none|unknown|-|—|\(.*\))$/i.test(last)) out[key] = last;
  }
  return out;
}

/** The caller's number from whichever field Sarvam used. */
export function callerOf(p: InboundPayload): string | null {
  for (const k of ["from_number", "caller_number", "caller", "from", "user_identifier", "customer_number", "phone_number", "phone", "user_phone"]) {
    const raw = p[k];
    const d = typeof raw === "string" || typeof raw === "number" ? String(raw).replace(/[^\d+]/g, "") : "";
    const n = d.replace(/\D/g, "");
    if (n.length < 10) continue;
    if (d.startsWith("+")) return `+${n}`;
    const local = n.replace(/^0+/, "");
    return local.length === 10 ? `+91${local}` : `+${local}`;
  }
  return null;
}

export function priorityOf(f: Record<string, string>): "URGENT" | "normal" | "low" {
  const p = (f.PRIORITY ?? "").toUpperCase();
  return p.includes("URGENT") ? "URGENT" : /LOW|SPAM/.test(p) || /spam/i.test(f.TYPE ?? "") ? "low" : "normal";
}
