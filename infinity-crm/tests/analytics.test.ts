import test from "node:test";
import assert from "node:assert/strict";
import { indexData, analyze, weighted, series } from "../lib/analytics";
import { accounts } from "../lib/model";
const stamp = "2026-12-18T18:30:00Z";
const entry = { lead: "a", created_at: stamp };
function fixture() {
  return {
    leads: [
      {
        id: "a",
        info: { service: "SEO", source: "Referral", agreed: 500 },
        stage: 10,
        value: 600,
        created_at: stamp,
      },
      {
        id: "b",
        info: {},
        stage: 1,
        value: 200,
        created_at: "2026-12-18T18:29:59Z",
      },
    ],
    clients: [entry],
    payments: [
      { ...entry, amount: 110 },
      { ...entry, amount: 90 },
    ],
    meetings: [entry],
    quotations: [entry],
    activities: [
      { ...entry, info: { type: "Call" } },
      { ...entry, created_at: "2026-12-19T07:00:00Z", info: { type: "Email" } },
    ],
    lead_status_history: [{ ...entry, info: { to: 4 } }],
    followups: [{ ...entry, completed: stamp }],
  };
}
const today = (d = fixture()) =>
  analyze(indexData(d), "2026-12-19", "2026-12-19");
test("IST date boundary, receipts, current balance and acquisition cohort", () => {
  const a = today();
  assert.deepEqual(a.cur.stats, [500, 1, 1, 100, 200, 300, 1, 200]);
  assert.equal(a.prev.leads[0].id, "b");
  assert.equal(accounts(fixture())[0].balance, 300);
  assert.equal(a.services[0].collected, 200);
  assert.equal(a.sources[0].wins, 1);
  assert.equal(series(a, "Monthly")[0].values[11], 1);
});
test("only evidenced funnel stages count and late emails get no attribution", () => {
  const d = fixture(),
    a = today(d);
  assert.deepEqual(
    a.funnel.map((r) => r.length),
    [1, 1, 1, 1, 1, 1],
  );
  assert.equal(a.contacts[1].wins, 0);
  assert.equal(a.contacts[0].wins, 1);
  const withoutMeetings = { ...d, meetings: [] };
  assert.deepEqual(
    today(withoutMeetings).funnel.map((r) => r.length),
    [1, 1, 1, 0, 0, 0],
  );
});
test("missing probability or denominator is unavailable", () => {
  const x = indexData(fixture());
  assert.equal(weighted(x.active, undefined), null);
  assert.equal(weighted(x.active, [0, 110]), null);
  assert.equal(weighted(x.active, [0, 25]), 50);
  assert.equal(analyze(x, "2026-11-01", "2026-11-30").cur.stats[3], null);
  assert.throws(() => analyze(x, "2026-12-19", "2026-11-30"));
});
