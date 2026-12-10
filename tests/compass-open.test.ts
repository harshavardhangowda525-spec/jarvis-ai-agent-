import { describe, it, expect, vi } from "vitest";
import { compassLogin, isOpenCompass, CompassOpener } from "../operator/src/crm/compass.mjs";
import { OPEN_COMPASS } from "../operator/src/desktop/worker.mjs";
vi.mock("server-only", () => ({}));

describe("open Compass, signed in", () => {
  it("reads the login from .env.local", () => {
    const c = compassLogin({} as never, () => 'X=1\nCOMPASS_EMAIL=me@x.com\nCOMPASS_PASSWORD="p@ss word"\n');
    expect(c).toEqual({ site: "https://infinity-compass.lovable.app", email: "me@x.com", password: "p@ss word" });
    expect(compassLogin({ COMPASS_EMAIL: "a", COMPASS_PASSWORD: "b", COMPASS_SITE_URL: "https://c.app/" } as never, () => "").site).toBe("https://c.app");
  });
  it("knows the words", () => {
    expect(isOpenCompass("open Compass")).toBe(true);
    expect(isOpenCompass("pull up my CRM")).toBe(true);
    expect(isOpenCompass("add Ravi to the crm")).toBe(false);
  });
  it("server and laptop agree on the job", async () => {
    const { OPEN_COMPASS_GOAL } = await import("../src/lib/tools/compass-summary");
    expect(OPEN_COMPASS_GOAL).toBe(OPEN_COMPASS);
  });
  it("fills the login and submits", async () => {
    const filled: string[] = [];
    let gone = false;
    const el = (v: string) => ({ fill: async (x: string) => { filled.push(`${v}=${x}`); }, press: async () => { gone = true; } });
    const submit = { first() { return this; }, or() { return this; }, isVisible: async () => true, click: async () => { gone = true; } };
    const page = {
      bringToFront: async () => {}, goto: vi.fn(async () => {}),
      waitForSelector: async (_s: string, o?: { state?: string }) => (o?.state === "detached" ? (gone ? true : Promise.reject(new Error("t"))) : el("pass")),
      $: async () => el("email"), locator: () => submit, getByRole: () => submit,
    };
    const o = new CompassOpener({ mgr: { newPage: async () => page } as never, login: () => ({ site: "https://c.app", email: "me@x.com", password: "pw" }) });
    const r = await o.open();
    expect(page.goto).toHaveBeenCalledWith("https://c.app", expect.anything());
    expect(filled).toEqual(["email=me@x.com", "pass=pw"]);
    expect(r).toEqual({ ok: true, note: "Compass is open and you're signed in." });
  });
});
