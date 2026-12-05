import type { Product } from "../db/db";
import { fmtDate, r2, startOfDay } from "./format";

/**
 * Crates, packs, bags, cartons: e.g. Coca-Cola sold by the bottle OR by the crate of 24,
 * sachet water by the sachet OR by the bag of 30. Stock is always counted in single units.
 */
export const hasPack = (p: Pick<Product, "pack_size">) => !!p.pack_size && p.pack_size > 1;
export const packName = (p: Pick<Product, "pack_name">) => (p.pack_name?.trim() || "pack").toLowerCase();
export const packNames = (p: Pick<Product, "pack_name">, n: number) => { const w = packName(p); return n === 1 || /s$/.test(w) ? w : `${w}s`; };
/** Price of one whole pack: the pack price if set, else pack size × single price. */
export const packPrice = (p: Pick<Product, "pack_size" | "pack_price" | "price">) =>
  p.pack_price && p.pack_price > 0 ? r2(p.pack_price) : r2(p.price * (p.pack_size ?? 1));
/** e.g. "crate of 24" */
export const packLabel = (p: Pick<Product, "pack_name" | "pack_size" | "unit">) => `${packName(p)} of ${p.pack_size} ${p.unit}`;

/** A till line sells single units, or whole packs (then pack = units per pack). */
export interface LineLike { product: Product; qty: number; price: number; pack?: number | null }
export const lineKey = (l: { product: { id: string }; pack?: number | null }) => (l.pack ? `${l.product.id}#pack` : l.product.id);
export const normalPrice = (l: LineLike) => (l.pack ? packPrice(l.product) : l.product.price);
export const lineUnits = (l: LineLike) => r2(l.qty * (l.pack ?? 1));
export const lineName = (l: LineLike) => (l.pack ? `${l.product.name} (${l.qty} ${packNames(l.product, l.qty)} of ${l.pack})` : l.product.name);

// ---------------------------------------------------------------- expiry
/** Days until the expiry date (negative = expired). null = no date set. */
export function daysToExpiry(p: Pick<Product, "expiry">, now = new Date()): number | null {
  if (!p.expiry) return null;
  const d = new Date(`${p.expiry}T00:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  return Math.round((d.getTime() - startOfDay(now).getTime()) / 864e5);
}
export const EXPIRY_WARN_DAYS = 30;
export type ExpiryState = "expired" | "soon" | null;
export function expiryState(p: Pick<Product, "expiry">, now = new Date()): ExpiryState {
  const d = daysToExpiry(p, now);
  return d === null ? null : d < 0 ? "expired" : d <= EXPIRY_WARN_DAYS ? "soon" : null;
}
export function expiryText(p: Pick<Product, "expiry">, now = new Date()): string {
  const d = daysToExpiry(p, now);
  if (d === null) return "";
  if (d < 0) return `Expired ${fmtDate(p.expiry!)}`;
  if (d === 0) return "Expires TODAY";
  if (d === 1) return "Expires tomorrow";
  return `Expires in ${d} days (${fmtDate(p.expiry!)})`;
}

/**
 * How to show a sold item. Pack lines are stored in single units (for stock) with the pack in the name,
 * e.g. "Coca-Cola (2 crates of 24)" qty 48 → shown as "Coca-Cola", "2 crates", price per crate.
 */
export function itemDisplay(it: { name: string; qty: number; price: number; line_total: number }) {
  const m = /^(.*) \((\d+(?:\.\d+)?) ([a-z]+) of (\d+(?:\.\d+)?)\)$/.exec(it.name);
  if (!m) return { name: it.name, qty: it.qty, unit: "", each: it.price, pack: false };
  const packs = Number(m[2]);
  return { name: m[1]!, qty: packs, unit: m[3]!, each: packs > 0 ? r2(it.line_total / packs) : it.price, pack: true, size: Number(m[4]) };
}
