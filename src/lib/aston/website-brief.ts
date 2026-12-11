import "server-only";
import { completeWithFallback } from "@/lib/ai/complete";
import { getLiveBrain } from "@/lib/ai/brain";
import { agentConfigs } from "@/lib/ai/agent";
import { MODERN_CRAFT } from "./craft";
export { MODERN_CRAFT };

/**
 * "Build Ravi's café a website" → a long, elaborate brief for ASTON (the way a senior designer briefs a
 * studio): brand, audience, pages, every section, the visual direction with modern textures, and the
 * motion graphics. JARVIS writes the business-specific part; the craft standard below is always added,
 * so every site comes out modern even if the AI is unavailable.
 */

const SYSTEM = `You are JARVIS, briefing ASTON (an AI web studio) to build a website for Infinity Web & Apps' client.
Write ONE long, elaborate, well-structured brief in plain text with these headings:
PROJECT · BUSINESS & BRAND (what they do, tone of voice, personality) · AUDIENCE & GOALS (who visits, what they must do: call, book, WhatsApp, enquire) · PAGES & SITEMAP · PAGE-BY-PAGE SECTIONS (for every page, every section in order, with what it says and its layout) · BRAND PALETTE & TYPOGRAPHY (exact hex colours that suit the business, a display + body Google Font pair) · IMAGERY & ARTWORK · COPYWRITING (sample headline and sub-headline for the hero, calls to action) · CONVERSION (forms and their fields, sticky CTA, WhatsApp/call buttons) · MOTION GRAPHICS SPEC (a preloader / intro, the hero's entrance choreography, scroll-driven reveals and parallax for EVERY section with durations in ms and easing curves, pinned / horizontal-scroll storytelling where it suits, text-split and number-count animations, hover and press micro-interactions on every button and card, cursor effects, page transitions, and what each animation means for the brand) · TEXTURES & SURFACES (liquid-glass panels with blur, specular highlights and soft refraction, gradient meshes, film grain, glows, depth layers — and where each one is used) · RESPONSIVE (exactly how each section rearranges on phones and tablets, thumb-friendly CTAs) · ACCESSIBILITY & PERFORMANCE (prefers-reduced-motion fallbacks, contrast, lazy-loading, fast first paint) · SEO (title, meta description, key phrases) · ACCEPTANCE CHECKLIST.
Rules: use ONLY facts the user gave (name, area, services, prices, phone…). Anything unknown → a marked placeholder like [Phone number], never invented. Be specific and vivid about design choices for THIS business. No markdown tables, no code. Write 2,500–5,000 words (never fewer than 2,000): a senior creative director's brief, detailed enough that a studio could build the whole site from it without asking a single question.`;

/** Fallback when no AI answers: still a solid, structured brief. Pure (tested). */
export function templateBrief(request: string, business?: string) {
  const name = business?.trim() || "the client";
  return `PROJECT
A premium, modern, multi-page website for ${name}. What the user asked: ${request}

BUSINESS & BRAND
Use only the facts above. Tone: confident, warm, premium. Anything not given (phone, address, prices, team, reviews) → a clearly marked placeholder such as [Phone number].

AUDIENCE & GOALS
Local customers on their phones. Main actions: call, WhatsApp, book / enquire. Every page ends with a clear call to action.

PAGES & SITEMAP
Home · About · Services · Gallery / Work · Contact (add pages the request implies).

PAGE-BY-PAGE SECTIONS
Home: full-bleed hero with an oversized headline, sub-headline, two CTAs and floating textured shapes → trust strip / marquee → services bento grid → why us with count-up stats → sticky scrollytelling "how it works" → testimonials placeholder → final CTA band.
About: story, values, team placeholders. Services: a glass card per service with what's included and a CTA. Gallery: masked image reveals. Contact: form (name, phone, message), map placeholder, hours placeholder, WhatsApp and call buttons.

CONVERSION
Sticky call/WhatsApp button on mobile, enquiry form on Contact, CTAs after every major section.

SEO
A descriptive title and meta description per page using the business name and area.

ACCEPTANCE CHECKLIST
Works and looks premium from 360px to 1600px; no horizontal overflow; every link and button works; forms submit for real; reduced motion respected.`;
}

export type Ask = (system: string, user: string) => Promise<string>;

async function defaultAsk(userId: string): Promise<Ask> {
  const brain = await getLiveBrain(userId).catch(() => null);
  const pick = agentConfigs("aston", brain);
  if (!pick.configs.length) throw new Error(pick.missing ?? "No AI provider is configured.");
  return (system, user) => completeWithFallback(pick.configs, system, user, { maxTokens: 12_000, timeoutMs: 240_000 });
}

/** The full brief ASTON builds from: JARVIS's elaborate write-up + the modern craft standard. */
export async function websiteBrief(userId: string, request: string, business?: string, ask?: Ask): Promise<{ brief: string; written: "ai" | "template" }> {
  let body = "";
  try {
    const a = ask ?? (await defaultAsk(userId));
    body = (await a(SYSTEM, `What the user asked for:\n${request}${business ? `\n\nBusiness: ${business}` : ""}`)).trim();
  } catch (e) { console.warn("[aston] couldn't write the detailed brief, using the standard one:", (e as Error).message); }
  const written = body.length >= 400 ? "ai" : "template";
  if (written === "template") body = templateBrief(request, business);
  return { brief: `${body}\n\n${MODERN_CRAFT}`.slice(0, 80_000), written };
}
