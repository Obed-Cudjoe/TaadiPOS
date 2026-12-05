import { db, setMeta, type AdminRent, type AdminShop, type AuditEntry, type Category, type Lead, type Product, type Sale, type Staff } from "./db";
import { hashPin } from "../lib/pin";
import { uuid } from "../lib/id";
import { addDays, r2, startOfDay, toISODate } from "../lib/format";

/**
 * Demo data: a typical busy provision shop at Market Circle, Takoradi.
 * Barcodes use the 200-range (in-store codes) so they never clash with real products.
 * Demo PINs: Owner "Auntie Esi" = 1234, Cashier "Kojo" = 0000.
 */
export const DEMO_SHOP_ID = "00000000-0000-4000-8000-000000000001";

const ean13 = (n: number) => {
  const base = `200${String(n).padStart(9, "0")}`;
  const sum = base.split("").reduce((s, d, i) => s + Number(d) * (i % 2 ? 3 : 1), 0);
  return base + ((10 - (sum % 10)) % 10);
};

const CATS: [string, string][] = [
  ["Drinks", "#0EA5E9"],
  ["Provisions", "#F59E0B"],
  ["Rice & Grains", "#84CC16"],
  ["Toiletries", "#A855F7"],
  ["Household", "#14B8A6"],
  ["Snacks", "#F43F5E"],
  ["Baby & Health", "#EC4899"],
  ["Stationery", "#6366F1"],
];

// name, category index, price (GH₵), cost, stock, unit
const PRODUCTS: [string, number, number, number, number, string][] = [
  ["Coca-Cola 500ml", 0, 9, 7, 96, "btl"],
  ["Fanta Orange 500ml", 0, 9, 7, 72, "btl"],
  ["Voltic Water 500ml", 0, 4, 2.8, 140, "btl"],
  ["Voltic Water 1.5L", 0, 9, 6.5, 48, "btl"],
  ["Malta Guinness Can", 0, 13, 10.5, 60, "can"],
  ["Kalyppo Fruit Drink", 0, 3.5, 2.5, 120, "pc"],
  ["Bel-Aqua Sachet (bag)", 0, 8, 6, 40, "bag"],
  ["Milo Tin 400g", 1, 72, 61, 18, "tin"],
  ["Ideal Milk 160g", 1, 12, 9.8, 64, "tin"],
  ["Peak Milk Tin 160g", 1, 15, 12.5, 4, "tin"],
  ["Nido Powdered Milk 400g", 1, 85, 72, 10, "tin"],
  ["Gino Tomato Paste 70g", 1, 3, 2.2, 200, "sachet"],
  ["Titus Sardine 125g", 1, 18, 14.5, 36, "tin"],
  ["Frytol Cooking Oil 1L", 1, 48, 41, 22, "btl"],
  ["Indomie Chicken 70g", 1, 6, 4.6, 180, "pc"],
  ["Lipton Yellow Label 25s", 1, 22, 17.5, 3, "box"],
  ["St. Louis Sugar Cubes 500g", 1, 28, 23, 26, "box"],
  ["Royal Aroma Rice 5kg", 2, 165, 145, 12, "bag"],
  ["Royal Aroma Rice 1kg", 2, 36, 30, 30, "bag"],
  ["Gari (Kivo) 1kg", 2, 25, 19, 20, "bag"],
  ["Tom Brown 500g", 2, 20, 15, 15, "pack"],
  ["Key Soap Bar", 3, 10, 7.5, 60, "pc"],
  ["Geisha Soap", 3, 9, 6.8, 2, "pc"],
  ["Pepsodent Toothpaste 140g", 3, 16, 12.5, 24, "pc"],
  ["Rexona Roll-on", 3, 32, 26, 14, "pc"],
  ["Omo Detergent 500g", 4, 26, 21, 30, "pack"],
  ["Sunlight Dishwash 750ml", 4, 18, 14, 18, "btl"],
  ["Rambo Insecticide 300ml", 4, 38, 31, 9, "can"],
  ["Toilet Roll (single)", 4, 5, 3.5, 90, "pc"],
  ["Pringles Original", 5, 35, 28, 12, "can"],
  ["Digestive Biscuits", 5, 12, 9, 40, "pack"],
  ["Plantain Chips", 5, 5, 3, 50, "pack"],
  ["Fan Ice Vanilla", 5, 5, 3.6, 0, "pc"],
  ["Pampers Size 4 (pack)", 6, 95, 82, 8, "pack"],
  ["Paracetamol (card)", 6, 4, 2.5, 70, "card"],
  ["Always Pads", 6, 25, 20, 20, "pack"],
  ["Exercise Book 80 leaves", 7, 6, 4, 100, "pc"],
  ["Bic Pen Blue", 7, 2, 1.2, 150, "pc"],
];

