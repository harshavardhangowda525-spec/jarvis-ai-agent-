import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import { isLocked, order, readModels, sources, switchOff, toD1 } from "../scripts/neon-to-d1.mjs";
import { INLINE_MAX, PART_BYTES, joinBlob, readMarker, splitBlob } from "@/lib/blob-parts.mjs";
import { getDb, isDbConfigured } from "@/lib/db";

describe("moving the old database to Cloudflare", () => {
  it("dates stay in UTC whatever this PC's time zone is", () => {
    const tz = process.env.TZ;
    process.env.TZ = "Asia/Kolkata";
    try { expect(toD1("2026-12-01 10:00:00.123", "date")).toBe("2026-12-01T10:00:00.123+00:00"); } finally { if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz; }
    expect(toD1("2026-12-01 15:30:00+05:30", "date")).toBe("2026-12-01T10:00:00.000+00:00");
    expect(toD1(null, "json")).toBeNull();
    expect(toD1(["a", "b"], "json")).toBe('["a","b"]');
  });

  it("parents are copied before the records that point to them, for the whole schema", () => {
    const models = readModels(fs.readFileSync("prisma/schema.prisma", "utf8")), list = order(models);
    expect(list).toHaveLength(models.size);
    for (const [name, m] of models) { expect(m.id, name).toBeTruthy(); for (const p of m.refs.values()) expect(list.indexOf(p), `${p} before ${name}`).toBeLessThan(list.indexOf(name)); }
  });

  it("nothing that was waiting to go out can go out by itself after the copy", () => {
    expect(switchOff("OutreachMessage", { status: "approved" }).status).toBe("draft");
    expect(switchOff("ProspectCall", { status: "approved" }).status).toBe("proposed");
    expect(switchOff("PersonalCall", { status: "queued" }).status).toBe("failed");
    expect(switchOff("IgPost", { status: "scheduled" }).status).toBe("held");
    expect(switchOff("AgentJob", { status: "assigned" }).status).toBe("cancelled");
    expect(switchOff("PulseLog", { status: "queued" }).status).toBe("uncertain");
    expect(switchOff("Integration", { provider: "whatsapp_web", metadata: { queue: [{ to: "x" }], count: 2 } }).metadata).toEqual({ queue: [], count: 2 });
    expect(switchOff("Integration", { provider: "content_queue", metadata: { items: [{ id: 1, status: "scheduled" }, { id: 2, status: "posted" }] } }).metadata.items.map((i: { status: string }) => i.status)).toEqual(["cancelled", "posted"]);
    const sent = { status: "sent" };
    expect(switchOff("OutreachMessage", sent)).toBe(sent);
  });

  it("the newest old database goes first; Neon's lock is recognised", () => {
    expect(sources({ OLD_DATABASE_URL: "postgresql://b", DATABASE_URL: "postgresql://a" }).map((s) => s.name)).toEqual(["DATABASE_URL", "OLD_DATABASE_URL"]);
    expect(sources({ DATABASE_URL: "" })).toEqual([]);
    expect(isLocked(new Error("Your account or project has exceeded the quota."))).toBe(true);
    expect(isLocked(new Error("password authentication failed"))).toBe(false);
  });
});

describe("files too big for one Cloudflare value", () => {
  const big = new Uint8Array(PART_BYTES * 2 + 5).map((_, i) => (i * 31) % 251);
  it("split and joined back exactly; a missing piece is an error, never a broken file", () => {
    const { marker, parts } = splitBlob("m1", big), mark = readMarker(marker)!;
    expect(parts).toHaveLength(3);
    expect(Buffer.compare(Buffer.from(joinBlob(mark, [...parts].reverse())), Buffer.from(big))).toBe(0);
    expect(() => joinBlob(mark, parts.slice(1))).toThrow(/missing/);
    expect(readMarker(new Uint8Array([1, 2, 3]))).toBeNull();
  });

  const d = isDbConfigured ? describe : describe.skip;
  d("in the database", () => {
    let userId = "";
    beforeAll(async () => { userId = (await getDb().user.create({ data: { email: `blob-${Date.now()}@test.local`, passwordHash: "x" } as never })).id; });
    afterAll(async () => { await getDb().user.deleteMany({ where: { id: userId } }); });
    it("a big video is saved, read and removed like any other", async () => {
      const db = getDb();
      expect(big.length).toBeGreaterThan(INLINE_MAX);
      const m = await db.evMedia.create({ data: { userId, mimeType: "video/mp4", data: big, prompt: "t" }, select: { id: true } });
      expect(await db.blobPart.count({ where: { ownerId: m.id } })).toBe(3);
      const got = await db.evMedia.findUnique({ where: { id: m.id }, select: { data: true } });
      expect(Buffer.compare(Buffer.from(got!.data), Buffer.from(big))).toBe(0);
      await db.blobPart.updateMany({ where: { ownerId: m.id }, data: { createdAt: new Date(Date.now() - 2 * 3600_000) } });
      await db.evMedia.delete({ where: { id: m.id } });
      expect(await db.blobPart.count({ where: { ownerId: m.id } })).toBe(0);
    });
  });
});
