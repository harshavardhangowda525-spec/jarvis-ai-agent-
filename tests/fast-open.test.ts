import { describe, expect, it } from "vitest";
import { parseBrowserSearch, parseOpenApp } from "@/lib/local-apps";
import { userAlias, browserBookmarks } from "../edith/src/apps.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { needsLite } from "@/lib/perf";

describe("instant browser search", () => {
  it("reads 'open Chrome and search for …'", () => {
    expect(parseBrowserSearch("Jarvis, open Chrome and search for running shoes")).toEqual({ browser: "chrome", query: "running shoes" });
    expect(parseBrowserSearch("open up edge and search pizza near me")).toEqual({ browser: "edge", query: "pizza near me" });
    expect(parseBrowserSearch("search for cafes in Indiranagar on chrome")).toEqual({ browser: "chrome", query: "cafes in Indiranagar" });
    expect(parseBrowserSearch("google the weather in Goa")).toEqual({ query: "the weather in Goa" });
    expect(parseBrowserSearch("open Spotify")).toBeNull();
  });
});

describe("my CRM = Business Analyzer", () => {
  it("'open my CRM' is an app request, and the laptop maps it", () => {
    expect(parseOpenApp("Jarvis, pull up my CRM")).toEqual(["CRM"]);
    expect(userAlias("CRM", {} as NodeJS.ProcessEnv)).toBe("Business Analyzer");
    expect(userAlias("books", { ULTRON_APP_ALIASES: "books=Tally; crm=HubSpot" } as unknown as NodeJS.ProcessEnv)).toBe("Tally");
    expect(userAlias("crm", { ULTRON_APP_ALIASES: "crm=HubSpot" } as unknown as NodeJS.ProcessEnv)).toBe("HubSpot");
    expect(userAlias("spotify", {} as NodeJS.ProcessEnv)).toBeNull();
  });
  it("finds Chrome / Edge shortcuts (bookmarks)", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "bm-"));
    const local = path.join(home, "local");
    const prof = process.platform === "win32" ? path.join(local, "Google", "Chrome", "User Data", "Default")
      : process.platform === "darwin" ? path.join(home, "Library", "Application Support", "Google", "Chrome", "Default") : path.join(home, ".config", "google-chrome", "Default");
    fs.mkdirSync(prof, { recursive: true });
    fs.writeFileSync(path.join(prof, "Bookmarks"), JSON.stringify({ roots: { bookmark_bar: { type: "folder", children: [{ type: "url", name: "Business Analyzer", url: "https://crm.example.com/" }] } } }));
    expect(browserBookmarks(home, local)).toEqual([{ name: "Business Analyzer", url: "https://crm.example.com/", browser: "chrome" }]);
  });
});

describe("lite rendering", () => {
  it("switches on for slow frames or tiny CPUs", () => {
    expect(needsLite(30)).toBe(true);
    expect(needsLite(58, 8)).toBe(false);
    expect(needsLite(58, 2)).toBe(true);
  });
});

import { withClaude } from "@/lib/ai/agent";
describe("Claude on the PC as backup brain", () => {
  it("goes right after Groq", () => expect(withClaude(["groq", "gemini"], { all: false, fallback: true })).toEqual(["groq", "claude", "gemini"]));
  it("goes first with CLAUDE_FOR_ALL_AGENTS", () => expect(withClaude(["groq", "gemini"], { all: true, fallback: true })).toEqual(["claude", "groq", "gemini"]));
  it("off leaves lists alone; existing claude kept where it is", () => {
    expect(withClaude(["groq", "gemini"], { all: false, fallback: false })).toEqual(["groq", "gemini"]);
    expect(withClaude(["claude", "groq"], { all: false, fallback: true })).toEqual(["claude", "groq"]);
    expect(withClaude(["auto"], { all: false, fallback: true })).toEqual(["auto"]);
  });
});
