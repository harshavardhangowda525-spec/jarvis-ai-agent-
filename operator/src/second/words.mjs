/**
 * "… on my second laptop": what you want done on the second PC. Pure (tested); no imports, so the dashboard,
 * the server and the corner orb all use the same rules.
 */
const PC = "(?:laptop|pc|computer|system|machine)";
const NAME = `(?:(?:my|the|that|our|your)\\s+)?(?:an?\\s*)?(?:second|secondary|2nd|other|another|an\\s*other)\\s+(?:my\\s+)?${PC}|(?:my\\s+)?${PC}\\s+(?:number\\s+)?(?:two|2)`;
const TARGET = new RegExp(`(?:\\b(?:on|in|at|to|from|over on|up on|using)\\s+)?\\b(?:${NAME})\\b`, "i");
/** Naming it as yours (not "should I buy a second laptop?"). */
const YOURS = new RegExp(`\\b(?:(?:on|in|at|to|from|over|using)\\s+(?:${NAME})|(?:my|the|that|our)\\s+(?:an?\\s*)?(?:second|secondary|2nd|other|another)\\s+${PC}|${PC}\\s+(?:number\\s+)?(?:two|2))\\b`, "i");

export const mentionsSecondPc = (t) => YOURS.test(String(t || ""));

const VERB = /^(?:open(?:\s+up)?|launch|start|bring\s+up|pull\s+up|load|show(?:\s+me)?|go\s+to|get)\b/i;
const DO = /^(?:type|write|click|scroll|search|find|play|close|minimi[sz]e|maximi[sz]e|switch|press|change|set|create|make|turn|look|check|read|download|save|rename|move|copy|refresh|reload|zoom|pause|resume|mute|unmute)\b/i;
/** Money and power are never done there by voice. */
const MONEY = /\b(buy|sell|pay|transfer|withdraw|deposit|square\s+off|place\s+(?:an?\s+|the\s+|my\s+)?(?:\w+\s+)?(?:order|trade)|exit\s+(?:my\s+|the\s+)?(?:position|trade)s?)\b/i;
const POWER = /\b(shut\s*down|turn\s+(?:it\s+)?off|switch\s+(?:it\s+)?off|power\s+off|restart|reboot|log\s*out|sign\s*out|format|uninstall|wipe)\b/i;
const FILLER = /^(?:(?:hey|ok|okay|so|and|then|just|please|now|jarvis|buddy|boss|go ahead and|(?:can|could|would|will) you|i want you to|i need you to|you can)[\s,.!]+)+/i;
const tidy = (s) => s.replace(/\s+/g, " ").replace(/^[\s,.!?;:-]+|[\s,.!?;:-]+$/g, "");

/**
 * → null (not for the second PC, or too loose for fixed rules: JARVIS's brain decides)
 * → { kind: "open", names } | { kind: "job", goal } | { kind: "status" } | { kind: "stop" } | { kind: "refuse", why }
 */
export function secondPcCommand(text) {
  const raw = tidy(String(text || ""));
  if (!mentionsSecondPc(raw)) return null;
  if (POWER.test(raw)) return { kind: "refuse", why: "power" };
  const m = raw.match(TARGET);
  const before = tidy(raw.slice(0, m.index)).replace(FILLER, ""), after = tidy(raw.slice(m.index + m[0].length));
  if (/^(?:is|are|check (?:if|whether)|what'?s|what is|how'?s|how is)\b/i.test(before) || (!before && /^(?:is )?(?:on|online|connected|status)$/i.test(after))) {
    return /\b(on|online|connected|working|running|status|doing|happening|ready|up)\b/i.test(`${after} ${before.replace(/^\S+/, "")}`) || !after ? { kind: "status" } : null;
  }
  // an order for each PC in one sentence ("open X on my second laptop and play music here"): the brain sorts it out
  const lead = before.replace(/^(?:open(?:\s+up)?|launch|start|go(?:\s+to)?|switch(?:\s+to)?)$/i, "");
  if (lead && after && !/^(?:for me|please|now|right now|quickly|too|as well|also|jarvis|boss)$/i.test(after)) return null;
  const goal = tidy((lead ? before : `${before} ${after}`).replace(FILLER, "").replace(FILLER, "")).replace(/\s+(?:for me|please|now|right now)$/i, "");
  if (!goal) return null;
  if (/^(?:stop|cancel|stop (?:it|that|working|everything))$/i.test(goal)) return { kind: "stop" };
  if (MONEY.test(goal)) return { kind: "refuse", why: "money" };
  if (VERB.test(goal)) {
    const rest = tidy(goal.replace(VERB, ""));
    if (!rest) return null;
    const names = splitNames(rest);
    return names ? { kind: "open", names } : { kind: "job", goal };
  }
  return DO.test(goal) ? { kind: "job", goal } : null;
}

/** "TradingView and Zerodha" → both names; null when it's more than opening ("Chrome and search for shoes"). */
export function splitNames(s) {
  const parts = s.split(/\s*,\s*(?:and\s+)?|\s+and\s+(?:also\s+)?(?:(?:open(?:\s+up)?|launch|start)\s+)?|\s+or\s+/i).map(cleanName).filter(Boolean);
  if (!parts.length || parts.length > 5) return null;
  if (parts.some((p) => DO.test(p) || p.split(" ").length > 5 || /\b(then|for|with|in|on|to)\b/i.test(p))) return null;
  return parts;
}
const cleanName = (s) => tidy(s).replace(/^(?:(?:a|an|the|my|up)\s+)+/i, "").replace(/\s+(?:accounts?|app|application|website|site|page|dashboard|software)$/i, "").trim();

/** What speech-to-text makes of the names you use most → the address. */
export function knownPlace(name) {
  const n = String(name).toLowerCase().replace(/[^a-z0-9]/g, "");
  if (/^(trad(ing|in|e)views?|tv(chart)?)$/.test(n)) return { url: "https://www.tradingview.com/chart/", label: "TradingView" };
  if (/^(zer[oa]d?h?a|zerodh?a?kite|zerothe|zeroda|zerodha|kite|kitezerodha|xeroda)$/.test(n)) return { url: "https://kite.zerodha.com/", label: "Zerodha" };
  return null;
}
