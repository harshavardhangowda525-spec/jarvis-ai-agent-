import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
vi.mock("server-only", () => ({}));

describe("quotation PDF", () => {
  it("renders the modern design (gradient hero, cards, total card)", async () => {
    const { quotationPdf } = await import("@/lib/robin/pdf");
    const bytes = await quotationPdf({
      number: "Q-2026-014", createdAt: new Date("2026-12-10"), validUntil: new Date("2026-12-24"), status: "draft", currency: "INR",
      businessName: "Bean Story Café", clientName: "Ravi Kumar", address: "12th Main, Indiranagar, Bengaluru", phone: "+91 98450 00000", email: "ravi@example.com",
      items: [
        { service: "Website design & development", description: "5 pages, modern textures, motion graphics, mobile-first", quantity: 1, unitPrice: 35000, amount: 35000 },
        { service: "Google Business Profile setup", description: null, quantity: 1, unitPrice: 5000, amount: 5000 },
        { service: "Hosting & maintenance (yearly)", description: "Domain, SSL, backups, small updates", quantity: 1, unitPrice: 8000, amount: 8000 },
      ],
      subtotal: 48000, discount: 3000, taxPct: 18, taxAmount: 8100, total: 53100,
      paymentTerms: "50% to start, 50% on launch.", notes: "Prices valid for 14 days.",
      company: { companyName: "Infinity Web & Apps", companyAddress: "Bengaluru, India", companyPhone: "+91 90000 00000", companyEmail: "hello@example.com" } as never,
    } as never);
    expect(Buffer.from(bytes).subarray(0, 5).toString()).toBe("%PDF-");
    if (process.env.QUOTE_PDF_OUT) fs.writeFileSync(process.env.QUOTE_PDF_OUT, bytes);
  });
});
