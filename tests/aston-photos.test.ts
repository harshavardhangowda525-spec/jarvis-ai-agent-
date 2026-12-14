import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { aspectOf, isPhoto, makePhotos } from "@/lib/aston/studio/photos";
import { lowPriority } from "../edith/priority.mjs";
import { imagePrompt, newestImage } from "../edith/codex-bridge.mjs";

const spec = (files: string[]) => ({ assets: files.map((file) => ({ file, description: `photo of ${file}` })) }) as never;

describe("ASTON photos (never avatars)", () => {
  it("writes real photos and keeps the plan", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ph-"));
    const out = await makePhotos(dir, spec(["assets/hero.jpg", "assets/team.jpg"]), { log: () => {}, makers: [async () => Buffer.alloc(5000, 1)] });
    expect(fs.statSync(path.join(dir, "assets/hero.jpg")).size).toBe(5000);
    expect((out as { assets: { file: string }[] }).assets.map((a) => a.file)).toEqual(["assets/hero.jpg", "assets/team.jpg"]);
  });
  it("falls through to the next maker, and a photo nobody can make becomes abstract .svg art", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ph-"));
    let n = 0;
    const out = await makePhotos(dir, spec(["assets/a.jpg", "assets/b.webp"]), { log: () => {}, makers: [async () => null, async () => (n++ ? null : Buffer.alloc(3000, 2))] });
    const files = (out as { assets: { file: string }[] }).assets.map((a) => a.file).sort();
    expect(files.filter((f) => f.endsWith(".svg"))).toHaveLength(1);
    expect(files.filter(isPhoto)).toHaveLength(1);
  });
  it("picks a shape from the description", () => {
    expect(aspectOf("assets/chef.jpg", "the head chef")).toBe("portrait");
    expect(aspectOf("assets/hero.jpg", "the dining room at dusk")).toBe("landscape");
  });
  it("asks Codex for a photorealistic image with no avatars, and finds the newest file it saved", () => {
    expect(imagePrompt("a café", "portrait")).toMatch(/photorealistic only — no illustration, no cartoon, no 3D render, no avatar/);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cx-"));
    fs.writeFileSync(path.join(dir, "old.png"), Buffer.alloc(3000));
    const since = Date.now() + 10;
    const sub = path.join(dir, "s"); fs.mkdirSync(sub);
    fs.writeFileSync(path.join(sub, "new.png"), Buffer.alloc(3000));
    fs.utimesSync(path.join(sub, "new.png"), new Date(since + 1000), new Date(since + 1000));
    expect(newestImage([dir], since)).toBe(path.join(sub, "new.png"));
    expect(newestImage([dir], since + 5000)).toBeNull();
  });
});

describe("AI bridges run below normal priority", () => {
  it("lowers itself unless JARVIS_PRIORITY=normal", () => {
    const calls: number[] = [];
    expect(lowPriority({} as never, ((_: number, p: number) => { calls.push(p); }) as never)).toBe(true);
    expect(calls).toHaveLength(1);
    expect(lowPriority({ JARVIS_PRIORITY: "normal" } as never, (() => { throw new Error("no"); }) as never)).toBe(false);
  });
});
