import test from "node:test";
import assert from "node:assert/strict";
import Papa from "papaparse";
import { convert, suggest, csv } from "../lib/csv";
import { score, identity } from "../lib/model";
import { sign } from "../lib/dispatch";
import { createHmac } from "node:crypto";
for (const sample of [
  'Business Name,Mobile,Next Follow Up,Notes,Other\nExample,+91 9988776655,14/12/2026 10:30,"a,b",test',
  "Company;Phone Number;Follow-up;Notes;Other\nExample;9988776655;2026-12-14T10:30;a;test",
]) {
  test("CSV " + sample.slice(0, 12), () => {
    const data = Papa.parse(sample, { header: true });
    const [l] = convert(
      data.data,
      Object.fromEntries(data.meta.fields!.map((k) => [k, suggest(k)])),
      [],
    );
    assert.equal(l.due, "2026-12-14T05:00:00.000Z");
    assert.equal(l.info.custom.Other, "test");
    assert(identity(l, { name: "x", info: { phone: "9988776655" } }));
  });
}
test("invalid dates and fields", () => {
  for (const x of [
    { phone: "bad" },
    { email: "bad" },
    { due: "31/02/2026" },
    { stage: "unknown" },
  ])
    assert(
      convert(
        [{ name: "x", ...x }],
        {
          name: "name",
          phone: "phone",
          email: "email",
          due: "due",
          stage: "stage",
        },
        [],
      )[0].error,
    );
});
test("formula escape", () => assert(csv([{ name: "=3+1" }]).includes("'=3+1")));
test("no assumed interest", () =>
  assert.equal(score({ stage: 0, info: {} }).n, 0));
test("signature matches receiver", () =>
  assert.equal(
    sign("secret", "12", "{}"),
    createHmac("sha256", "secret").update("12.{}").digest("hex"),
  ));
