import { describe, it, expect } from "vitest";
import { splitForTts, joinWavs, sarvamLang } from "@/lib/voice/sarvam";
import { toCloudTask } from "@/lib/cloud/hyperbrowser";

function wav(samples: number[]): Buffer {
  const data = Buffer.from(Int16Array.from(samples).buffer);
  const h = Buffer.alloc(44);
  h.write("RIFF", 0, "ascii"); h.writeUInt32LE(36 + data.length, 4); h.write("WAVE", 8, "ascii");
  h.write("fmt ", 12, "ascii"); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(22050, 24); h.writeUInt32LE(44100, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write("data", 36, "ascii"); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

describe("Sarvam voice helpers", () => {
  it("keeps short text whole and splits long text on sentences under the limit", () => {
    expect(splitForTts("Hello there.", 100)).toEqual(["Hello there."]);
    const long = Array.from({ length: 40 }, (_, i) => `Sentence number ${i} is here.`).join(" ");
    const parts = splitForTts(long, 200);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => p.length <= 200)).toBe(true);
    expect(parts.join(" ").replace(/\s+/g, " ")).toBe(long);
  });
  it("joins WAVs into one valid file", () => {
    const out = joinWavs([wav([1, 2, 3]), wav([4, 5])]);
    expect(out.toString("ascii", 0, 4)).toBe("RIFF");
    expect(out.readUInt32LE(40)).toBe(10);
    expect(out.length).toBe(54);
    expect(out.readUInt32LE(4)).toBe(out.length - 8);
  });
  it("maps languages", () => {
    expect(sarvamLang("kn")).toBe("kn-IN");
    expect(sarvamLang(undefined)).toBe("en-IN");
  });
});

describe("Hyperbrowser cloud task parsing", () => {
  it("reads start and status responses", () => {
    expect(toCloudTask({ jobId: "j1", liveUrl: "https://live.x/1" })).toMatchObject({ id: "j1", status: "pending", liveUrl: "https://live.x/1" });
    const t = toCloudTask({ status: "completed", data: { finalResult: "Found 3 gyms", steps: [1, 2] } }, "j2");
    expect(t).toMatchObject({ id: "j2", status: "completed", result: "Found 3 gyms", steps: 2 });
    expect(toCloudTask({ status: "weird" }, "j3").status).toBe("running");
  });
});
