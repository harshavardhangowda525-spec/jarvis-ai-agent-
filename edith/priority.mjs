import os from "node:os";

/**
 * The AI bridges run "below normal": every claude / codex / gemini run they start inherits it, so a
 * website build only uses the CPU your own apps aren't using — the laptop stays smooth while ASTON works.
 * JARVIS_PRIORITY=normal turns it off. Returns whether it was lowered.
 */
export function lowPriority(env = process.env, set = os.setPriority) {
  if (/^normal$/i.test(String(env.JARVIS_PRIORITY ?? "").trim())) return false;
  try { set(0, os.constants.priority.PRIORITY_BELOW_NORMAL); return true; } catch { return false; }
}
