import Dexie, { type Table } from "dexie";

/**
 * Local (on-device) database. The POS ALWAYS reads and writes here first, so it keeps
 * working during power/data outages. The sync engine (sync.ts) uploads queued changes
 * to Supabase and downloads updates when the internet is back.
 */

export type Role = "owner" | "manager" | "cashier";
export type PaymentMethod = "cash" | "momo";

export interface Shop {
  id: string;
  name: string;
  code: string;
  owner_name?: string | null;
  phone?: string | null;
  address?: string | null;
  area?: string | null;
  receipt_header?: string | null;
  receipt_footer?: string | null;
  receipt_width: 58 | 80;
  plan: "starter" | "standard" | "supermarket";
  monthly_fee: number;
  paid_until: string; // YYYY-MM-DD
  grace_days: number;
  status: "active" | "suspended";
  /** Owner's choice: may TaadiPOS support see detailed sales (top products, staff, voids)? Totals are always visible. */
  share_details?: boolean;
  /** Devices bought on top of the plan (GH₵50/month each). Set by TaadiPOS admin only. */
  extra_devices?: number;
  /** Owner's WhatsApp number for the end-of-day summary (e.g. 0241234567). */
  whatsapp?: string | null;
  /** Cashiers must type the MoMo transaction ID before finishing a MoMo sale. */
  momo_ref_required?: boolean;
  updated_at?: string;
}

export interface Staff {
  id: string;
  shop_id: string;
  name: string;
  role: Role;
  pin_hash: string;
  active: boolean;
  /** MANAGER switches set by the owner (empty = nothing extra allowed). Ignored for owner/cashier. */
  perms?: Perms;
  updated_at: string;
}

/** What a manager may do WITHOUT asking the owner. Everything defaults to OFF. */
export interface Perms {
  void?: boolean;          // cancel (void) a sale
  price?: boolean;         // change a price at the till
  discount?: boolean;      // give discounts…
  discount_max?: number;   // …up to this % of the bill
  stock_down?: boolean;    // lower stock (stock count / write-off)
  edit_products?: boolean; // change a product's price or cost
  profit?: boolean;        // see cost prices and profit
  drawer?: boolean;        // open the cash drawer without a sale
}

/** One line in the shop's tamper-proof activity log (server: append-only, nobody can edit or delete). */
export type AuditAction =
  | "void_sale" | "price_till" | "discount" | "product_price" | "stock_down" | "drawer_open" | "cash_count" | "perms_change"
  | "items_removed" | "cart_cleared" | "held_deleted" | "device_removed";
export interface AuditEntry {
  id: string;
  shop_id: string;
  staff_id: string | null;
  staff_name: string;
  action: AuditAction;
  summary: string;
  amount: number | null;
  details: Record<string, unknown>;
  approved_by: string | null;
  device_id: string | null;
  created_at: string;
}

export interface Category {
  id: string;
  shop_id: string;
  name: string;
  color: string;
  sort: number;
  deleted: boolean;
  updated_at: string;
}

export interface Product {
  id: string;
  shop_id: string;
  category_id: string | null;
  name: string;
  barcode: string | null;
  price: number;
  cost: number;
  stock: number;
  low_stock: number;
  unit: string;
  active: boolean;
  /** Sold / received in packs too: e.g. 24 bottles in a "crate", 30 sachets in a "bag". */
  pack_size?: number | null;
  pack_name?: string | null;
  /** Price for one whole pack (often cheaper than pack_size × price). Empty = pack_size × price. */
  pack_price?: number | null;
  /** Earliest expiry date of the stock on the shelf (YYYY-MM-DD). */
  expiry?: string | null;
  updated_at: string;
}

export interface Customer {
  id: string;
  shop_id: string;
  name: string;
  phone: string | null;
  balance: number;
  updated_at: string;
}

export interface SaleItem {
  product_id: string | null;
  name: string;
  qty: number;
  price: number;
  cost: number;
  line_total: number;
}

export interface Sale {
  id: string;
  shop_id: string;
  receipt_no: string;
  staff_id: string | null;
  staff_name: string;
  customer_id: string | null;
  customer_name?: string | null;
  subtotal: number;
  discount: number;
  total: number;
  paid: number;
  change_given: number;
  payment_method: PaymentMethod;
  /** MoMo transaction ID from the payment SMS (MoMo sales only). */
  momo_ref?: string | null;
  status: "completed" | "voided";
  void_reason?: string | null;
  device_id: string;
  created_at: string;
  items: SaleItem[];
  synced: 0 | 1;
}

export interface CustomerPayment {
  id: string;
  shop_id: string;
  customer_id: string;
  amount: number;
  staff_name: string;
  created_at: string;
}

