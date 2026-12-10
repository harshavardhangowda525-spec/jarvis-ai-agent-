import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/ai/brain", () => ({ getLiveBrain: async () => null }));
vi.mock("@/lib/ai/agent", () => ({ agentConfigs: () => ({ configs: [] }) }));

describe("ASTON gets an elaborate, modern brief", () => {
  it("uses JARVIS's write-up plus the modern textures / motion standard", async () => {
    const { websiteBrief } = await import("@/lib/aston/website-brief");
    const long = "PROJECT\n" + "A premium café site. ".repeat(40);
    const r = await websiteBrief("u", "website for Bean Story café", "Bean Story", async () => long);
    expect(r.written).toBe("ai");
    expect(r.brief.startsWith("PROJECT")).toBe(true);
    expect(r.brief).toMatch(/MODERN TEXTURES/);
    expect(r.brief).toMatch(/MOTION GRAPHICS/);
  });
  it("falls back to a full template when the AI is unavailable", async () => {
    const { websiteBrief } = await import("@/lib/aston/website-brief");
    const r = await websiteBrief("u", "gym website in HSR", "Iron Temple", async () => { throw new Error("down"); });
    expect(r.written).toBe("template");
    expect(r.brief).toMatch(/Iron Temple/);
    expect(r.brief).toMatch(/PAGE-BY-PAGE SECTIONS/);
    expect(r.brief).toMatch(/grain|feTurbulence/);
  });
  it("the code prompt always carries the craft standard", async () => {
    const { codeSystemPrompt } = await import("@/lib/aston/studio/prompt");
    expect(codeSystemPrompt({ style: "x" } as never)).toMatch(/MOTION GRAPHICS/);
  });
});

describe("quotations and WhatsApp", () => {
  it("picks the quotation tools when you talk about quotes / WhatsApp", async () => {
    const { pickTools } = await import("@/lib/ai/tool-pick");
    const tools = ["quotation_prepare", "quotation_whatsapp", "whatsapp_send", "get_time"].map((name) => ({ name }));
    expect(pickTools(tools, "prepare a quotation for Bean Story").map((t) => t.name)).toContain("quotation_prepare");
    expect(pickTools(tools, "send it to him on WhatsApp").map((t) => t.name)).toContain("quotation_whatsapp");
  });
  it("names the attachment safely on the laptop", async () => {
    const { docName } = await import("../operator/src/whatsapp/web.mjs");
    expect(docName("Q-2026-014-Bean Story/Café.pdf")).toBe("Q-2026-014-Bean-Story-Caf-.pdf");
    expect(docName("")).toBe("document.pdf");
  });
});