export async function seedDemo() {
  const now = new Date();
  const iso = now.toISOString();
  const shop_id = DEMO_SHOP_ID;

  const staff: Staff[] = [
    { id: uuid(), shop_id, name: "Auntie Esi", role: "owner", pin_hash: await hashPin(shop_id, "1234"), active: true, updated_at: iso },
    { id: uuid(), shop_id, name: "Kojo", role: "cashier", pin_hash: await hashPin(shop_id, "0000"), active: true, updated_at: iso },
    { id: uuid(), shop_id, name: "Abena", role: "manager", pin_hash: await hashPin(shop_id, "2222"), active: true, perms: { discount: true, discount_max: 10 }, updated_at: iso },
  ];
  const categories: Category[] = CATS.map(([name, color], i) => ({
    id: uuid(), shop_id, name, color, sort: i, deleted: false, updated_at: iso,
  }));
  const products: Product[] = PRODUCTS.map(([name, ci, price, cost, stock, unit], i) => ({
    id: uuid(), shop_id, category_id: categories[ci]!.id, name, barcode: ean13(i + 1),
    price, cost, stock, low_stock: 5, unit, active: true, updated_at: iso,
  }));
  // Crates / packs and expiry dates, so the demo shows those features
  const PACKS: Record<string, [string, number, number]> = {
    "Coca-Cola 500ml": ["crate", 24, 200], "Fanta Orange 500ml": ["crate", 24, 200], "Voltic Water 500ml": ["pack", 12, 45],
    "Malta Guinness Can": ["carton", 24, 300], "Indomie Chicken 70g": ["carton", 40, 220], "Ideal Milk 160g": ["carton", 48, 550],
  };
  const EXP: Record<string, number> = { "Peak Milk Tin 160g": 12, "Ideal Milk 160g": 26, "Digestive Biscuits": -3, "Milo Tin 400g": 240, "Tom Brown 500g": 90 };
  for (const p of products) {
    const pk = PACKS[p.name];
    if (pk) { p.pack_name = pk[0]; p.pack_size = pk[1]; p.pack_price = pk[2]; }
    if (EXP[p.name] !== undefined) p.expiry = toISODate(addDays(now, EXP[p.name]!));
  }

  // ~14 days of believable history so the reports look alive.
  const sales: Sale[] = [];
  let seq = 0;
  for (let d = 13; d >= 0; d--) {
    const day = addDays(now, -d);
    const count = d === 0 ? 9 : 14 + Math.floor(Math.random() * 14);
    for (let k = 0; k < count; k++) {
      const t = new Date(day);
      t.setHours(7 + Math.floor(Math.random() * 13), Math.floor(Math.random() * 60), 0, 0);
      if (d === 0 && t > now) t.setTime(now.getTime() - Math.random() * 3600_000 * 3);
      const n = 1 + Math.floor(Math.random() * 4);
      const items = Array.from({ length: n }, () => {
        const p = products[Math.floor(Math.random() * products.length)]!;
        const qty = 1 + Math.floor(Math.random() * 3);
        return { product_id: p.id, name: p.name, qty, price: p.price, cost: p.cost, line_total: r2(qty * p.price) };
      });
      const total = r2(items.reduce((s, i) => s + i.line_total, 0));
      const pm = Math.random() < 0.74 ? "cash" : "momo";
      const paid = pm === "cash" ? Math.ceil(total / 10) * 10 : total;
      const st = staff[Math.random() < 0.6 ? 1 : 0]!;
      seq++;
      sales.push({
        id: uuid(), shop_id, receipt_no: `DM-${String(seq).padStart(6, "0")}`, staff_id: st.id, staff_name: st.name,
        customer_id: null, customer_name: null,
        subtotal: total, discount: 0, total, paid, change_given: r2(paid - total > 0 && pm === "cash" ? paid - total : 0),
        payment_method: pm as Sale["payment_method"], status: "completed", device_id: "DM", created_at: t.toISOString(),
        items, synced: 1,
      });
    }
  }

  // A little "owner protection" history for today so the warning signs card has something to show.
  const audit: AuditEntry[] = [];
  const todays = sales.filter((x) => x.created_at >= startOfDay(now).toISOString() && x.staff_name === "Kojo");
  const v = todays[0];
  if (v) {
    v.status = "voided"; v.void_reason = "Customer returned";
    audit.push({ id: uuid(), shop_id, staff_id: staff[1]!.id, staff_name: "Kojo", action: "void_sale", amount: v.total, approved_by: "Auntie Esi", device_id: "DM",
      summary: `Cancelled receipt ${v.receipt_no} (Kojo's sale, GH₵${v.total.toFixed(2)}): Customer returned`, details: { sale_id: v.id, receipt_no: v.receipt_no, seller: "Kojo", reason: "Customer returned" },
      created_at: new Date(Math.min(now.getTime(), new Date(v.created_at).getTime() + 600_000)).toISOString() });
  }
  const milo = products.find((x) => x.name.startsWith("Milo")) ?? products[0]!;
  audit.push({ id: uuid(), shop_id, staff_id: staff[2]!.id, staff_name: "Abena", action: "stock_down", amount: r2(2 * milo.cost), approved_by: "Auntie Esi", device_id: "DM",
    summary: `${milo.name}: stock lowered by 2 (${milo.stock + 2} → ${milo.stock}) · Damaged tins`, details: { product_id: milo.id, name: milo.name, qty: 2, from: milo.stock + 2, to: milo.stock, note: "Damaged tins" },
    created_at: new Date(now.getTime() - 3600_000).toISOString() });
  const paidAfter = sales.filter((x) => x.created_at >= startOfDay(now).toISOString() && x.staff_name === "Kojo" && x.status === "completed").at(-1);
  if (paidAfter) {
    const coke = products[0]!;
    audit.push({ id: uuid(), shop_id, staff_id: staff[1]!.id, staff_name: "Kojo", action: "items_removed", amount: r2(2 * coke.price), approved_by: null, device_id: "DM",
      summary: `Receipt ${paidAfter.receipt_no}: taken off before payment: 2× ${coke.name} (GH₵${(2 * coke.price).toFixed(2)})`,
      details: { sale_id: paidAfter.id, receipt_no: paidAfter.receipt_no, items: [{ name: coke.name, qty: 2, price: coke.price, at: paidAfter.created_at }], sale_total: paidAfter.total },
      created_at: paidAfter.created_at });
  }

  await db.transaction("rw", [db.shop, db.staff, db.categories, db.products, db.sales, db.meta, db.audit], async () => {
    await db.audit.bulkPut(audit);
    await db.shop.put({
      id: shop_id, name: "Auntie Esi Provisions", code: "MKC01", owner_name: "Esi Arthur", phone: "0244000111",
      address: "Shop 14, Market Circle", area: "Takoradi", receipt_header: "Market Circle, Takoradi",
      receipt_footer: "Thank you! Goods sold are not returnable.", receipt_width: 58, plan: "standard",
      monthly_fee: 200, paid_until: toISODate(addDays(now, 19)), grace_days: 3, status: "active", updated_at: iso, whatsapp: "0244000111",
    });
    await db.staff.bulkPut(staff);
    await db.categories.bulkPut(categories);
    await db.products.bulkPut(products);
    await db.sales.bulkPut(sales);
    await setMeta("receiptSeq", 0);
    await setMeta("mode", "demo");
  });
}

