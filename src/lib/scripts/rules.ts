/** Scripts for the teleprompter: Reels and calling scripts. Pure (tested). */
export type ScriptKind = "reel" | "call";
export type Section = { id: string; title: string; body: string };

export const SCRIPT_SYSTEM: Record<ScriptKind, string> = {
  reel: `You write a short-form video script (Instagram Reel / YouTube Short) for a young Indian founder who builds websites, apps and AI for small businesses (Infinity Web & Apps).
Return ONLY JSON: {"title": "...", "sections": [{"title": "Hook (0–3 s)", "body": "..."}, {"title": "...", "body": "..."}, …, {"title": "Call to action", "body": "..."}], "caption": "...", "hashtags": ["..."]}.
Write it to be SPOKEN to camera: short sentences, one idea per line, natural Indian-English, no stage directions in brackets except [pause]. 4–6 sections, 30–60 seconds total unless asked otherwise. Never invent statistics, client names or results.`,
  call: `You write a phone-call script for a young Indian founder calling a small business (he sells websites, apps and AI for small businesses — Infinity Web & Apps).
Return ONLY JSON: {"title": "...", "sections": [{"title": "Opener (first 10 s)", "body": "..."}, {"title": "Permission + reason for calling", "body": "..."}, {"title": "Discovery questions", "body": "..."}, {"title": "The pitch", "body": "..."}, {"title": "Objections", "body": "If they say …: …\\nIf they say …: …"}, {"title": "Close — book the meeting", "body": "..."}, {"title": "If they're busy / voicemail", "body": "..."}]}.
Spoken, warm, short lines; ask questions and listen; honest (never invent prices, clients or results; prices only if given). Adapt to the business type given.`,
};

/** The model's JSON → sections (falls back to the raw text as one section). */
export function parseScript(raw: string, kind: ScriptKind): { title: string; sections: Section[]; caption?: string } {
  const m = String(raw ?? "").match(/\{[\s\S]*\}/);
  try {
    const j = JSON.parse(m ? m[0] : "") as { title?: string; sections?: { title?: string; body?: string }[]; caption?: string; hashtags?: string[] };
    const sections = (j.sections ?? []).filter((x) => x?.body).map((x, i) => ({ id: `s${i}`, title: String(x.title ?? `Part ${i + 1}`).slice(0, 80), body: String(x.body).slice(0, 4000) }));
    if (sections.length) {
      const caption = j.caption ? `${j.caption}${j.hashtags?.length ? `\n\n${j.hashtags.map((h) => (h.startsWith("#") ? h : `#${h}`)).join(" ")}` : ""}` : undefined;
      if (caption && kind === "reel") sections.push({ id: "caption", title: "Caption (for posting)", body: caption });
      return { title: String(j.title ?? (kind === "call" ? "Calling script" : "Reel script")).slice(0, 120), sections, caption };
    }
  } catch { /* fall through */ }
  return { title: kind === "call" ? "Calling script" : "Reel script", sections: [{ id: "s0", title: "Script", body: String(raw ?? "").trim().slice(0, 8000) }] };
}

/** Saved as a note: "## Section" blocks, readable anywhere and loadable into the teleprompter. */
export const toNote = (sections: Section[]) => sections.map((s) => `## ${s.title}\n${s.body}`).join("\n\n");
export function fromNote(content: string): Section[] {
  const parts = String(content ?? "").split(/^## /m).map((p) => p.trim()).filter(Boolean);
  return parts.map((p, i) => { const nl = p.indexOf("\n"); return { id: `s${i}`, title: nl < 0 ? p : p.slice(0, nl).trim(), body: nl < 0 ? "" : p.slice(nl + 1).trim() }; });
}
