import type { Sale, Shop } from "../db/db";
import { fmtDate, fmtTime, plainMoney } from "../lib/format";

/**
 * A printer-independent receipt layout. The same lines are turned into
 *  - ESC/POS bytes for thermal printers (USB / Bluetooth / Serial / RawBT), or
 *  - HTML for normal browser printing.
 * Thermal printers can't print "₵", so receipts use "GHS".
 */
export type RLine =
  | { t: string; align?: "left" | "center" | "right"; bold?: boolean; big?: boolean }
  | { hr: true; char?: string }
  | { feed: number };

export const colsFor = (width: 58 | 80) => (width === 80 ? 48 : 32);

/** ASCII only — cheap printers use code page 437 and garble anything else. */
export const ascii = (s: string) =>
  s.replace(/₵/g, "GHS").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/[^\x20-\x7E]/g, "");

export const twoCols = (left: string, right: string, cols: number) => {
  left = ascii(left); right = ascii(right);
  const space = cols - right.length - 1;
  if (left.length > space) left = left.slice(0, Math.max(0, space));
  return left + " ".repeat(Math.max(1, cols - left.length - right.length)) + right;
};

const wrap = (text: string, cols: number) => {
  const words = ascii(text).split(/\s+/);
  const out: string[] = [];
  let line = "";
  for (const w of words) {
    if ((line + " " + w).trim().length > cols) { if (line) out.push(line); line = w.slice(0, cols); }
    else line = (line + " " + w).trim();
  }
  if (line) out.push(line);
  return out;
};

export function buildSaleReceipt(sale: Sale, shop: Shop, opts: { reprint?: boolean; customerBalance?: number } = {}): RLine[] {
  const cols = colsFor(shop.receipt_width);
  const L: RLine[] = [];
  L.push({ t: shop.name, align: "center", bold: true, big: true });
  if (shop.receipt_header) wrap(shop.receipt_header, cols).forEach((t) => L.push({ t, align: "center" }));
  if (shop.address && shop.address !== shop.receipt_header) wrap(shop.address, cols).forEach((t) => L.push({ t, align: "center" }));
  if (shop.phone) L.push({ t: `Tel: ${shop.phone}`, align: "center" });
  L.push({ hr: true });
  if (opts.reprint) L.push({ t: "*** REPRINT ***", align: "center", bold: true });
  if (sale.status === "voided") L.push({ t: "*** VOIDED ***", align: "center", bold: true });
  L.push({ t: twoCols(`Receipt: ${sale.receipt_no}`, "", cols) });
  L.push({ t: twoCols(fmtDate(sale.created_at), fmtTime(sale.created_at), cols) });
  L.push({ t: `Cashier: ${sale.staff_name}` });
  if (sale.customer_name) L.push({ t: `Customer: ${sale.customer_name}` });
  L.push({ hr: true });
  for (const it of sale.items) {
    wrap(it.name, cols).forEach((t) => L.push({ t }));
    L.push({ t: twoCols(`  ${it.qty} x ${plainMoney(it.price)}`, plainMoney(it.line_total), cols) });
  }
  L.push({ hr: true });
  L.push({ t: twoCols("Subtotal", plainMoney(sale.subtotal), cols) });
  if (sale.discount > 0) L.push({ t: twoCols("Discount", "-" + plainMoney(sale.discount), cols) });
  L.push({ t: twoCols("TOTAL GHS", plainMoney(sale.total), Math.floor(cols / 2)), bold: true, big: true });
  L.push({ hr: true, char: "-" });
  const method = sale.payment_method === "cash" ? "Cash" : sale.payment_method === "momo" ? "Mobile Money" : "Credit (book)";
  L.push({ t: twoCols("Paid by", method, cols) });
  if (sale.payment_method === "cash") {
    L.push({ t: twoCols("Cash received", plainMoney(sale.paid), cols) });
    L.push({ t: twoCols("CHANGE", plainMoney(sale.change_given), cols), bold: true });
  }
  if (sale.payment_method === "credit") {
    if (sale.paid > 0) L.push({ t: twoCols("Paid now", plainMoney(sale.paid), cols) });
    L.push({ t: twoCols("Added to book", plainMoney(sale.total - sale.paid), cols), bold: true });
    if (opts.customerBalance !== undefined) L.push({ t: twoCols("Total owed", plainMoney(opts.customerBalance), cols) });
  }
  const count = sale.items.reduce((s, i) => s + i.qty, 0);
  L.push({ t: twoCols("Items", String(count), cols) });
  L.push({ hr: true });
  if (shop.receipt_footer) wrap(shop.receipt_footer, cols).forEach((t) => L.push({ t, align: "center" }));
  L.push({ t: "Powered by TaadiPOS", align: "center" });
  L.push({ feed: 3 });
  return L;
}

