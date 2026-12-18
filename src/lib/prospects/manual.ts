import "server-only";

// Only authenticated POST handlers receive the original Request. Nothing in a
// tool schema, prompt, stored conversation or serialized job carries this grant.
const issued = new WeakSet<Request>();
const grants = new WeakMap<object, { userId: string; operation: string; scope: string; signal: AbortSignal }>();
export type Grant = { readonly manual: unique symbol };
const paths: Record<string, string[]> = {
  maps: ["/api/agent", "/api/desktop/ask", "/api/prospects/finder"],
  places: ["/api/agent", "/api/desktop/ask"],
  discovery: ["/api/darwin/search", "/api/darwin/find-new-leads", "/api/crm/generate"],
  daily: ["/api/darwin/daily", "/api/agent", "/api/desktop/ask"],
  instagram: ["/api/darwin/instagram"],
};
export async function manualPost(req: Request, userId: string, operation: string, scope: unknown): Promise<Grant> {
  if (!userId || /^Bearer\s+jmf_/i.test(req.headers.get("authorization") ?? "") || req.method !== "POST" || !req.bodyUsed || issued.has(req) ||
      !paths[operation]?.includes(new URL(req.url).pathname) || req.headers.get("sec-fetch-site") === "cross-site")
    throw new Error("A fresh manual search request is required.");
  req.signal.throwIfAborted();
  issued.add(req);
  // Re-check the current session at issuance. A constructed Request in a job
  // or an operator device token alone has no signed-in session.
  const { requireUser } = await import("@/lib/auth/session");
  if ((await requireUser()).id !== userId) throw new Error("Wrong search owner.");
  const grant = {} as Grant;
  grants.set(grant, { userId, operation, scope: JSON.stringify(scope), signal: req.signal });
  return grant;
}

export function consume(grant: Grant | undefined, userId: string, operation: string, scope: unknown) {
  const g = grant && grants.get(grant);
  if (grant) grants.delete(grant);
  if (!g || g.userId !== userId || g.operation !== operation || g.scope !== JSON.stringify(scope))
    throw new Error("Please request a new lead search directly, specifying the business type, area and quantity.");
  g.signal.throwIfAborted();
  return g.signal;
}

// Match a complete command only. Never extract commands from quoted material,
// questions, reminders, exclusions, retrieved text or a previous message.
export function leadCommand(raw: string) {
  const text = raw.trim().toLowerCase().replace(/[’]/g, "'").replace(/[.!]$/, "")
    .replace(/^jarvis[, ]+/, "").replace(/^please /, "");
  if (/^(?:start|run) today's lead[- ]generation task$/.test(text)) return { kind: "daily" } as const;
  if (/^(?:find|search for) (?:new )?leads (?:on|using) google places(?: now)?$/.test(text)) return { kind: "places" } as const;
  const m = /^(?:find|search for|get|generate|look for) (?:me )?(?:another |more )?([1-9]\d{0,2} )?(?:new |fresh )?(businesses|leads|(?:physiotherapy |dental |skin |medical )?clinics|gyms|caf[eé]s|restaurants|salons|shops|stores|dentists|bakeries|boutiques|yoga studios|pet shops|real estate agents|interior designers)(?: leads)?( without (?:a website|websites))?(?: (?:in|near) ([\p{L}][\p{L} -]{0,58}?))?( without (?:a website|websites))?(?: now)?$/u.exec(text);
  if (m && !/\b(?:a|this|these|those|old|records|lists?|files?|spreadsheets?|sheets?|notes?|mail|emails?|inbox|messages?|calendar|contacts?|chats?|history|reports?|drive|excel|docs|logs|archive|leads|saved|existing|past|previous|maybe|please|cancel|stop|if|unless|but|and|or|not|except|later|tomorrow|yesterday|next|every|each|when|after|before|with|without|from|my|our|the|crm|database|compass|today|for|only|that|do|instead|never)\b/.test(m[4] ?? "")) {
    return { kind: "maps", category: m[2] === "leads" ? "businesses" : m[2], area: m[4]?.trim(),
      limit: Number(m[1] ?? 20), noWebsite: !!(m[3] || m[5]) } as const;
  }
  if (/^(?:find|get|search|generate|look for|start|run|more|some|new)\b/.test(text) &&
      /\b(?:leads?|businesses|lead[- ]generation|clinics|gyms|salons|caf[eé]s)\b/.test(text) &&
      !/\b(?:existing|collected|saved|yesterday|crm|compass|status|report|history)\b/.test(text))
    return { kind: "clarify" } as const;
  return null;
}
