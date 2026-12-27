import { describe, expect, it } from "vitest";
import { backupDue, callbackText, checkSlot, freeShare, hungUpEarly, isMissedCall, keysDue, machineOnline, nudgeText } from "@/lib/addons/rules";
import { backupName, toPrune } from "../operator/src/desktop/watchdog.mjs";

const ist = (s: string) => new Date(Date.parse(`${s}+05:30`));

describe("add-ons rules", () => {
  it("runs the check at 8 am and 8 pm, once each", () => {
    expect(checkSlot(undefined, ist("2026-12-27T07:59:00"))).toBeNull();
    expect(checkSlot(undefined, ist("2026-12-27T08:05:00"))).toBe("2026-12-27 am");
    expect(checkSlot("2026-12-27 am", ist("2026-12-27T13:00:00"))).toBeNull();
    expect(checkSlot("2026-12-27 am", ist("2026-12-27T20:01:00"))).toBe("2026-12-27 pm");
  });
  it("spots WhatsApp missed calls and callers who hung up", () => {
    expect(isMissedCall("Missed voice call")).toBe(true);
    expect(isMissedCall("Missed video call at 10:14")).toBe(true);
    expect(isMissedCall("I missed the deadline")).toBe(false);
    expect(hungUpEarly([], 6)).toBe(true);
    expect(hungUpEarly([{ role: "user", en_text: "Hi, I need a website" }], 40)).toBe(false);
    expect(hungUpEarly([{ role: "agent", en_text: "Hello" }], 60)).toBe(false);
  });
  it("writes polite messages without numbers as names and without prices", () => {
    expect(callbackText("Ravi Kumar")).toMatch(/^Hi Ravi, sorry I missed your call/);
    expect(callbackText("+919845012345")).toMatch(/^Hi, sorry/);
    expect(nudgeText("Sharma Clinic")).toMatch(/^Hi Sharma,/);
    expect(callbackText("x") + nudgeText("y")).not.toMatch(/₹|price|cost/i);
  });
  it("backs up once a night after 2 am", () => {
    expect(backupDue(undefined, ist("2026-12-27T01:00:00"))).toBe(false);
    expect(backupDue(undefined, ist("2026-12-27T02:10:00"))).toBe(true);
    expect(backupDue(ist("2026-12-27T02:10:00").toISOString(), ist("2026-12-27T15:00:00"))).toBe(false);
    expect(backupDue(ist("2026-12-27T02:10:00").toISOString(), ist("2026-12-28T02:05:00"))).toBe(true);
  });
  it("machines, keys and the free share", () => {
    const now = Date.now();
    expect(machineOnline(new Date(now - 4 * 60_000).toISOString(), now)).toBe(true);
    expect(machineOnline(new Date(now - 20 * 60_000).toISOString(), now)).toBe(false);
    expect(keysDue(undefined)).toBe(true);
    expect(keysDue(new Date().toISOString())).toBe(false);
    expect(freeShare([{ provider: "claude", calls: 70, costUsd: 0 }, { provider: "aicredits", calls: 30, costUsd: 2 }])).toBe(70);
    expect(freeShare([])).toBe(0);
  });
  it("keeps only the newest 30 backups on disk", () => {
    const names = Array.from({ length: 33 }, (_, i) => backupName(new Date(Date.UTC(2026, 0, i + 1))));
    const gone = toPrune([...names, "notes.txt"]);
    expect(gone).toHaveLength(3);
    expect(gone).toContain(names[0]);
    expect(gone).not.toContain(names[32]);
  });
});
