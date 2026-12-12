/** Pure rules for JARVIS's portal proposals (tested): which client, which prices, the payment schedule. */

export const PROJECT_TYPES = ["website", "android_app", "ios_app", "cross_platform_app", "website_app", "custom_software"] as const;
export type ProjectType = (typeof PROJECT_TYPES)[number];

export type ItemAsk = { service: string; quantity?: number | null; price?: number | null };
export type Svc = { name: string; category: string; unit: string | null; min_price: number | null; max_price: number | null; default_price: number | null };
export type Line = { name: string; quantity: number; unitPrice: number; amount: number; note: string | null; source: "price_list" | "you_said" };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

/** "IWA-P-2026-0007" — the portal's own numbering. */
export const proposalNumber = (year: number, n: number) => `IWA-P-${year}-${String(n).padStart(4, "0")}`;

/** A client by business or owner name (one match, several, or none). */
export function pickClient<T extends { business_name: string; owner_name: string; email: string }>(q: string, list: T[]): T | T[] | null {
  const w = norm(q);
  if (!w) return null;
  const exact = list.filter((c) => norm(c.business_name) === w || norm(c.owner_name) === w || c.email.toLowerCase() === q.trim().toLowerCase());
  if (exact.length === 1) return exact[0];
  const hits = list.filter((c) => [c.business_name, c.owner_name].some((s) => norm(s).includes(w) || w.split(" ").every((t) => norm(s).includes(t))));
  if (hits.length === 1) return hits[0];
  // otherwise score by shared words (filler words ignored); a clear winner is taken without asking
  const FILL = new Set(["the", "and", "of", "a", "an", "center", "centre", "clinic", "pvt", "ltd", "private", "limited"]);
  const words = (s: string) => norm(s).split(" ").filter((t) => t && !FILL.has(t));
  const qw = words(q);
  if (!qw.length) return hits.length ? hits.slice(0, 5) : null;
  const score = (c: T) => Math.max(...[c.business_name, c.owner_name].map((s) => { const sw = words(s); return sw.length ? qw.filter((t) => sw.includes(t)).length / Math.max(qw.length, sw.length) : 0; }));
  const ranked = list.map((c) => ({ c, r: score(c) })).filter((x) => x.r > 0).sort((a, b) => b.r - a.r);
  if (ranked.length && ranked[0].r >= 0.6 && ranked[0].r - (ranked[1]?.r ?? 0) >= 0.2) return ranked[0].c;
  // only real candidates are offered; a weak overlap (one shared word) means they're simply not in the portal
  const real = ranked.filter((x) => x.r >= 0.5);
  return hits.length ? hits.slice(0, 5) : real.length ? real.slice(0, 5).map((x) => x.c) : null;
}

/** A requested service → the closest one on the price list (by shared words). */
export function matchService<T extends Svc>(want: string, services: T[]): T | null {
  const stem = (t: string) => t.replace(/(ies)$/, "y").replace(/(?<!s)s$/, "");
  const STOP = new Set(["the", "and", "for", "with", "extra", "more", "some", "new"]);
  const w = norm(want).split(" ").filter((t) => t.length > 2 && !STOP.has(t)).map(stem);
  if (!w.length) return null;
  let best: T | null = null, score = 0;
  for (const s of services) {
    const n = norm(s.name);
    if (n === norm(want)) return s;
    const words = n.split(" ").map(stem);
    const hit = w.filter((t) => words.some((x) => x.startsWith(t) || t.startsWith(x) && x.length > 3)).length / w.length;
    if (hit > score) { score = hit; best = s; }
  }
  return score >= 0.5 ? best : null;
}

/**
 * The line items: a price you said wins; else the service's price from your price list (its default,
 * else its starting price); a service not on the list without a price is left out and reported.
 * Only a total (no services) → one package line at that total. Never an invented number.
 */
export function buildItems(asks: ItemAsk[], services: Svc[], total: number | null, title: string): { items: Line[]; notes: string[]; problem?: string } {
  const notes: string[] = [];
  const items: Line[] = [];
  for (const a of asks) {
    const q = a.quantity && a.quantity > 0 ? a.quantity : 1;
    const svc = matchService(a.service, services);
    if (a.price != null && a.price > 0) {
      items.push({ name: svc?.name ?? a.service, quantity: q, unitPrice: a.price, amount: a.price * q, note: null, source: "you_said" });
      continue;
    }
    const p = svc ? (svc.default_price ?? svc.min_price) : null;
    if (!svc || p == null) { notes.push(`"${a.service}" isn't on your price list and has no price — left out.`); continue; }
    items.push({ name: svc.name, quantity: q, unitPrice: Number(p), amount: Number(p) * q, note: svc.default_price == null && svc.max_price != null ? `Starting price (range ₹${svc.min_price}–₹${svc.max_price})` : null, source: "price_list" });
    if (svc.default_price == null && svc.max_price != null) notes.push(`${svc.name}: used the starting price ₹${svc.min_price} (your list says ₹${svc.min_price}–₹${svc.max_price}) — adjust in the portal if needed.`);
  }
  if (!items.length && total != null && total > 0) items.push({ name: `${title} — complete package`, quantity: 1, unitPrice: total, amount: total, note: null, source: "you_said" });
  else if (items.length && total != null && total > 0) {
    const sum = items.reduce((s, i) => s + i.amount, 0);
    if (Math.abs(sum - total) > 0.5) notes.push(`The items add up to ₹${sum}, not the ₹${total} you said — check the draft.`);
  }
  return items.length ? { items, notes } : { items, notes, problem: notes[0] ?? "Tell me the price, or which services from your price list to include — I won't invent prices." };
}

/** 40 / 20 / 20 / 20 — the schedule your proposals use. Amounts add up exactly to the total. */
export function milestonesFor(total: number) {
  const plan = [["Initial advance", "On acceptance", 40], ["Design approval", "On design approval", 20], ["Development milestone", "When development is complete", 20], ["Final approval and handover", "Before handover", 20]] as const;
  const amounts = plan.map(([, , pct]) => Math.round((total * pct) / 100));
  amounts[amounts.length - 1] += total - amounts.reduce((s, a) => s + a, 0);
  return plan.map(([label, due, value], i) => ({ due, mode: "percent", label, value, amount: amounts[i] }));
}
