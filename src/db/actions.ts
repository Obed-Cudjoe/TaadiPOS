import { db, getDeviceId, getMeta, nextReceiptNo, type AuditAction, type AuditEntry, type Category, type Perms, type OutboxType, type PaymentMethod, type Product, type Sale, type SaleItem, type Shop, type Staff } from "./db";
import { nowISO, uuid } from "../lib/id";
import { r2 } from "../lib/format";
import { hashPin, verifyPin } from "../lib/pin";
import { requestSync } from "./sync";
import { permSummary } from "../lib/perms";
import { lineName, lineUnits, normalPrice } from "../lib/packs";
import { PLANS } from "../lib/config";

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

/** Who did it (+ who approved it with their PIN, when the person wasn't allowed alone). */
export interface Actor { id: string | null; name: string }

/**
 * Write one line to the activity log. Locally first; then uploaded to the server's APPEND-ONLY log,
 * where nobody — not even the owner — can edit or delete it. Call inside a transaction that includes
 * db.audit, db.outbox and db.meta (or on its own).
 */
export async function logAudit(e: { shop_id: string; actor: Actor; action: AuditAction; summary: string; amount?: number | null; details?: Record<string, unknown>; approved_by?: string | null }) {
  const row: AuditEntry = {
    id: uuid(), shop_id: e.shop_id, staff_id: e.actor.id, staff_name: e.actor.name.slice(0, 80), action: e.action,
    summary: e.summary.slice(0, 500), amount: e.amount == null ? null : r2(e.amount), details: e.details ?? {},
    approved_by: e.approved_by ? e.approved_by.slice(0, 80) : null, device_id: await getDeviceId(), created_at: nowISO(),
  };
  await db.audit.add(row);
  await enqueue("audit", row);
  return row;
}

export interface CartLine {
  product: Product;
  qty: number;
  price: number; // unit price (editable for haggling — owner, trusted manager, or with owner approval)
  /** Name of the person who approved a price change with their PIN (when the seller wasn't allowed). */
  price_ok_by?: string | null;
  /** This line sells WHOLE PACKS: units per pack (e.g. 24 = crate). qty = number of packs, price = per pack. */
  pack?: number | null;
}

/** Something taken off a sale before payment (the owner sees these in the activity log). */
export interface RemovedItem { name: string; qty: number; price: number; at: string }

const money = (n: number) => `GH₵${n.toFixed(2)}`;
const removedText = (xs: RemovedItem[]) => xs.map((x) => `${x.qty}× ${x.name} (${money(r2(x.qty * x.price))})`).join(", ");
const removedValue = (xs: RemovedItem[]) => r2(xs.reduce((a, x) => a + x.qty * x.price, 0));

/** Sale cleared, emptied item by item, or a held sale deleted, without anyone paying. Logged for the owner. */
export async function logCartEvent(e: { shop_id: string; actor: Actor; kind: "cart_cleared" | "held_deleted" | "emptied"; lines: RemovedItem[]; label?: string }) {
  if (!e.lines.length) return;
  const value = removedValue(e.lines);
  const what = e.kind === "held_deleted" ? `Deleted held sale${e.label ? ` "${e.label}"` : ""}` : e.kind === "emptied" ? "Took every item off a sale (no payment)" : "Cleared a sale without payment";
  await db.transaction("rw", [db.audit, db.outbox, db.meta], async () => {
    await logAudit({ shop_id: e.shop_id, actor: e.actor, action: e.kind === "held_deleted" ? "held_deleted" : "cart_cleared", amount: value,
      summary: `${what}: ${removedText(e.lines)}`.slice(0, 500), details: { kind: e.kind, items: e.lines.slice(0, 40) } });
  });
  requestSync();
}

export interface CheckoutInput {
  shop: Shop;
  staff: Staff;
  lines: CartLine[];
  discount: number;
  method: PaymentMethod;
  paid: number;
  /** Who approved the discount with their PIN (null = the seller was allowed alone). */
  discount_ok_by?: string | null;
  /** MoMo transaction ID from the payment SMS. */
  momo_ref?: string | null;
  /** Items taken off THIS sale before payment. */
  removed?: RemovedItem[];
}

