/** Turn whatever Zepto returns for a cart / order preview into a receipt the pop-up can draw. Pure (tested). */

export type ReceiptItem = { name: string; qty: number; price: number | null; size?: string; image?: string };
export type Receipt = { items: ReceiptItem[]; lines: { label: string; amount: number }[]; total: number | null; address?: string; eta?: string };

type O = Record<string, unknown>;
const isObj = (v: unknown): v is O => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const NAME = ["productName", "name", "title", "displayName", "itemName", "product_name"];
const QTY = ["quantity", "qty", "count", "cartQuantity", "units"];
const PRICE = ["finalPrice", "sellingPrice", "discountedPrice", "totalPrice", "price", "amount", "mrp"];
const IMG = ["imageUrl", "image", "image_url", "thumbnail", "thumbnailUrl", "img", "imageURL", "images", "imageUrls", "media"];
const SIZE = ["packSize", "unit", "weight", "quantityText", "size", "variantName", "unitOfMeasure"];

/** A money field: paise when the key says so, else rupees as Zepto gave it. */
function money(o: O, key: string): number | null {
  const v = o[key];
  const n = typeof v === "number" ? v : typeof v === "string" && /^\s*₹?\s*-?\d+(\.\d+)?\s*$/.test(v) ? Number(v.replace(/[₹\s]/g, "")) : NaN;
  if (!Number.isFinite(n)) return null;
  return /paise|InPaise/i.test(key) ? Math.round(n) / 100 : n;
}
function pick(o: O, keys: string[], fn: (o: O, k: string) => unknown) {
  for (const k of keys) {
    for (const real of Object.keys(o)) if (real.toLowerCase() === k.toLowerCase() || real.toLowerCase() === (k + "InPaise").toLowerCase()) {
      const v = fn(o, real);
      if (v !== undefined && v !== null) return v;
    }
  }
}
function image(v: unknown): string | undefined {
  if (typeof v === "string") return /^https:\/\//.test(v) ? v : undefined;
  if (Array.isArray(v)) for (const x of v) { const u = image(x); if (u) return u; }
  if (isObj(v)) return image(v.url ?? v.src ?? v.path ?? v.imageUrl);
}
/** Look inside nested product objects too (item.product.name, item.productVariant.images …). */
function flat(o: O, depth = 0): O {
  let out: O = { ...o };
  if (depth > 2) return out;
  for (const k of ["product", "productVariant", "variant", "item", "productResponse", "storeProduct"]) {
    if (isObj(o[k])) out = { ...flat(o[k] as O, depth + 1), ...out };
  }
  return out;
}

export function itemOf(raw: unknown): ReceiptItem | null {
  if (!isObj(raw)) return null;
  const o = flat(raw);
  const name = pick(o, NAME, (x, k) => str(x[k])) as string | undefined;
  const qtyRaw = pick(o, QTY, (x, k) => (typeof x[k] === "number" ? x[k] : typeof x[k] === "string" && /^\d+$/.test(x[k] as string) ? Number(x[k]) : undefined)) as number | undefined;
  if (!name || qtyRaw === undefined || qtyRaw <= 0) return null;
  const price = (pick(o, PRICE, money) as number | undefined) ?? null;
  const size = pick(o, SIZE, (x, k) => str(x[k])) as string | undefined;
  const img = pick(o, IMG, (x, k) => image(x[k])) as string | undefined;
  return { name: name.slice(0, 80), qty: qtyRaw, price, ...(size && size !== name ? { size: size.slice(0, 30) } : {}), ...(img ? { image: img } : {}) };
}

const FEE = /(delivery|handling|platform|small.?cart|packag|surge|rain|late.?night|convenience|service|tax|gst|fee|charge|discount|saving|coupon|offer|tip)/i;
const TOTAL = /^(grand_?total|to_?pay|total_?payable|payable_?amount|final_?amount|net_?payable|order_?total|total_?amount|bill_?total|grandTotal|toPay|totalPayable|payableAmount|finalAmount|netPayable|orderTotal|totalAmount|billTotal)(InPaise)?$/i;
const label = (k: string) => k.replace(/InPaise$/i, "").replace(/[_-]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/\b\w/g, (c) => c.toUpperCase()).trim();

export function zeptoReceipt(bill: unknown, images: Map<string, string> = new Map()): Receipt | null {
  let root = bill;
  if (typeof root === "string") { try { root = JSON.parse(root); } catch { return null; } }
  const items: ReceiptItem[] = [];
  const lines: { label: string; amount: number }[] = [];
  let total: number | null = null, address: string | undefined, eta: string | undefined;
  const seen = new Set<unknown>();
  const walk = (v: unknown, depth: number) => {
    if (depth > 7 || !v || typeof v !== "object" || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) {
      const got = v.map(itemOf).filter(Boolean) as ReceiptItem[];
      if (got.length && got.length >= v.length / 2) { items.push(...got); return; }
      for (const x of v) walk(x, depth + 1);
      return;
    }
    const o = v as O;
    for (const [k, val] of Object.entries(o)) {
      if (TOTAL.test(k) && total === null) { const m = money(o, k); if (m !== null) total = m; continue; }
      if (FEE.test(k) && !/percent|id$|type|text|message|label/i.test(k)) {
        const m = money(o, k);
        if (m !== null && m !== 0 && lines.length < 8) { lines.push({ label: label(k), amount: /discount|saving|coupon|offer/i.test(k) && m > 0 ? -m : m }); continue; }
      }
      if (!address && /address/i.test(k)) address = str(val) ?? (isObj(val) ? str(val.fullAddress ?? val.addressLine ?? val.label ?? val.name) : undefined);
      if (!eta && /eta|deliveryTime|etaText|promise/i.test(k)) eta = str(val) ?? (typeof val === "number" && val > 0 && val < 240 ? `${val} min` : undefined);
      walk(val, depth + 1);
    }
  };
  walk(root, 0);
  // fill in photos JARVIS saw while searching / adding to the cart
  for (const it of items) if (!it.image) { const u = images.get(it.name.toLowerCase()); if (u) it.image = u; }
  if (!items.length && total === null) return null;
  const merged = new Map<string, ReceiptItem>();
  for (const it of items) { const k = it.name.toLowerCase() + "|" + (it.size ?? ""); if (!merged.has(k)) merged.set(k, it); }
  return { items: [...merged.values()].slice(0, 30), lines, total, ...(address ? { address: address.slice(0, 120) } : {}), ...(eta ? { eta: eta.slice(0, 30) } : {}) };
}

/** Remember product photos from any Zepto answer (search, cart), by product name. */
export function harvestImages(result: unknown, into: Map<string, string>) {
  const seen = new Set<unknown>();
  const walk = (v: unknown, depth: number) => {
    if (depth > 7 || !v || typeof v !== "object" || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) { for (const x of v) walk(x, depth + 1); return; }
    const o = flat(v as O);
    const name = pick(o, NAME, (x, k) => str(x[k])) as string | undefined;
    const img = pick(o, IMG, (x, k) => image(x[k])) as string | undefined;
    if (name && img) { into.set(name.toLowerCase(), img); if (into.size > 400) into.delete(into.keys().next().value as string); }
    for (const val of Object.values(v as O)) walk(val, depth + 1);
  };
  walk(result, 0);
}

/** Product photos only from Zepto's own image hosts (the pop-up's proxy refuses anything else). */
export function zeptoImageHost(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && /(^|\.)(zeptonow\.com|zepto\.co\.in|zeptonow\.in|zepto\.com)$/i.test(u.hostname);
  } catch { return false; }
}
