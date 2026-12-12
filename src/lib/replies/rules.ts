/** Pure rules for the reply desk (tested). */
export type Draft = { id: string; kind: "whatsapp" | "portal"; who: string; where: string; target: string; incoming: string; reply: string; at: string; status: "pending" | "sent" | "skipped" };
export type Desk = { drafts: Draft[]; seen: string[]; portalSince: string };

/** One key per incoming message (the same unread message seen twice is drafted once). */
export function draftKey(kind: string, who: string, text: string): string {
  const s = `${kind}|${who}|${text}`.toLowerCase().replace(/\s+/g, " ").trim();
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return `${kind}:${h.toString(36)}`;
}

/** The model's draft → the reply text, or null when it said no reply is needed. */
export function cleanDraft(out: string | null | undefined): string | null {
  let t = String(out ?? "").trim().replace(/^["“']|["”']$/g, "").replace(/^(reply|draft)\s*:\s*/i, "").trim();
  if (!t || /^skip\.?$/i.test(t) || t.length < 2) return null;
  if (t.length > 1200) t = t.slice(0, 1200);
  return t;
}
