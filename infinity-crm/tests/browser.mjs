import binary from "@sparticuz/chromium";
import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || (await binary.executablePath()),
  args: binary.args,
});
try {
  const p = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  p.setDefaultTimeout(6000);
  p.on("pageerror", (e) => console.error(e.message));
  p.on("console", (m) => {
    if (m.type() === "error") console.log(m.text().slice(0, 200));
  });
  await p.goto("http://127.0.0.1:3210");
  await p.locator("[name=password]").fill(process.env.LOCAL_PASSWORD);
  await p.getByText("Sign in", { exact: true }).click();
  await p.getByText("Total leads").waitFor({ timeout: 12000 });
  await p.waitForTimeout(1300);
  await p.screenshot({ path: "../dashboard.png" });
  await p.setViewportSize({ width: 390, height: 844 });
  await p.waitForTimeout(450);
  await p.screenshot({ path: "../mobile.png" });
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= 390));
  console.log("Dashboard and mobile width OK");
  await p.getByText("Add lead", { exact: true }).first().click();
  await p.getByLabel("Business name").fill("QA " + Date.now());
  await p.getByText("Save lead").click();
  await p.getByText("Saved", { exact: true }).waitFor({ timeout: 7000 });
  await p.locator("nav").getByText("Leads").click();
  await p.locator(".name").first().click();
  await p.locator(".modal select").first().selectOption("4");
  await p.getByText("Save lead").click();
  await p.locator(".modal").waitFor({ state: "hidden", timeout: 5000 });
  console.log("Mobile add and stage edit OK");
  console.log(
    await p.evaluate(async () => {
      const r = await navigator.serviceWorker.ready;
      return r.active.state;
    }),
  );
  await p.reload();
  await p.context().setOffline(true);
  await p.reload();
  console.log(
    await p
      .locator("body")
      .innerText()
      .then((s) => s.slice(0, 70)),
  );
} finally {
  await browser.close();
}
