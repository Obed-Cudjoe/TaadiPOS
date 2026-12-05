import type { AuditEntry, Product, Sale, Shop } from "../db/db";
import { expiryState } from "./packs";
import { itemDisplay } from "./packs";
import { plainMoney, r2 } from "./format";

/**
 * END-OF-DAY SUMMARY for WhatsApp. Plain text (WhatsApp *bold*), short enough to read on a small phone.
 * Whole shop (owner / manager) or one cashier's shift.
 */
const ghs = (n: number) => `GH₵${plainMoney(n)}`;
const sum = (xs: Sale[]) => r2(xs.reduce((a, s) => a + s.total, 0));

export interface SummaryInput {
  shop: Shop;
  sales: Sale[];            // today's sales (all, including voided)
  audit?: AuditEntry[];     // today's activity
  products?: Product[];     // for stock warnings (whole-shop summary only)
  showProfit?: boolean;
  cashier?: string;         // set = one cashier's shift summary
  ownerIds?: Set<string>;   // owner actions are not "warnings"
  now?: Date;
}

export function buildDaySummary(x: SummaryInput): string {
  const now = x.now ?? new Date();
  const ok = x.sales.filter((s) => s.status === "completed");
  const voided = x.sales.filter((s) => s.status === "voided");
  const total = sum(ok);
  const cash = sum(ok.filter((s) => s.payment_method === "cash"));
  const momo = sum(ok.filter((s) => s.payment_method === "momo"));
  const disc = r2(ok.reduce((a, s) => a + s.discount, 0));
  const L: string[] = [];
  const day = now.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  const time = now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

  L.push(`*${x.shop.name}*${x.cashier ? ` · ${x.cashier}'s shift` : " · end of day"}`);
  L.push(`${day}, ${time}`);
  L.push("");
  L.push(`💰 *Sales: ${ghs(total)}* (${ok.length} receipt${ok.length === 1 ? "" : "s"})`);
  L.push(`💵 Cash: ${ghs(cash)}`);
  L.push(`📱 MoMo: ${ghs(momo)}`);
  if (x.showProfit && !x.cashier) {
    const cost = r2(ok.reduce((a, s) => a + s.items.reduce((b, i) => b + i.cost * i.qty, 0), 0));
    L.push(`📈 Profit: ${ghs(r2(total - cost))}`);
  }
  if (disc > 0) L.push(`🏷️ Discounts: ${ghs(disc)}`);
  if (voided.length) L.push(`❌ Cancelled: ${voided.length} (${ghs(sum(voided))})`);

  const audit = x.audit ?? [];
  const counts = audit.filter((a) => a.action === "cash_count").sort((a, b) => a.created_at.localeCompare(b.created_at));
  if (counts.length) {
    L.push("");
    for (const c of counts.slice(-3)) {
      const d = Number(c.amount ?? 0);
      L.push(`🧮 Cash count by ${c.staff_name}: ${d === 0 ? "exact ✅" : d < 0 ? `SHORT ${ghs(-d)} ⚠️` : `over ${ghs(d)}`}`);
    }
  }

  // Top sellers (pack lines counted in single units)
  const top = new Map<string, { name: string; units: number; total: number }>();
  ok.forEach((s) => s.items.forEach((i) => {
    const k = i.product_id ?? i.name;
    const name = itemDisplay(i).name;
    const t = top.get(k) ?? { name, units: 0, total: 0 };
    t.units = r2(t.units + i.qty); t.total = r2(t.total + i.line_total);
    top.set(k, t);
  }));
  const best = [...top.values()].sort((a, b) => b.total - a.total).slice(0, 5);
  if (best.length) {
    L.push("");
    L.push("🔥 *Best sellers*");
    best.forEach((b, i) => L.push(`${i + 1}. ${b.name} ×${b.units} · ${ghs(b.total)}`));
  }

  // Staff (whole-shop only)
  if (!x.cashier) {
    const by = new Map<string, { n: number; t: number }>();
    ok.forEach((s) => { const v = by.get(s.staff_name) ?? { n: 0, t: 0 }; v.n++; v.t = r2(v.t + s.total); by.set(s.staff_name, v); });
    if (by.size > 1) {
      L.push("");
      L.push("👥 *Staff*");
      [...by.entries()].sort((a, b) => b[1].t - a[1].t).forEach(([n, v]) => L.push(`${n}: ${ghs(v.t)} (${v.n})`));
    }
  }

  // Warning signs
  const staffDid = audit.filter((a) => !(a.staff_id && x.ownerIds?.has(a.staff_id)));
  const of = (...k: string[]) => staffDid.filter((a) => k.includes(a.action));
  const amt = (xs: AuditEntry[]) => r2(xs.reduce((a, e) => a + Number(e.amount ?? 0), 0));
  const warn: string[] = [];
  const removed = of("items_removed", "cart_cleared", "held_deleted");
  if (removed.length) warn.push(`${removed.length}× items taken off before payment (${ghs(amt(removed))})`);
  const cuts = of("price_till");
  if (cuts.length) warn.push(`${cuts.length}× price cut at the till (${ghs(amt(cuts))} less)`);
  const drawer = of("drawer_open");
  if (drawer.length) warn.push(`Drawer opened ${drawer.length}× without a sale`);
  const down = of("stock_down");
  if (down.length) warn.push(`Stock lowered ${down.length}×`);
  if (warn.length) {
    L.push("");
    L.push("⚠️ *Check these*");
    warn.forEach((w) => L.push(`• ${w}`));
  }

  if (x.products && !x.cashier) {
    const act = x.products.filter((p) => p.active);
    const out = act.filter((p) => p.stock <= 0);
    const low = act.filter((p) => p.stock > 0 && p.stock <= p.low_stock);
    const exp = act.filter((p) => expiryState(p) && p.stock > 0);
    const list = (ps: Product[]) => ps.slice(0, 6).map((p) => p.name).join(", ") + (ps.length > 6 ? ` +${ps.length - 6} more` : "");
    if (out.length || low.length || exp.length) {
      L.push("");
      L.push("📦 *Stock*");
      if (out.length) L.push(`Finished: ${list(out)}`);
      if (low.length) L.push(`Low: ${list(low)}`);
      if (exp.length) L.push(`Expiring/expired: ${list(exp)}`);
    }
  }
  L.push("");
  L.push("_Sent from TaadiPOS_");
  return L.join("\n");
}

/** Ghana number → wa.me format (0241234567 → 233241234567). Empty = let WhatsApp ask who to send to. */
export function waNumber(raw?: string | null): string {
  const d = (raw ?? "").replace(/\D/g, "");
  if (!d) return "";
  if (d.startsWith("233")) return d;
  if (d.startsWith("0")) return `233${d.slice(1)}`;
  return d.length === 9 ? `233${d}` : d;
}

export const waLink = (to: string | null | undefined, text: string) => `https://wa.me/${waNumber(to)}?text=${encodeURIComponent(text)}`;
