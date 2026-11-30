import { db, getDeviceId, getMeta, nextReceiptNo, type Category, type OutboxType, type PaymentMethod, type Product, type Sale, type SaleItem, type Shop, type Staff } from "./db";
import { nowISO, uuid } from "../lib/id";
import { r2 } from "../lib/format";
import { hashPin, verifyPin } from "../lib/pin";
import { requestSync } from "./sync";

/**
 * Every change is saved locally first (instant, works offline), then queued in the
 * "outbox" so the sync engine can send it to Supabase when internet is available.
 * In demo mode nothing is queued.
 */
async function enqueue(type: OutboxType, payload: unknown) {
  const mode = await getMeta<string>("mode", "demo");
  if (mode !== "cloud") return;
  await db.outbox.add({ type, payload, created_at: nowISO(), attempts: 0 });
}

export interface CartLine {
  product: Product;
  qty: number;
  price: number; // unit price (editable for haggling, owner/manager only)
}

export interface CheckoutInput {
  shop: Shop;
  staff: Staff;
  lines: CartLine[];
  discount: number;
  method: PaymentMethod;
  paid: number;
}

export async function completeSale(input: CheckoutInput): Promise<Sale> {
  const { shop, staff, lines, method } = input;
  const items: SaleItem[] = lines.map((l) => ({
    product_id: l.product.id,
    name: l.product.name,
    qty: l.qty,
    price: r2(l.price),
    cost: r2(l.product.cost),
    line_total: r2(l.qty * l.price),
  }));
  const subtotal = r2(items.reduce((s, i) => s + i.line_total, 0));
  const discount = Math.min(r2(input.discount || 0), subtotal);
  const total = r2(subtotal - discount);
  const paid = method === "momo" ? total : r2(input.paid || 0);
  const change = method === "cash" ? Math.max(0, r2(paid - total)) : 0;

  const sale: Sale = {
    id: uuid(),
    shop_id: shop.id,
    receipt_no: await nextReceiptNo(),
    staff_id: staff.id,
    staff_name: staff.name,
    customer_id: null,
    customer_name: null,
    subtotal,
    discount,
    total,
    paid,
    change_given: change,
    payment_method: method,
    status: "completed",
    device_id: await getDeviceId(),
    created_at: nowISO(),
    items,
    synced: 0,
  };

  await db.transaction("rw", [db.sales, db.products, db.stockMoves, db.outbox, db.meta], async () => {
    await db.sales.add(sale);
    for (const it of items) {
      if (!it.product_id) continue;
      const p = await db.products.get(it.product_id);
      if (p) await db.products.update(p.id, { stock: r2(p.stock - it.qty) });
      await db.stockMoves.add({ id: uuid(), shop_id: shop.id, product_id: it.product_id, qty_change: -it.qty, reason: "sale", staff_name: staff.name, created_at: sale.created_at });
    }
    await enqueue("sale", sale);
  });
  requestSync();
  return sale;
}

export async function voidSale(sale: Sale, reason: string, staffName: string) {
  if (sale.status === "voided") return;
  await db.transaction("rw", [db.sales, db.products, db.stockMoves, db.outbox, db.meta], async () => {
    await db.sales.update(sale.id, { status: "voided", void_reason: reason });
    for (const it of sale.items) {
      if (!it.product_id) continue;
      const p = await db.products.get(it.product_id);
      if (p) await db.products.update(p.id, { stock: r2(p.stock + it.qty) });
      await db.stockMoves.add({ id: uuid(), shop_id: sale.shop_id, product_id: it.product_id, qty_change: it.qty, reason: "void", staff_name: staffName, note: reason, created_at: nowISO() });
    }
    await enqueue("void_sale", { id: sale.id, reason, staff: staffName });
  });
  requestSync();
}