export async function completeSale(input: CheckoutInput): Promise<Sale> {
  const { shop, staff, lines, method } = input;
  // Stock is in single units: a crate line of 2 × 24 becomes 48 units at (crate price ÷ 24) each
  const items: SaleItem[] = lines.map((l) => {
    const units = lineUnits(l);
    const line_total = r2(l.qty * l.price);
    return {
      product_id: l.product.id,
      name: lineName(l),
      qty: units,
      price: l.pack ? r2(line_total / units) : r2(l.price),
      cost: r2(l.product.cost),
      line_total,
    };
  });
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
    momo_ref: method === "momo" ? (input.momo_ref?.trim().slice(0, 40) || null) : null,
    status: "completed",
    device_id: await getDeviceId(),
    created_at: nowISO(),
    items,
    synced: 0,
  };

  const fmt = money;
  const changed = lines.filter((l) => r2(l.price) !== r2(normalPrice(l)));
  await db.transaction("rw", [db.sales, db.products, db.stockMoves, db.outbox, db.meta, db.audit], async () => {
    await db.sales.add(sale);
    const actor = { id: staff.id, name: staff.name };
    if (changed.length) {
      const lost = r2(changed.reduce((a, l) => a + (normalPrice(l) - l.price) * l.qty, 0));
      const by = [...new Set(changed.map((l) => l.price_ok_by).filter(Boolean))].join(", ") || null;
      await logAudit({
        shop_id: shop.id, actor, action: "price_till", amount: lost, approved_by: by,
        summary: `Receipt ${sale.receipt_no}: ` + changed.map((l) => `${l.qty}× ${lineName(l)} ${fmt(normalPrice(l))} → ${fmt(l.price)}`).join(", "),
        details: { sale_id: sale.id, receipt_no: sale.receipt_no, lines: changed.map((l) => ({ product_id: l.product.id, name: lineName(l), qty: l.qty, from: normalPrice(l), to: r2(l.price) })) },
      });
    }
    if (discount > 0) {
      await logAudit({
        shop_id: shop.id, actor, action: "discount", amount: discount, approved_by: input.discount_ok_by ?? null,
        summary: `Receipt ${sale.receipt_no}: discount ${fmt(discount)} (${subtotal ? Math.round((discount / subtotal) * 100) : 0}% of ${fmt(subtotal)})`,
        details: { sale_id: sale.id, receipt_no: sale.receipt_no, subtotal, discount },
      });
    }
    if (input.removed?.length) {
      await logAudit({
        shop_id: shop.id, actor, action: "items_removed", amount: removedValue(input.removed),
        summary: `Receipt ${sale.receipt_no}: taken off before payment: ${removedText(input.removed)}`.slice(0, 500),
        details: { sale_id: sale.id, receipt_no: sale.receipt_no, items: input.removed.slice(0, 40), sale_total: total },
      });
    }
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

export async function voidSale(sale: Sale, reason: string, actor: Actor, approvedBy: string | null = null) {
  if (sale.status === "voided") return;
  const staffName = approvedBy ? `${actor.name} (approved by ${approvedBy})` : actor.name;
  await db.transaction("rw", [db.sales, db.products, db.stockMoves, db.outbox, db.meta, db.audit], async () => {
    await logAudit({
      shop_id: sale.shop_id, actor, action: "void_sale", amount: sale.total, approved_by: approvedBy,
      summary: `Cancelled receipt ${sale.receipt_no} (${sale.staff_name}'s sale, GH₵${sale.total.toFixed(2)}): ${reason}`,
      details: { sale_id: sale.id, receipt_no: sale.receipt_no, seller: sale.staff_name, reason, items: sale.items.map((i) => `${i.qty}× ${i.name}`) },
    });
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
export async function saveProduct(p: Partial<Product> & { name: string; shop_id: string }, openingStock = 0, staffName = "", actor?: Actor, approvedBy: string | null = null) {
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
    pack_size: p.pack_size !== undefined ? (Number(p.pack_size) > 1 ? r2(Number(p.pack_size)) : null) : existing?.pack_size ?? null,
    pack_name: p.pack_name !== undefined ? (p.pack_name?.trim().slice(0, 20) || null) : existing?.pack_name ?? null,
    pack_price: p.pack_price !== undefined ? (Number(p.pack_price) > 0 ? r2(Number(p.pack_price)) : null) : existing?.pack_price ?? null,
    expiry: p.expiry !== undefined ? (p.expiry || null) : existing?.expiry ?? null,
    updated_at: nowISO(),
  };
  if (!row.pack_size) { row.pack_name = null; row.pack_price = null; }
  if (row.barcode) {
    const dup = await db.products.where("barcode").equals(row.barcode).first();
    if (dup && dup.id !== row.id) throw new Error(`Barcode already used by "${dup.name}"`);
  }
  await db.transaction("rw", [db.products, db.outbox, db.meta, db.audit], async () => {
    await db.products.put(row);
    if (existing && (existing.price !== row.price || existing.cost !== row.cost)) {
      const parts: string[] = [];
      if (existing.price !== row.price) parts.push(`price GH₵${existing.price.toFixed(2)} → GH₵${row.price.toFixed(2)}`);
      if (existing.cost !== row.cost) parts.push(`cost GH₵${existing.cost.toFixed(2)} → GH₵${row.cost.toFixed(2)}`);
      await logAudit({
        shop_id: row.shop_id, actor: actor ?? { id: null, name: staffName || "?" }, action: "product_price", approved_by: approvedBy,
        amount: row.price - existing.price, summary: `${row.name}: ${parts.join(", ")}`,
        details: { product_id: row.id, name: row.name, price_from: existing.price, price_to: row.price, cost_from: existing.cost, cost_to: row.cost },
      });
    }
    const { stock: _s, ...payload } = row;
    void _s;
    await enqueue("upsert_product", payload);
  });
  if (!existing && openingStock) await adjustStock(row.id, openingStock, "opening", staffName, "Opening stock");
  requestSync();
  return row;
}

/** Set the earliest expiry date on the shelf (from Receive stock). */
export async function setExpiry(productId: string, expiry: string | null) {
  const p = await db.products.get(productId);
  if (!p || (p.expiry ?? null) === expiry) return;
  const row: Product = { ...p, expiry, updated_at: nowISO() };
  await db.transaction("rw", [db.products, db.outbox, db.meta], async () => {
    await db.products.put(row);
    const { stock: _s, ...payload } = row;
    void _s;
    await enqueue("upsert_product", payload);
  });
  requestSync();
}

export async function adjustStock(productId: string, delta: number, reason: "restock" | "adjust" | "opening", staffName: string, note = "", actor?: Actor, approvedBy: string | null = null) {
  const p = await db.products.get(productId);
  if (!p) throw new Error("Product not found");
  const id = uuid();
  await db.transaction("rw", [db.products, db.stockMoves, db.outbox, db.meta, db.audit], async () => {
    if (delta < 0) {
      await logAudit({
        shop_id: p.shop_id, actor: actor ?? { id: null, name: staffName }, action: "stock_down", approved_by: approvedBy,
        amount: r2(-delta * p.cost), summary: `${p.name}: stock lowered by ${-delta} (${p.stock} → ${r2(p.stock + delta)})${note ? ` · ${note}` : ""}`,
        details: { product_id: p.id, name: p.name, qty: -delta, from: p.stock, to: r2(p.stock + delta), note },
      });
    }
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

export async function saveStaff(s: { id?: string; shop_id: string; name: string; role: Staff["role"]; pin?: string; active?: boolean; perms?: Perms }, by?: Actor) {
  const existing = s.id ? await db.staff.get(s.id) : undefined;
  if (!existing && !s.pin) throw new Error("A 4-digit PIN is required");
  if (s.pin && !/^\d{4}$/.test(s.pin)) throw new Error("The PIN must be exactly 4 digits");
  if (s.pin && /^(\d)\1{3}$|^(1234|4321|0123|9876)$/.test(s.pin) && (await getMeta<string>("mode", "demo")) === "cloud")
    throw new Error("That PIN is too easy to guess (like 1111 or 1234). Choose another.");
  // PINs are salted, so check each active staff member for a clash
  if (s.pin) for (const x of await db.staff.toArray())
    if (x.active && x.id !== existing?.id && (await verifyPin(s.shop_id, s.pin, x.pin_hash))) throw new Error(`That PIN is already used by ${x.name}. Choose another.`);
  // Plan limit on active staff PINs (the server checks too)
  if ((s.active ?? true) && !(existing?.active) && (await getMeta<string>("mode", "demo")) === "cloud") {
    const shop = await db.shop.get(s.shop_id);
    const max = shop ? PLANS[shop.plan]?.staff : undefined;
    const n = (await db.staff.toArray()).filter((x) => x.active && x.id !== existing?.id).length;
    if (max && n >= max) throw new Error(`Your ${PLANS[shop!.plan].name} plan allows ${max} staff PINs. Turn off someone who left, or ask TaadiPOS to upgrade.`);
  }
  const pin_hash = s.pin ? await hashPin(s.shop_id, s.pin) : existing!.pin_hash;
  const row: Staff = {
    id: existing?.id ?? uuid(), shop_id: s.shop_id, name: s.name.trim(), role: s.role, pin_hash,
    active: s.active ?? true, perms: s.role === "manager" ? (s.perms ?? existing?.perms ?? {}) : {}, updated_at: nowISO(),
  };
  const before = JSON.stringify(existing?.role === "manager" ? existing.perms ?? {} : {});
  const after = JSON.stringify(row.perms);
  await db.transaction("rw", [db.staff, db.outbox, db.meta, db.audit], async () => {
    await db.staff.put(row);
    await enqueue("upsert_staff", row);
    if (by && (before !== after || (existing && existing.role !== row.role))) {
      await logAudit({
        shop_id: row.shop_id, actor: by, action: "perms_change",
        summary: `${row.name} (${row.role}) may now do: ${row.role === "owner" ? "everything" : row.role === "cashier" ? "selling only" : permSummary(row.perms)}`,
        details: { staff_id: row.id, name: row.name, role: row.role, from_role: existing?.role ?? null, perms: row.perms },
      });
    }
  });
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
    whatsapp: patch.whatsapp !== undefined ? patch.whatsapp : shop.whatsapp ?? null,
    momo_ref_required: patch.momo_ref_required ?? shop.momo_ref_required ?? false,
  };
  await db.shop.update(shop.id, allowed);
  await enqueue("update_shop", { id: shop.id, ...allowed });
  requestSync();
}

/** End-of-day (or shift) cash count: expected vs counted → short / over. Logged, so it can't be changed later. */
export async function recordCashCount(e: { shop_id: string; actor: Actor; scope: string; expected: number; float: number; counted: number; note?: string }) {
  const expected = r2(e.expected + e.float);
  const diff = r2(e.counted - expected);
  const word = diff === 0 ? "exact" : diff < 0 ? `SHORT GH₵${(-diff).toFixed(2)}` : `over GH₵${diff.toFixed(2)}`;
  await db.transaction("rw", [db.audit, db.outbox, db.meta], async () => {
    await logAudit({
      shop_id: e.shop_id, actor: e.actor, action: "cash_count", amount: diff,
      summary: `Cash count (${e.scope}): counted GH₵${e.counted.toFixed(2)}, expected GH₵${expected.toFixed(2)} → ${word}${e.note ? ` · ${e.note}` : ""}`,
      details: { scope: e.scope, sales_cash: r2(e.expected), float: r2(e.float), expected, counted: r2(e.counted), diff, note: e.note ?? "" },
    });
  });
  requestSync();
  return diff;
}

export async function logDrawerOpen(shop_id: string, actor: Actor, approvedBy: string | null, reason: string) {
  await db.transaction("rw", [db.audit, db.outbox, db.meta], async () => {
    await logAudit({ shop_id, actor, action: "drawer_open", approved_by: approvedBy, summary: `Cash drawer opened without a sale${reason ? ` · ${reason}` : ""}`, details: { reason } });
  });
  requestSync();
}
