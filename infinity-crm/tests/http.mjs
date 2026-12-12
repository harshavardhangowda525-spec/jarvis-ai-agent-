import assert from "node:assert/strict";
assert(process.env.LOCAL_ONLY === "true");
let cookie = "",
  token = "";
async function call(path, body, status = 200) {
  const r = await fetch("http://127.0.0.1:3210/api/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      cookie,
      "Content-Type": "application/json",
      ...(path.startsWith("v1")
        ? {
            "X-Service-ID": process.env.INFINITY_CRM_SERVICE_ID,
            Authorization: "Bearer " + token,
          }
        : path === "dispatch"
          ? { Authorization: "Bearer " + process.env.CRON_SECRET }
          : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (r.headers.get("set-cookie"))
    cookie = r.headers.get("set-cookie").split(";")[0];
  const data = await r.json();
  assert.equal(r.status, status, path + " " + data.error);
  console.log(path, status);
  return data;
}
await call("state", null, 401);
await call("login", { password: "wrong" }, 401);
await call("login", { password: process.env.LOCAL_PASSWORD });
const name = "Test-" + Date.now(),
  l = await call("leads", {
    name,
    value: 12000,
    info: { email: name + "@example.com" },
  });
await call(
  "leads",
  { name: "dup", info: { email: name.toUpperCase() + "@example.com" } },
  409,
);
const batch = await call("import", {
  rows: [
    { name, info: { notes: "test" } },
    { name: name + "2", info: {} },
    { name: "", info: {} },
  ],
  mode: "update",
});
assert.equal(batch.created, 1);
assert.equal(batch.updated, 1);
assert.equal(batch.errors.length, 1);
let state = await call("state");
await call("rollback", { id: state.csv_imports[0].id });
state = await call("state");
assert(!state.leads.find((r) => r.name === name + "2"));
assert(!state.leads.find((r) => r.id === l.id).info.notes);
await call("leads/" + l.id, { stage: 5 });
const f = await call("followups", {
  lead: l.id,
  due: new Date().toISOString(),
});
await call("followups/" + f.id, {
  due: new Date(Date.now() + 60000).toISOString(),
});
await call("followups/" + f.id + "/complete", {});
await call("leads/" + l.id, { stage: 10 });
await call("payments", { lead: l.id, amount: 2000, advance: true });
await call("payments", { lead: l.id, amount: 11000 }, 400);
await call("v1/leads", null, 401);
token = (await call("tokens", { scopes: ["leads:read"] })).token;
await call("v1/leads");
await call("v1/revenue", null, 403);
token = (await call("tokens", { scopes: ["reports:read", "finance:read"] }))
  .token;
assert.equal(
  (await call("v1/outstanding")).find((r) => r.id === l.id).balance,
  10000,
);
await call("v1/report");
await call("tokens", { revoke: true });
await call("v1/report", null, 401);
await call("dispatch", {});
await call("logout", {});
