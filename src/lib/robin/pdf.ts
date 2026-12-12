import "server-only";
import fs from "node:fs";
import path from "node:path";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { money, type RobinSettings } from "./types";

/**
 * A clean, professional A4 quotation PDF built from the real quotation record.
 * Uses the bundled Inter font (it has the ₹ sign). Nothing in it is invented:
 * empty company details are simply left out.
 */

export interface QuotePdfInput {
  number: string;
  createdAt: Date;
  validUntil: Date | null;
  status: string;
  currency: string;
  businessName: string;
  clientName: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  items: { service: string; description: string | null; quantity: number; unitPrice: number; amount: number }[];
  subtotal: number;
  discount: number;
  taxPct: number;
  taxAmount: number;
  total: number;
  paymentTerms: string | null;
  notes: string | null;
  company: Pick<RobinSettings, "companyName" | "companyPhone" | "companyEmail" | "companyAddress">;
}

let fontCache: { regular: Buffer; bold: Buffer } | null = null;
function fonts() {
  if (fontCache) return fontCache;
  const dir = path.join(process.cwd(), "assets", "fonts");
  fontCache = { regular: fs.readFileSync(path.join(dir, "Inter-Medium.ttf")), bold: fs.readFileSync(path.join(dir, "InterDisplay-ExtraBold.ttf")) };
  return fontCache;
}

const INK = rgb(0.07, 0.09, 0.12);
const MUTED = rgb(0.42, 0.46, 0.52);
const LINE = rgb(0.88, 0.9, 0.93);
const ACCENT = rgb(0.18, 0.62, 0.95);
const WHITE = rgb(1, 1, 1);
const NIGHT = rgb(0.035, 0.05, 0.11);
// the hero's gradient: deep navy → indigo → teal
const GRAD: [number, number, number][] = [[0.035, 0.05, 0.13], [0.2, 0.14, 0.48], [0.04, 0.5, 0.62]];
const mix = (t: number) => {
  const seg = t < 0.5 ? 0 : 1, u = t < 0.5 ? t * 2 : (t - 0.5) * 2;
  const a = GRAD[seg], b = GRAD[seg + 1];
  return rgb(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u);
};
/** A rounded rectangle (x, y = bottom-left, like pdf-lib). */
const rounded = (p: PDFPage, x: number, y: number, w: number, h: number, r: number, o: { color?: ReturnType<typeof rgb>; opacity?: number; borderColor?: ReturnType<typeof rgb>; borderWidth?: number; borderOpacity?: number }) => {
  r = Math.min(r, h / 2, w / 2);
  const d = `M ${r} 0 H ${w - r} Q ${w} 0 ${w} ${r} V ${h - r} Q ${w} ${h} ${w - r} ${h} H ${r} Q 0 ${h} 0 ${h - r} V ${r} Q 0 0 ${r} 0 Z`;
  p.drawSvgPath(d, { x, y: y + h, ...o });
};
/** Gradient hero with grain-like dot texture and soft glows (modern texture, vector — stays crisp). */
function hero(p: PDFPage, W: number, H: number, h: number) {
  const steps = 90;
  for (let i = 0; i < steps; i++) p.drawRectangle({ x: (W / steps) * i, y: H - h, width: W / steps + 0.6, height: h, color: mix(i / (steps - 1)) });
  // soft glows
  for (const [cx, cy, r, c] of [[W * 0.82, H - h * 0.2, 150, rgb(0.3, 0.85, 0.95)], [W * 0.12, H - h * 0.95, 120, rgb(0.55, 0.35, 1)]] as [number, number, number, ReturnType<typeof rgb>][]) {
    for (let k = 6; k >= 1; k--) p.drawCircle({ x: cx, y: cy, size: (r * k) / 6, color: c, opacity: 0.035 });
  }
  // the glows stay inside the hero
  p.drawRectangle({ x: 0, y: 0, width: W, height: H - h, color: WHITE });
  // dot-grid texture
  for (let x = 14; x < W; x += 14) for (let yy = H - h + 10; yy < H; yy += 14) p.drawCircle({ x, y: yy, size: 0.55, color: WHITE, opacity: 0.09 });
  // fine diagonal lines on the right
  for (let i = 0; i < 26; i++) { const x0 = W - 210 + i * 9; p.drawLine({ start: { x: x0, y: H - h }, end: { x: x0 + 70, y: H }, thickness: 0.4, color: WHITE, opacity: 0.06 }); }
  // bright edge at the bottom
  p.drawRectangle({ x: 0, y: H - h - 2, width: W, height: 2, color: ACCENT });
}