/** Demo data for the admin (rent collection) panel. */
export async function seedAdminDemo() {
  if ((await db.adminShops.count()) > 0) return;
  const now = new Date();
  const mk = (name: string, code: string, area: string, owner: string, phone: string, plan: AdminShop["plan"], fee: number, paidOffset: number, status: AdminShop["status"] = "active", ageMonths = 3): AdminShop => ({
    id: uuid(), name, code, area, owner_name: owner, phone, plan, monthly_fee: fee,
    paid_until: toISODate(addDays(now, paidOffset)), grace_days: 3, status, receipt_width: 58,
    created_at: addDays(now, -30 * ageMonths - 5).toISOString(),
  });
  const shops = [
    mk("Auntie Esi Provisions", "MKC01", "Market Circle", "Esi Arthur", "0244000111", "standard", 200, 19, "active", 11),
    { ...mk("Blessed Hands Mini Mart", "ANJ02", "Anaji", "Kwame Asante", "0209111222", "supermarket", 400, 4, "active", 10), extra_devices: 1 },
    mk("Effia Cool Pharmacy", "EFF03", "Effia", "Dr. Adjoa Bentil", "0557333444", "standard", 200, -2, "active", 8),
    mk("Kwesimintsim Cold Store", "KWS04", "Kwesimintsim", "Fiifi Quansah", "0277555666", "starter", 120, -9, "suspended", 6),
    mk("Sekondi Fashion Hub", "SEK05", "Sekondi", "Akua Mensah", "0246777888", "starter", 120, 27, "active", 4),
    mk("Tanokrom Building Supplies", "TNK06", "Tanokrom", "Ebo Taylor", "0505999000", "standard", 200, 11, "active", 9),
    mk("Circle Phone Accessories", "MKC07", "Market Circle", "Yaw Ofori", "0243222333", "starter", 120, -1, "active", 2),
    mk("Anaji Fresh Pharmacy", "ANJ08", "Anaji", "Mavis Eshun", "0558444555", "standard", 200, 0, "active", 0.5),
  ];
  const by = (code: string) => shops.find((s) => s.code === code)!;
  // Referrals: Blessed Hands brought Tanokrom (free month already given);
  // Auntie Esi brought Anaji Fresh Pharmacy (still on trial: her free month comes when they pay, try it in Collect)
  Object.assign(by("TNK06"), { referred_by: by("ANJ02").id, referral_rewarded_at: addDays(now, -30 * 9 + 9).toISOString() });
  Object.assign(by("ANJ08"), { referred_by: by("MKC01").id });
  const ages: Record<string, number> = { MKC01: 11, ANJ02: 10, EFF03: 8, KWS04: 6, SEK05: 4, TNK06: 9, MKC07: 2, ANJ08: 0 };
  const rent: AdminRent[] = shops.flatMap((s) => Array.from({ length: ages[s.code] ?? 0 }, (_, i) => i + 1).map((k) => ({
    id: uuid(), shop_id: s.id, amount: s.monthly_fee, months: 1, kind: "rent" as const,
    period_start: toISODate(addDays(new Date(s.paid_until), -30 * k)),
    period_end: toISODate(addDays(new Date(s.paid_until), -30 * (k - 1))),
    received_by: "Me", note: "Cash", created_at: addDays(new Date(s.paid_until), -30 * k - (k % 3)).toISOString(),
  })));
  rent.push({ id: uuid(), shop_id: by("ANJ02").id, amount: 0, months: 1, kind: "referral", period_start: toISODate(addDays(now, -30 * 9 + 9)), period_end: toISODate(addDays(now, -30 * 8 + 9)),
    received_by: "Referral", note: "Free month for bringing Tanokrom Building Supplies to TaadiPOS", created_at: addDays(now, -30 * 9 + 9).toISOString() });
  const leads: Lead[] = [
    { id: uuid(), name: "Nana Yaa", phone: "0244556677", business: "Provision shop", area: "Apremdo", message: "I want to see how the scanner works", status: "new", created_at: addDays(now, -1).toISOString() },
    { id: uuid(), name: "Kofi Boateng", phone: "0209988776", business: "Spare parts", area: "Takoradi Harbour", message: "Can it work without internet?", status: "contacted", created_at: addDays(now, -3).toISOString() },
  ];
  await db.adminShops.bulkPut(shops);
  await db.adminRent.bulkPut(rent);
  await db.leads.bulkPut(leads);
}
