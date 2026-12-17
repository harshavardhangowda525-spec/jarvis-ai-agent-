import { describe, it, expect } from "vitest";
import { DEFAULT_SETTINGS, deliver, mayDo, normalizeSettings, onlySafer, approvalText, inQuiet, type ProactiveSettings } from "@/lib/proactive/policy";

const S = (p: Partial<ProactiveSettings> = {}): ProactiveSettings => ({ ...DEFAULT_SETTINGS, ...p, levels: { ...DEFAULT_SETTINGS.levels, ...(p.levels ?? {}) } });
const tz = "Asia/Kolkata";
const ist = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 17, h - 5, m - 30)); // 17 Dec, IST

describe("Autonomy levels", () => {
  it("prepares by itself, executes only with your yes or a pre-authorised workflow within its limit", () => {
    const s = S();
    expect(mayDo(s, "crm", 2).ok).toBe(true);
    expect(mayDo(s, "crm", 3).ok).toBe(false); // send follow-ups → asks
    expect(mayDo(s, "crm", 3, { approved: true }).ok).toBe(true);
    const auto = S({ levels: { ...DEFAULT_SETTINGS.levels, crm: 4 }, workflows: [{ id: "w1", domain: "crm", action: "send_followup", limitPerDay: 5, conditions: "existing leads only", approvedAt: "" }] });
    expect(mayDo(auto, "crm", 3, { action: "send_followup", doneToday: 4 }).ok).toBe(true);
    expect(mayDo(auto, "crm", 3, { action: "send_followup", doneToday: 5 }).ok).toBe(false);
    expect(mayDo(auto, "crm", 3, { action: "delete_lead" }).ok).toBe(false);
    expect(mayDo(S({ levels: { ...DEFAULT_SETTINGS.levels, market: 1 } }), "market", 2).ok).toBe(false);
  });
  it("unauthorised execution attempt: the emergency stop blocks everything but reading", () => {
    const s = S({ paused: true });
    expect(mayDo(s, "crm", 3, { approved: true }).ok).toBe(false);
    expect(mayDo(s, "market", 2).ok).toBe(false);
    expect(mayDo(s, "crm", 1).ok).toBe(true);
  });
  it("JARVIS can never raise its own permissions, budget or resume itself", () => {
    const cur = S();
    expect(onlySafer(cur, S({ levels: { ...cur.levels, comms: 4 } })).ok).toBe(false);
    expect(onlySafer(cur, S({ dailyAiBudgetUsd: 50 })).ok).toBe(false);
    expect(onlySafer(S({ paused: true }), S({ paused: false })).ok).toBe(false);
    expect(onlySafer(cur, S({ workflows: [{ id: "x", domain: "crm", action: "send", limitPerDay: 99, conditions: "", approvedAt: "" }] })).ok).toBe(false);
    expect(onlySafer(cur, S({ paused: true, levels: { ...cur.levels, crm: 1 } })).ok).toBe(true);
  });
  it("bad stored settings fall back to safe defaults", () => {
    const n = normalizeSettings({ levels: { crm: 9, comms: "4" }, dailyAiBudgetUsd: "lots", paused: "yes" });
    expect(n.levels.crm).toBe(2); expect(n.levels.comms).toBe(4); expect(n.dailyAiBudgetUsd).toBe(1); expect(n.paused).toBe(false);
  });
  it("every approval states action, reason, outcome, systems, risk and reversibility", () => {
    const t = approvalText({ action: "Send 4 follow-ups", reason: "no reply in 5 days", outcome: "replies", systems: ["WhatsApp"], risks: "", reversible: false });
    expect(t).toMatch(/Proposed: Send 4/); expect(t).toMatch(/Reversible: NO/); expect(t).toMatch(/none known/);
  });
});

describe("When JARVIS speaks up", () => {
  const base = { tz, settings: S() };
  it("speaks when free; waits in a call; goes silent when it's late or minor", () => {
    expect(deliver({ priority: 4 }, { ...base, now: ist(11) })).toBe("speak");
    expect(deliver({ priority: 4 }, { ...base, now: ist(11), inCall: true })).toBe("wait");
    expect(deliver({ priority: 4, speakBy: ist(10) }, { ...base, now: ist(11), inCall: true })).toBe("silent");
    expect(deliver({ priority: 2 }, { ...base, now: ist(11) })).toBe("silent");
    expect(deliver({ priority: 4, speakAfter: ist(17, 15) }, { ...base, now: ist(16) })).toBe("wait");
  });
  it("quiet hours and focus mode: only critical gets through", () => {
    expect(inQuiet("22-8", tz, ist(23))).toBe(true);
    expect(deliver({ priority: 4 }, { ...base, now: ist(23) })).toBe("wait");
    expect(deliver({ priority: 5 }, { ...base, now: ist(23) })).toBe("speak");
    const focus = { tz, settings: S({ focusUntil: ist(12).toISOString() }) };
    expect(deliver({ priority: 4 }, { ...focus, now: ist(11) })).toBe("wait");
    expect(deliver({ priority: 5 }, { ...focus, now: ist(11) })).toBe("speak");
  });
  it("away from the laptop → waits; the daily interruption limit makes the rest silent", () => {
    expect(deliver({ priority: 4 }, { ...base, now: ist(11), awayMin: 45 })).toBe("wait");
    const full = { tz, settings: S({ maxInterruptionsPerDay: 2, interruptions: { day: "2026-12-17", count: 2 } }) };
    expect(deliver({ priority: 4 }, { ...full, now: ist(11) })).toBe("silent");
    expect(deliver({ priority: 5 }, { ...full, now: ist(11) })).toBe("speak");
    expect(deliver({ priority: 4 }, { ...full, now: new Date(ist(11).getTime() + 86_400_000) })).toBe("speak"); // new day
  });
});
