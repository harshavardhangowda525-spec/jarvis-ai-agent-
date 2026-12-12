import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import vm from "node:vm";
import { readFileSync } from "node:fs";
test("notification opens correct record", async () => {
  const handlers: any = {};
  let url = "",
    payload: any;
  vm.runInNewContext(readFileSync("public/sw.js", "utf8"), {
    self: {
      addEventListener: (k: string, f: any) => (handlers[k] = f),
      registration: { showNotification: (t: string, p: any) => (payload = p) },
    },
    clients: { openWindow: (s: string) => (url = s) },
  });
  handlers.push({
    data: { json: () => ({ lead: "test-key", id: "event", title: "Due" }) },
    waitUntil: () => {},
  });
  handlers.notificationclick({
    notification: { ...payload, close: () => {} },
    waitUntil: () => {},
  });
  assert.equal(url, "/?lead=test-key");
});
test("transactional outbox, simulated failure, idempotent retry and signature", async () => {
  process.env.LOCAL_ONLY = "true";
  process.env.WEBHOOK_URL = "https://receiver.invalid";
  process.env.INFINITY_CRM_WEBHOOK_SECRET = "test-secret";
  const { transaction } = await import("../lib/db");
  const { action } = await import("../lib/actions");
  const { dispatch } = await import("../lib/dispatch");
  await transaction(async (q) => {
    const [u] = await q("select * from profiles");
    await action(q, u, "leads", { name: "test" }, false);
  });
  const orig = global.fetch;
  let n = 0,
    id = "";
  global.fetch = async (url: any, opt: any) => {
    const h = opt.headers;
    assert.equal(
      h["X-Signature"],
      createHmac("sha256", "test-secret")
        .update(h["X-Timestamp"] + "." + opt.body)
        .digest("hex"),
    );
    if (id) assert.equal(h["Idempotency-Key"], id);
    id = h["Idempotency-Key"];
    return new Response(null, { status: ++n === 1 ? 503 : 204 });
  };
  try {
    assert.equal((await dispatch()).failed, 1);
    assert.equal((await dispatch()).sent, 0);
    await transaction((q) => q("update webhook_events set info=info-'next'"));
    assert.equal((await dispatch()).sent, 1);
    assert.equal((await dispatch()).sent, 0);
    assert.equal(n, 2);
  } finally {
    global.fetch = orig;
  }
});