export interface DayReport {
  from: string;
  to: string;
  staff: string;
  count: number;
  voided: number;
  gross: number;
  discount: number;
  net: number;
  cash: number;
  momo: number;
  credit: number;
  profit: number;
  debtPaid: number;
  top: { name: string; qty: number; total: number }[];
}

export function buildDayReport(r: DayReport, shop: Shop): RLine[] {
  const cols = colsFor(shop.receipt_width);
  const L: RLine[] = [
    { t: shop.name, align: "center", bold: true, big: true },
    { t: "END OF DAY REPORT (Z)", align: "center", bold: true },
    { t: r.from === r.to ? fmtDate(r.from) : `${fmtDate(r.from)} - ${fmtDate(r.to)}`, align: "center" },
    { t: `Printed ${fmtDate(new Date())} ${fmtTime(new Date())} by ${r.staff}`, align: "center" },
    { hr: true },
    { t: twoCols("Sales (receipts)", String(r.count), cols) },
    { t: twoCols("Voided", String(r.voided), cols) },
    { t: twoCols("Gross sales", plainMoney(r.gross), cols) },
    { t: twoCols("Discounts", "-" + plainMoney(r.discount), cols) },
    { t: twoCols("NET SALES", plainMoney(r.net), cols), bold: true },
    { hr: true },
    { t: twoCols("Cash sales", plainMoney(r.cash), cols) },
    { t: twoCols("Mobile Money", plainMoney(r.momo), cols) },
    { t: twoCols("Credit (book)", plainMoney(r.credit), cols) },
    { t: twoCols("Debt payments (cash)", plainMoney(r.debtPaid), cols) },
    { t: twoCols("CASH IN DRAWER", plainMoney(r.cash + r.debtPaid), cols), bold: true },
    { hr: true },
    { t: twoCols("Gross profit", plainMoney(r.profit), cols) },
    { hr: true },
    { t: "TOP ITEMS", bold: true },
    ...r.top.slice(0, 10).map((x) => ({ t: twoCols(`${x.qty} x ${x.name}`, plainMoney(x.total), cols) })),
    { hr: true },
    { t: "Counted cash: ____________", align: "left" as const },
    { t: "Signature:    ____________", align: "left" as const },
    { feed: 3 },
  ];
  return L;
}

export function buildTestPage(shop: Shop): RLine[] {
  const cols = colsFor(shop.receipt_width);
  return [
    { t: "TaadiPOS", align: "center", bold: true, big: true },
    { t: "Printer test OK", align: "center" },
    { hr: true },
    { t: `Paper: ${shop.receipt_width}mm (${cols} chars)` },
    { t: "0123456789".repeat(5).slice(0, cols) },
    { t: twoCols("Left", "Right", cols) },
    { t: "Bold text", bold: true },
    { hr: true },
    { t: "Akwaaba! Takoradi", align: "center" },
    { feed: 3 },
  ];
}

/** HTML version for browser / system printing. */
export function linesToHtml(lines: RLine[], width: 58 | 80) {
  const cols = colsFor(width);
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const body = lines.map((l) => {
    if ("hr" in l) return `<div>${(l.char ?? "=").repeat(cols)}</div>`;
    if ("feed" in l) return `<div style="height:${l.feed * 0.6}em"></div>`;
    const style = [`text-align:${l.align ?? "left"}`, l.bold ? "font-weight:700" : "", l.big ? "font-size:1.45em;line-height:1.2" : ""].join(";");
    return `<div style="${style}">${esc(ascii(l.t)) || "&nbsp;"}</div>`;
  }).join("");
  const paper = width === 80 ? 72 : 48;
  return `<!doctype html><html><head><meta charset="utf-8"><title>Receipt</title><style>
@page { size: ${width}mm auto; margin: 0; }
html,body { margin:0; padding:0; background:#fff; }
.r { width:${paper}mm; padding:2mm ${(width - paper) / 2}mm; font-family: "Courier New", ui-monospace, monospace; font-size:${(paper / cols) * 1.62}mm; line-height:1.25; color:#000; white-space:pre; overflow:hidden; }
</style></head><body><div class="r">${body}</div></body></html>`;
}
