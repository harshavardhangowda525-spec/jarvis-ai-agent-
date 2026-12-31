/**
 * For AI plans with a small per-minute allowance (Groq's free tier): send only the tools that fit this
 * message — a core set, plus groups the message (or the recent conversation) is about. Pure (tested).
 */
const CORE = ["proactive", "get_time", "calculator", "memory", "tasks", "notes", "navigate", "open_link", "quick_open", "open_app", "computer_task", "call_me", "call_business", "call_results", "save_contact", "delegate_task", "task_status"];
const GROUPS: [RegExp, string[]][] = [
  [/\b(spotify|music|song|tracks?|playlists?|play|playing|pause|resume|skip|playback|volume)\b/i, ["spotify"]],
  [/\bzepto\b/i, ["zepto", "zepto_order"]],
  [/\b(zerodha|kite|portfolio|holdings?|positions?|p ?& ?l|pnl|my (stocks|shares|trades?|investments?)|units?|risk|reward|r ?: ?r|stop ?loss|lacking|improve (my )?trad|review my trad|trading|trader)\b/i, ["zerodha", "trade_risk", "trade_coach", "market_page"]],
  [/\b(pay|payee|send money|transfer|payout)\b/i, ["pay", "payee_add"]],
  [/\b(leads? now|find (me )?(some )?leads|places key|get (me )?(some )?leads|test the (places|maps) key)\b/i, ["leads_now"]],
  [/\b(infinity|iwa|our (company|services?|prices?|pricing|packages?|policy|policies)|company|orbit|packages?|pricing|price list|rate card|how much (do|does|is|for)|charge for|mission|vision|founder|maintenance plan|payment terms|revisions?)\b/i, ["company_info"]],
  [/\b(swiggy|instamart|dineout|scenes|food|groceries|grocery|order|cart|delivery|book a table|restaurants?|menu|coffee|tea|biryani|pizza|burger|dosa|milk|place (it|the order)|yes,? place)\b/i, ["swiggy", "swiggy_order"]],
  [/\b(business work|leads?|crm|prospects?|google maps|gyms?|salons?|caf[eé]s?|clinics?|restaurants?|call (my |the |today'?s )?(leads|clients|list)|calling hours|follow.?ups?|overnight|every night|nightly)\b/i, ["compass", "crm_find_leads", "crm_nightly_leads", "crm_leads", "crm_update", "crm_add", "crm_plan_calls"]],
  [/\b(portal|projects?|clients?|invoices?|owes?|owed|payments?|milestones?|proposals?|client messages?|price list|what do we charge|demo|preview|changes?|tweaks?)\b/i, ["portal_overview", "portal_project", "portal_reply", "portal_proposal_draft", "portal_price_list", "portal_preview_publish"]],
  [/\b(stocks?|shares?|markets?|nifty|sensex|trading|trades?|charts?|crypto|bitcoin|mike)\b/i, ["market_page", "mike_market_summary", "mike_chart", "trading_review"]],
  [/\b(news|business (environment|intel)|intel|opportunit(y|ies)|briefing)\b/i, ["business_intel"]],
  [/\b(websites?|demos?|aston|landing page|site)\b/i, ["aston_demo", "website_project"]],
  [/\b(quot(e|es|ation|ations)|estimates?|proposals?|pdf)\b/i, ["quotation_prepare", "quotation_whatsapp"]],
  [/\b(whats ?app|wa|message (him|her|them|the client))\b/i, ["whatsapp_send", "whatsapp_inbox", "whatsapp_connect", "quotation_whatsapp"]],
  [/\b(nifty|bees|beast|niftybees|chart|stop ?loss|entry|target|prediction|trade|candles?|15 ?min(ute)?|analysis)\b/i, ["market_page", "chart_prediction"]],
  [/\b(scripts?|teleprompter|prompter|calling script|call script|what (do|should) i say)\b/i, ["script_write", "script_open"]],
  [/\b(founder videos?|reels?|instagram (queue|post|posts|upload)|queued|caption|post(ed|ing)? (it )?(on|to) (insta|instagram))\b/i, ["instagram_queue"]],
  [/\b(near(est|by| me)?|close by|closest|around (me|here)|cafes?|cafés?|restaurants?|coffee shops?|how far|distance|satellite|zoom (in|into)|the (first|second|third|fourth|fifth|last) one|map|globe|walk there|drive there)\b/i, ["geo_nearby", "geo_focus"]],
  [/\b(outreach|dms?|direct messages?|instagram|insta|cold (message|text)|message (the |my |new |all )?leads|send them|approve (the )?(drafts|outreach))\b/i, ["outreach_draft", "outreach_send", "outreach_status", "instagram_connect"]],
  [/\b(pulse)\b/i, ["pulse"]],
  [/\b(insta(gram)?|ig|reels?|posts?|captions?|kill switch|dry run|trending|bottleneck|ideas?|swipe|break ?down|new lead from)\b/i, ["instagram_manager"]],
  [/\b(3d|friday|blender|model of)\b/i, ["friday_model"]],
  [/\b(razorpay|payments?|paid|money|revenue|earn(ed|ings)?|made today|owes?|owed|payment links?|payouts?|pay (the |my )?(vendor|freelancer|supplier)|upi)\b/i, ["razorpay_summary", "razorpay_payment_link", "razorpay_payout_request"]],
  [/\b(yesterday|catch me up|daddy'?s home|i'?m home|welcome home|what happened|report)\b/i, ["welcome_home_report"]],
  [/\b(nios|exams?|notices?|admission)\b/i, ["nios"]],
  [/\b(marketing plan|daily plan|today'?s plan|posts? plan)\b/i, ["daily_plan"]],
  [/\b(activity|what (did|have) you (do|done)|history|log)\b/i, ["activity"]],
  [/\b(rubin|robin|sales report)\b/i, ["robin_report"]],
  [/\b(tasks?|jobs?|agents?|stop|pause|cancel)\b/i, ["task_control"]],
  [/\b(open|launch|start)\b/i, ["open_app"]],
  [/\b(second|secondary|2nd|other|another)\s+(laptop|pc|computer|system|machine)\b/i, ["second_pc"]],
];

export function pickTools<T extends { name: string }>(tools: T[], message: string, recent: string[] = []): T[] {
  const text = [message, ...recent.slice(-2)].join("\n");
  const want = new Set(CORE);
  for (const [re, names] of GROUPS) if (re.test(text)) for (const n of names) want.add(n);
  const picked = tools.filter((t) => want.has(t.name));
  return picked.length ? picked : tools;
}

/** Tool parameters without their long descriptions (names, types and enums stay). Pure (tested). */
export function stripSchema(o: unknown): unknown {
  if (Array.isArray(o)) return o.map(stripSchema);
  if (o && typeof o === "object") return Object.fromEntries(Object.entries(o as Record<string, unknown>).filter(([k]) => k !== "description" && k !== "examples").map(([k, v]) => [k, stripSchema(v)]));
  return o;
}

/** The smallest useful set (a retry after "request too large"): what THIS message is about + a few basics. Pure (tested). */
export function pickToolsLean<T extends { name: string }>(tools: T[], message: string): T[] {
  const want = new Set(["get_time", "memory", "tasks", "navigate", "computer_task"]);
  for (const [re, names] of GROUPS) if (re.test(message)) for (const n of names) want.add(n);
  return tools.filter((t) => want.has(t.name));
}