/** Create or edit a product. Stock is NOT changed here (use adjustStock) except opening stock for new items. */
export async function saveProduct(p: Partial<Product> & { name: string; shop_id: string }, openingStock = 0, staffName = "") {
  const existing = p.id ? await db.products.get(p.id) : undefined;
  const row: Product = {
    id: existing?.id ?? uuid(),
    shop_id: p.shop_id,
    category_id: p.category_id ?? null,
    name: p.name.trim(),
    barcode: p.barcode?.trim() || null,
    price: r2(Number(p.price) || 0),
    cost: r2(Number(p.cost) || 0),
    stock: existing ? existing.stock : 0,
    low_stock: Number(p.low_stock ?? 5),
    unit: p.unit || "pc",
    active: p.active ?? true,
    updated_at: nowISO(),
  };
  if (row.barcode) {
    const dup = await db.products.where("barcode").equals(row.barcode).first();
    if (dup && dup.id !== row.id) throw new Error(`Barcode already used by "${dup.name}"`);
  }
  await db.transaction("rw", [db.products, db.outbox, db.meta], async () => {
    await db.products.put(row);
    const { stock: _s, ...payload } = row;
    void _s;
    await enqueue("upsert_product", payload);
  });
  if (!existing && openingStock) await adjustStock(row.id, openingStock, "opening", staffName, "Opening stock");
  requestSync();
  return row;
}

export async function adjustStock(productId: string, delta: number, reason: "restock" | "adjust" | "opening", staffName: string, note = "") {
  const p = await db.products.get(productId);
  if (!p) throw new Error("Product not found");
  const id = uuid();
  await db.transaction("rw", [db.products, db.stockMoves, db.outbox, db.meta], async () => {
    await db.products.update(productId, { stock: r2(p.stock + delta) });
    await db.stockMoves.add({ id, shop_id: p.shop_id, product_id: productId, qty_change: delta, reason, staff_name: staffName, note, created_at: nowISO() });
    await enqueue("adjust_stock", { id, product_id: productId, delta, reason: reason === "opening" ? "opening" : reason, staff: staffName, note });
  });
  requestSync();
}

export async function saveCategory(c: Partial<Category> & { name: string; shop_id: string }) {
  const row: Category = {
    id: c.id ?? uuid(), shop_id: c.shop_id, name: c.name.trim(), color: c.color ?? "#14B8A6",
    sort: c.sort ?? (await db.categories.count()), deleted: c.deleted ?? false, updated_at: nowISO(),
  };
  await db.categories.put(row);
  await enqueue("upsert_category", row);
  requestSync();
  return row;
}

export async function saveStaff(s: { id?: string; shop_id: string; name: string; role: Staff["role"]; pin?: string; active?: boolean }) {
  const existing = s.id ? await db.staff.get(s.id) : undefined;
  if (!existing && !s.pin) throw new Error("A 4-digit PIN is required");
  if (s.pin && !/^\d{4}$/.test(s.pin)) throw new Error("The PIN must be exactly 4 digits");
  if (s.pin && /^(\d)\1{3}$|^(1234|4321|0123|9876)$/.test(s.pin) && (await getMeta<string>("mode", "demo")) === "cloud")
    throw new Error("That PIN is too easy to guess (like 1111 or 1234). Choose another.");
  // PINs are salted, so check each active staff member for a clash
  if (s.pin) for (const x of await db.staff.toArray())
    if (x.active && x.id !== existing?.id && (await verifyPin(s.shop_id, s.pin, x.pin_hash))) throw new Error(`That PIN is already used by ${x.name}. Choose another.`);
  const pin_hash = s.pin ? await hashPin(s.shop_id, s.pin) : existing!.pin_hash;
  const row: Staff = {
    id: existing?.id ?? uuid(), shop_id: s.shop_id, name: s.name.trim(), role: s.role, pin_hash,
    active: s.active ?? true, updated_at: nowISO(),
  };
  await db.staff.put(row);
  await enqueue("upsert_staff", row);
  requestSync();
  return row;
}

/** Swap an old-style PIN hash for the new slow salted one (same PIN, nothing changes for staff). */
export async function upgradeStaffPin(staff: Staff, pin_hash: string) {
  const row: Staff = { ...staff, pin_hash, updated_at: nowISO() };
  await db.staff.put(row);
  await enqueue("upsert_staff", row);
  requestSync();
}

export async function updateShop(patch: Partial<Shop>) {
  const shop = await db.shop.toCollection().first();
  if (!shop) return;
  const allowed: Partial<Shop> = {
    name: patch.name ?? shop.name,
    phone: patch.phone ?? shop.phone,
    address: patch.address ?? shop.address,
    area: patch.area ?? shop.area,
    receipt_header: patch.receipt_header ?? shop.receipt_header,
    receipt_footer: patch.receipt_footer ?? shop.receipt_footer,
    receipt_width: patch.receipt_width ?? shop.receipt_width,
    share_details: patch.share_details ?? shop.share_details ?? true,
  };
  await db.shop.update(shop.id, allowed);
  await enqueue("update_shop", { id: shop.id, ...allowed });
  requestSync();
}
