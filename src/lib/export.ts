/**
 * "Download my data": the shop owner can take ALL their products and sales out of TaadiPOS at any
 * time, as CSV files that open in Excel / Google Sheets. Cloud shops download from the server (every
 * till, all time) and add any sales on this device that haven't uploaded yet.
 */
import { db, type Sale } from "../db/db";
import { supabase } from "./supabase";

export type Row = Record<string, string | number | null | undefined>;

export function toCsv(rows: Row[], cols: string[]) {
  const cell = (v: unknown) => {
    const s = v == null ? "" : String(v);
    // Stop spreadsheet formula injection (a product called "=HYPERLINK(...)") and quote when needed.
    const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return "\uFEFF" + [cols.join(","), ...rows.map((r) => cols.map((c) => cell(r[c])).join(","))].join("\r\n");
}

export function saveCsv(name: string, csv: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

const stamp = () => new Date().toISOString().slice(0, 10);
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "shop";

export async function exportProducts(shopName: string) {
  const cats = new Map((await db.categories.toArray()).map((c) => [c.id, c.name]));
  const rows = (await db.products.orderBy("name").toArray()).map((p) => ({
    name: p.name, barcode: p.barcode ?? "", category: (p.category_id && cats.get(p.category_id)) || "", unit: p.unit ?? "",
    price: p.price, cost: p.cost, stock: p.stock, low_stock_alert: p.low_stock, active: p.active ? "yes" : "no",
  }));
  saveCsv(`taadipos-${slug(shopName)}-products-${stamp()}.csv`, toCsv(rows, ["name", "barcode", "category", "unit", "price", "cost", "stock", "low_stock_alert", "active"]));
  return rows.length;
}

interface ServerSale extends Omit<Sale, "items" | "synced"> { sale_items: { name: string; qty: number; price: number; cost: number; line_total: number }[] }

async function allSales(onProgress?: (n: number) => void): Promise<Sale[]> {
  const local = await db.sales.toArray();
  if (!supabase || !navigator.onLine) return local;
  const out: Sale[] = [];
  const page = 1000;
  for (let from = 0; ; from += page) {
    const { data, error } = await supabase.from("sales")
      .select("id,shop_id,receipt_no,staff_id,staff_name,customer_id,subtotal,discount,total,paid,change_given,payment_method,status,void_reason,device_id,created_at,sale_items(name,qty,price,cost,line_total)")
      .order("created_at", { ascending: true }).range(from, from + page - 1);
    if (error) throw new Error(error.message);
    for (const s of (data ?? []) as unknown as ServerSale[]) {
      const { sale_items, ...rest } = s;
      out.push({ ...rest, items: sale_items.map((i) => ({ ...i, product_id: null })) as unknown as Sale["items"], synced: 1 });
    }
    onProgress?.(out.length);
    if (!data || data.length < page) break;
  }
  const seen = new Set(out.map((s) => s.id));
  for (const s of local) if (!seen.has(s.id)) out.push(s); // not uploaded yet
  return out.sort((a, b) => a.created_at.localeCompare(b.created_at));
}

const n = (v: unknown) => Number(v ?? 0);

export async function exportSales(shopName: string, onProgress?: (n: number) => void) {
  const sales = await allSales(onProgress);
  const when = (iso: string) => { const d = new Date(iso); return { date: d.toLocaleDateString("en-CA"), time: d.toLocaleTimeString("en-GB", { hour12: false }) }; };
  const head = sales.map((s) => ({
    ...when(s.created_at), receipt_no: s.receipt_no, staff: s.staff_name, payment: s.payment_method, items: s.items.length,
    subtotal: n(s.subtotal), discount: n(s.discount), total: n(s.total), paid: n(s.paid), change: n(s.change_given),
    status: s.status, void_reason: s.void_reason ?? "", uploaded: s.synced ? "yes" : "not yet",
  }));
  const lines = sales.flatMap((s) => s.items.map((i) => ({
    ...when(s.created_at), receipt_no: s.receipt_no, status: s.status, product: i.name, qty: n(i.qty), price: n(i.price), cost: n(i.cost), line_total: n(i.line_total),
  })));
  const base = `taadipos-${slug(shopName)}`;
  saveCsv(`${base}-sales-${stamp()}.csv`, toCsv(head, ["date", "time", "receipt_no", "staff", "payment", "items", "subtotal", "discount", "total", "paid", "change", "status", "void_reason", "uploaded"]));
  // Give the browser a moment between the two downloads.
  await new Promise((r) => setTimeout(r, 600));
  saveCsv(`${base}-sale-items-${stamp()}.csv`, toCsv(lines, ["date", "time", "receipt_no", "status", "product", "qty", "price", "cost", "line_total"]));
  return { sales: head.length, lines: lines.length };
}