export interface StockMove {
  id: string;
  shop_id: string;
  product_id: string;
  qty_change: number;
  reason: "sale" | "restock" | "adjust" | "void" | "opening";
  staff_name: string;
  note?: string | null;
  created_at: string;
}

export type OutboxType =
  | "sale"
  | "void_sale"
  | "upsert_product"
  | "adjust_stock"
  | "upsert_category"
  | "upsert_customer"
  | "customer_payment"
  | "upsert_staff"
  | "update_shop"
  | "audit";

export interface OutboxItem {
  seq?: number;
  type: OutboxType;
  payload: unknown;
  created_at: string;
  attempts: number;
  last_error?: string | null;
}

export interface Meta {
  key: string;
  value: unknown;
}

/** Demo-only: pretend shops for previewing the admin (rent) panel without Supabase. */
export interface AdminShop extends Shop {
  created_at: string;
  last_payment?: string | null;
  /** The shop that brought this shop to TaadiPOS (gets a free month when this shop first pays). */
  referred_by?: string | null;
  /** When the referring shop got its free month (only once per referred shop). */
  referral_rewarded_at?: string | null;
}
export interface AdminRent {
  id: string;
  shop_id: string;
  amount: number;
  months: number;
  period_start: string;
  period_end: string;
  received_by: string;
  note?: string | null;
  created_at: string;
  /** rent = cash received · referral = free month (GH₵0) for bringing another shop */
  kind?: "rent" | "referral";
}
export interface Lead {
  id: string;
  name: string;
  phone: string;
  business?: string | null;
  area?: string | null;
  message?: string | null;
  status: "new" | "contacted" | "won" | "lost";
  created_at: string;
}

class TaadiDB extends Dexie {
  shop!: Table<Shop, string>;
  staff!: Table<Staff, string>;
  categories!: Table<Category, string>;
  products!: Table<Product, string>;
  customers!: Table<Customer, string>;
  sales!: Table<Sale, string>;
  customerPayments!: Table<CustomerPayment, string>;
  stockMoves!: Table<StockMove, string>;
  outbox!: Table<OutboxItem, number>;
  meta!: Table<Meta, string>;
  adminShops!: Table<AdminShop, string>;
  adminRent!: Table<AdminRent, string>;
  leads!: Table<Lead, string>;
  audit!: Table<AuditEntry, string>;

  constructor() {
    super("taadipos");
    this.version(1).stores({
      shop: "id",
      staff: "id, name",
      categories: "id, sort",
      products: "id, name, barcode, category_id, active",
      customers: "id, name, phone",
      sales: "id, created_at, receipt_no, synced, customer_id, status",
      customerPayments: "id, customer_id, created_at",
      stockMoves: "id, product_id, created_at",
      outbox: "++seq, type",
      meta: "key",
      adminShops: "id, name",
      adminRent: "id, shop_id, created_at",
      leads: "id, created_at",
    });
    // v2: owner protection — local copy of the activity log
    this.version(2).stores({ audit: "id, created_at, action" });
  }
}

export const db = new TaadiDB();

export async function getMeta<T>(key: string, fallback: T): Promise<T> {
  const row = await db.meta.get(key);
  return (row?.value as T) ?? fallback;
}
export async function setMeta(key: string, value: unknown) {
  await db.meta.put({ key, value });
}

/** Stable id for this till/device, used in receipt numbers (e.g. "A7-000123"). */
export async function getDeviceId(): Promise<string> {
  let id = await getMeta<string | null>("deviceId", null);
  if (!id) {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    id = Array.from({ length: 2 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
    await setMeta("deviceId", id);
  }
  return id;
}

export async function nextReceiptNo(): Promise<string> {
  const dev = await getDeviceId();
  return db.transaction("rw", db.meta, async () => {
    const n = (await getMeta<number>("receiptSeq", 0)) + 1;
    await setMeta("receiptSeq", n);
    return `${dev}-${String(n).padStart(6, "0")}`;
  });
}

/** Wipe all shop data on this device (sign out / reset demo). */
export async function clearLocalShopData() {
  await db.transaction(
    "rw",
    [db.shop, db.staff, db.categories, db.products, db.customers, db.sales, db.customerPayments, db.stockMoves, db.outbox, db.audit],
    async () => {
      await Promise.all([
        db.shop.clear(), db.staff.clear(), db.categories.clear(), db.products.clear(), db.customers.clear(),
        db.sales.clear(), db.customerPayments.clear(), db.stockMoves.clear(), db.outbox.clear(), db.audit.clear(),
      ]);
    },
  );
  await db.meta.bulkDelete(["lastPull", "mode", "staffId", "deviceStatus"]);
}