export async function quotationPdf(q: QuotePdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const f = fonts();
  const reg = await doc.embedFont(f.regular, { subset: true });
  const bold = await doc.embedFont(f.bold, { subset: true });
  doc.setTitle(`Quotation ${q.number} — ${q.businessName}`);
  doc.setAuthor(q.company.companyName || "RUBIN");
  doc.setCreator("JARVIS · RUBIN");

  const W = 595.28, H = 841.89, M = 48;
  let page = doc.addPage([W, H]);
  let y = H - M;
  const text = (p: PDFPage, s: string, x: number, yy: number, size: number, font: PDFFont = reg, color = INK) => p.drawText(s, { x, y: yy, size, font, color });
  const right = (p: PDFPage, s: string, xr: number, yy: number, size: number, font: PDFFont = reg, color = INK) => text(p, s, xr - font.widthOfTextAtSize(s, size), yy, size, font, color);
  const wrap = (s: string, font: PDFFont, size: number, width: number) => {
    const out: string[] = [];
    for (const para of s.split(/\n/)) {
      let line = "";
      for (const w of para.split(/\s+/)) {
        const next = line ? `${line} ${w}` : w;
        if (font.widthOfTextAtSize(next, size) > width && line) { out.push(line); line = w; } else line = next;
      }
      out.push(line);
    }
    return out;
  };
  const fmt = (v: number) => money(v, q.currency);
  const day = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  const ensure = (need: number) => { if (y - need < M + 40) { page = doc.addPage([W, H]); y = H - M; } };

  // header: gradient hero with textures
  const HERO = 172;
  hero(page, W, H, HERO);
  text(page, (q.company.companyName || "Quotation").toUpperCase(), M, H - 52, 11, bold, WHITE);
  let cy = H - 66;
  for (const line of [q.company.companyAddress, q.company.companyPhone, q.company.companyEmail].filter(Boolean) as string[]) {
    for (const l of wrap(line, reg, 8.5, 250)) { text(page, l, M, cy, 8.5, reg, rgb(0.8, 0.86, 0.95)); cy -= 11; }
  }
  text(page, "Quotation", M, H - HERO + 34, 38, bold, WHITE);
  text(page, `for ${q.businessName}`, M + 2, H - HERO + 16, 10.5, reg, rgb(0.78, 0.9, 1));
  // meta chips (glass)
  let chipY = H - 50;
  for (const [k, v] of [["No.", q.number], ["Date", day(q.createdAt)], ...(q.validUntil ? [["Valid until", day(q.validUntil)]] : [])] as [string, string][]) {
    const w = 190;
    rounded(page, W - M - w, chipY - 9, w, 24, 12, { color: WHITE, opacity: 0.1, borderColor: WHITE, borderWidth: 0.6, borderOpacity: 0.25 });
    text(page, k.toUpperCase(), W - M - w + 12, chipY - 1, 7, bold, rgb(0.75, 0.85, 0.98));
    right(page, v, W - M - 12, chipY - 1.5, 9.5, bold, WHITE);
    chipY -= 30;
  }
  y = H - HERO - 34;

  // client card
  {
    const lines = [q.clientName ? `Attn: ${q.clientName}` : null, q.address, q.phone, q.email].filter(Boolean) as string[];
    const wrapped = lines.flatMap((l) => wrap(l, reg, 9.5, W - 2 * M - 40));
    const h = 46 + wrapped.length * 13;
    rounded(page, M, y - h + 12, W - 2 * M, h, 14, { color: rgb(0.955, 0.965, 0.985), borderColor: LINE, borderWidth: 0.6 });
    rounded(page, M, y - h + 12, 4, h, 2, { color: ACCENT });
    let yy = y - 6;
    text(page, "PREPARED FOR", M + 20, yy, 7.5, bold, ACCENT); yy -= 17;
    text(page, q.businessName, M + 20, yy, 14, bold); yy -= 15;
    for (const l of wrapped) { text(page, l, M + 20, yy, 9.5, reg, MUTED); yy -= 13; }
    y -= h + 14;
  }

  // items table
  const cols = { svc: M, qty: W - M - 210, unit: W - M - 110, amt: W - M };
  const header = () => {
    rounded(page, M, y - 8, W - 2 * M, 26, 13, { color: NIGHT });
    text(page, "SERVICE", cols.svc + 14, y + 1, 7.5, bold, rgb(0.75, 0.85, 0.98));
    right(page, "QTY", cols.qty + 30, y + 1, 7.5, bold, rgb(0.75, 0.85, 0.98));
    right(page, "UNIT PRICE", cols.unit + 30, y + 1, 7.5, bold, rgb(0.75, 0.85, 0.98));
    right(page, "AMOUNT", cols.amt - 14, y + 1, 7.5, bold, rgb(0.75, 0.85, 0.98));
    y -= 26;
  };
  header();
  for (const it of q.items) {
    const desc = it.description ? wrap(it.description, reg, 8.5, cols.qty - cols.svc - 30) : [];
    ensure(22 + desc.length * 11);
    if (y > H - M - 5) header();
    text(page, it.service, cols.svc + 14, y, 10.5, bold);
    right(page, String(it.quantity), cols.qty + 30, y, 10);
    right(page, fmt(it.unitPrice), cols.unit + 30, y, 10);
    right(page, fmt(it.amount), cols.amt - 14, y, 10, bold);
    y -= 13;
    for (const l of desc) { text(page, l, cols.svc + 14, y, 8.5, reg, MUTED); y -= 11; }
    y -= 6;
    page.drawLine({ start: { x: M, y: y + 2 }, end: { x: W - M, y: y + 2 }, thickness: 0.5, color: LINE });
    y -= 10;
  }

  // totals: subtotal rows, then a gradient "total" card
  ensure(140);
  const tx = W - M - 230;
  y -= 4;
  const row = (k: string, v: string) => { text(page, k, tx + 14, y, 9.5, reg, MUTED); right(page, v, W - M - 14, y, 10); y -= 16; };
  row("Subtotal", fmt(q.subtotal));
  if (q.discount) row("Discount", `− ${fmt(q.discount)}`);
  if (q.taxPct) row(`Tax (${q.taxPct}%)`, fmt(q.taxAmount));
  {
    const h = 54, x = tx, w = W - M - tx, yb = y - h + 8;
    const n = 40;
    for (let i = 0; i < n; i++) page.drawRectangle({ x: x + (w / n) * i, y: yb, width: w / n + (i < n - 1 ? 0.6 : 0), height: h, color: mix(i / (n - 1)) });
    // round the gradient's corners with white "cut" arcs
    for (const [cx, cyy, sx, sy] of [[x, yb, 1, 1], [x + w, yb, -1, 1], [x, yb + h, 1, -1], [x + w, yb + h, -1, -1]] as [number, number, number, number][]) {
      const r = 14;
      page.drawSvgPath(`M 0 0 H ${r * sx} Q 0 0 0 ${-r * sy} Z`, { x: cx, y: cyy, color: WHITE });
    }
    for (let gx = x + 8; gx < x + w; gx += 10) for (let gy = yb + 6; gy < yb + h; gy += 10) page.drawCircle({ x: gx, y: gy, size: 0.5, color: WHITE, opacity: 0.12 });
    text(page, "TOTAL", x + 16, yb + h / 2 - 3, 9, bold, rgb(0.8, 0.9, 1));
    right(page, fmt(q.total), x + w - 16, yb + h / 2 - 6, 18, bold, WHITE);
    y = yb - 24;
  }

  for (const [title, body] of [["PAYMENT TERMS", q.paymentTerms], ["NOTES", q.notes]] as [string, string | null][]) {
    if (!body) continue;
    const lines = wrap(body, reg, 9.5, W - 2 * M);
    ensure(24 + lines.length * 13);
    text(page, title, M, y, 7.5, bold, ACCENT); y -= 14;
    for (const l of lines) { text(page, l, M, y, 9.5); y -= 13; }
    y -= 10;
  }

  // terms & conditions (standard for every quotation) and the acceptance agreement
  const co = q.company.companyName || "We";
  const valid = q.validUntil ? q.validUntil.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "15 days from the date above";
  const TERMS = [
    `Validity: this quotation is valid until ${valid}. After that, prices and timelines may change.`,
    "Scope: only the services and deliverables listed above are included. Anything outside this scope is quoted and billed separately.",
    "Third-party charges are not included: domain, hosting, paid plugins/themes, app-store fees, SMS/WhatsApp/email API costs, payment-gateway fees, stock media and ad spend are billed at actuals or paid directly by the client.",
    "Payment: 50% advance to start the work, balance before final handover / go-live, unless agreed otherwise in writing. Work starts only after the advance is received.",
    "Taxes: GST and other government taxes are extra where applicable, unless shown in the total above.",
    "Content & approvals: the client provides content (text, images, logos, logins) on time. Delays in content or approvals extend the timeline by the same period.",
    "Revisions: up to 2 rounds of revisions per deliverable are included. Further changes or new features are billed as a change request.",
    "Timelines: delivery dates are estimates from the day the advance and all content are received.",
    "Ownership: full rights to the final deliverables pass to the client once the full payment is received. Third-party assets stay under their own licences.",
    `Portfolio: ${co === "We" ? "we" : co} may show the finished work in its portfolio unless the client asks otherwise in writing.`,
    "Maintenance & support: support after handover is limited to fixing defects in delivered work for 15 days; ongoing maintenance is a separate plan.",
    "Cancellation: the advance is non-refundable once work has started. Work completed up to cancellation is billed pro rata.",
    "Liability: liability is limited to the amount paid for this quotation. We are not liable for third-party service outages, data loss on client-managed systems or indirect losses.",
    "Confidentiality: both parties keep each other's business information confidential.",
    "Disputes are subject to the jurisdiction of the courts where the service provider is registered.",
  ];
  ensure(40);
  text(page, "TERMS & CONDITIONS", M, y, 7.5, bold, ACCENT); y -= 16;
  TERMS.forEach((t, i) => {
    const lines = wrap(t, reg, 8.5, W - 2 * M - 16);
    ensure(lines.length * 11.5 + 4);
    text(page, `${i + 1}.`, M, y, 8.5, bold, MUTED);
    for (const l of lines) { text(page, l, M + 16, y, 8.5); y -= 11.5; }
    y -= 3;
  });
  y -= 10;
  // agreement: signing this quotation makes it the agreement between both parties
  const agree = `By signing below, the client accepts this quotation (${q.number}), its total of ${fmt(q.total)} and the terms and conditions above, and authorises ${q.company.companyName || "the service provider"} to start the work. This signed quotation serves as the agreement between both parties.`;
  const al = wrap(agree, reg, 9, W - 2 * M - 28);
  ensure(al.length * 12 + 150);
  text(page, "AGREEMENT & ACCEPTANCE", M, y, 7.5, bold, ACCENT); y -= 10;
  const boxH = al.length * 12 + 20;
  rounded(page, M, y - boxH, W - 2 * M, boxH, 10, { color: rgb(0.96, 0.97, 0.99), borderColor: LINE, borderWidth: 0.8 });
  y -= 18;
  for (const l of al) { text(page, l, M + 14, y, 9); y -= 12; }
  y -= 70;
  const colW = (W - 2 * M - 30) / 2;
  for (const [i, who, name] of [[0, `For ${q.company.companyName || "the service provider"}`, ""], [1, `For ${q.businessName} (client)`, q.clientName || ""]] as [number, string, string][]) {
    const x = M + i * (colW + 30);
    text(page, who, x, y + 44, 8, bold, MUTED);
    page.drawLine({ start: { x, y: y + 14 }, end: { x: x + colW, y: y + 14 }, thickness: 0.8, color: INK });
    text(page, "Signature", x, y + 2, 7.5, reg, MUTED);
    text(page, `Name: ${name}`, x, y - 14, 8.5);
    text(page, "Date:", x, y - 28, 8.5);
  }
  y -= 44;

  // footer on every page
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    for (let k = 0; k < 30; k++) p.drawRectangle({ x: M + ((W - 2 * M) / 30) * k, y: M - 7, width: (W - 2 * M) / 30 + 0.4, height: 1.2, color: mix(k / 29) });
    text(p, `${q.company.companyName || ""}${q.company.companyName ? " · " : ""}Quotation ${q.number}`, M, M - 20, 8, reg, MUTED);
    right(p, `Page ${i + 1} of ${pages.length}`, W - M, M - 20, 8, reg, MUTED);
  });
  return doc.save();
}
