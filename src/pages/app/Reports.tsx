import { useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Banknote, CalendarClock, Coins, MessageCircle, PackageSearch, Printer, ReceiptText, ShoppingBasket, Snail, TrendingUp, Truck } from "lucide-react";
import { db, type Product } from "../../db/db";
import { expiryState, expiryText, hasPack, itemDisplay, packNames } from "../../lib/packs";
import { buildDaySummary, waLink } from "../../lib/summary";
import { colsFor, twoCols, type RLine } from "../../hardware/receipt";
import { useSession } from "../../lib/session";
import { allowed } from "../../lib/perms";
import { addDays, cedi, fmtDate, r2, startOfDay, toISODate } from "../../lib/format";
import { buildDayReport, type DayReport } from "../../hardware/receipt";
import { printLines } from "../../hardware/printer";
import { Button, PageHeader, Segmented, Stat, useToast } from "../../components/ui";

type Range = "today" | "yesterday" | "7d" | "30d";

export default function Reports() {
  const { shop, staff } = useSession();
  const toast = useToast();
  const seeProfit = allowed(staff, "profit");
  const [range, setRange] = useState<Range>("today");
  const { from, to, days } = useMemo(() => {
    const today = startOfDay();
    if (range === "today") return { from: today, to: addDays(today, 1), days: 1 };
    if (range === "yesterday") return { from: addDays(today, -1), to: today, days: 1 };
    if (range === "7d") return { from: addDays(today, -6), to: addDays(today, 1), days: 7 };
    return { from: addDays(today, -29), to: addDays(today, 1), days: 30 };
  }, [range]);

  const sales = useLiveQuery(() => db.sales.where("created_at").between(from.toISOString(), to.toISOString()).toArray(), [from, to]) ?? [];
  const products = useLiveQuery(() => db.products.toArray(), []) ?? [];
  // Last 30 days, for how fast each product sells (reorder list), whatever range is picked above
  const since30 = useMemo(() => addDays(startOfDay(), -29).toISOString(), []);
  const sales30 = useLiveQuery(() => db.sales.where("created_at").aboveOrEqual(since30).filter((s) => s.status === "completed").toArray(), [since30]) ?? [];
  const todaySales = useLiveQuery(() => db.sales.where("created_at").aboveOrEqual(startOfDay().toISOString()).toArray(), []) ?? [];
  const todayAudit = useLiveQuery(() => db.audit.where("created_at").aboveOrEqual(startOfDay().toISOString()).toArray(), []) ?? [];
  const staffAll = useLiveQuery(() => db.staff.toArray(), []) ?? [];

  const r = useMemo(() => {
    const ok = sales.filter((s) => s.status === "completed");
    const sum = (f: (s: (typeof ok)[number]) => number) => r2(ok.reduce((a, s) => a + f(s), 0));
    const net = sum((s) => s.total);
    const cost = r2(ok.reduce((a, s) => a + s.items.reduce((b, i) => b + i.cost * i.qty, 0), 0));
    const byProduct = new Map<string, { name: string; qty: number; total: number }>();
    ok.forEach((s) => s.items.forEach((i) => {
      const k = i.product_id ?? i.name;
      const x = byProduct.get(k) ?? { name: itemDisplay(i).name, qty: 0, total: 0 };
      x.qty = r2(x.qty + i.qty); x.total = r2(x.total + i.line_total);
      byProduct.set(k, x);
    }));
    const buckets: { label: string; value: number }[] = [];
    if (days === 1) {
      for (let h = 6; h <= 22; h++) buckets.push({ label: `${h}`, value: 0 });
      ok.forEach((s) => { const h = new Date(s.created_at).getHours(); const b = buckets.find((x) => Number(x.label) === h); if (b) b.value = r2(b.value + s.total); });
    } else {
      for (let d = 0; d < days; d++) buckets.push({ label: toISODate(addDays(from, d)), value: 0 });
      ok.forEach((s) => { const b = buckets.find((x) => x.label === toISODate(new Date(s.created_at))); if (b) b.value = r2(b.value + s.total); });
    }
    return {
      count: ok.length, voided: sales.length - ok.length, net, gross: sum((s) => s.subtotal), discount: sum((s) => s.discount),
      cash: sum((s) => (s.payment_method === "cash" ? s.total : 0)), momo: sum((s) => (s.payment_method === "momo" ? s.total : 0)),
      profit: r2(net - cost),
      avg: ok.length ? r2(net / ok.length) : 0,
      top: [...byProduct.values()].sort((a, b) => b.total - a.total).slice(0, 10), buckets,
      byStaff: Object.entries(ok.reduce<Record<string, number>>((m, s) => ({ ...m, [s.staff_name]: r2((m[s.staff_name] ?? 0) + s.total) }), {})).sort((a, b) => b[1] - a[1]),
    };
  }, [sales, days, from]);

  const plan = useMemo(() => reorderPlan(products, sales30), [products, sales30]);
  const expiring = products.filter((p) => p.active && p.stock > 0 && expiryState(p)).sort((a, b) => (a.expiry ?? "").localeCompare(b.expiry ?? ""));

  const sendDay = () => {
    if (!shop) return;
    const text = buildDaySummary({ shop, sales: todaySales,
      audit: todayAudit, products, showProfit: seeProfit, ownerIds: new Set(staffAll.filter((x) => x.role === "owner").map((x) => x.id)) });
    window.open(waLink(shop.whatsapp, text), "_blank", "noopener");
  };
  const orderText = () => [`*Order for ${shop?.name ?? ""}*`, "", ...plan.reorder.map((x) => `• ${x.p.name}: ${x.orderText}`), "", "Thank you."].join("\n");
  const printOrder = async () => {
    if (!shop) return;
    const cols = colsFor(shop.receipt_width);
    const L: RLine[] = [
      { t: shop.name, align: "center", bold: true, big: true }, { t: "REORDER LIST", align: "center", bold: true }, { t: fmtDate(new Date().toISOString()), align: "center" }, { hr: true },
      ...plan.reorder.flatMap((x) => [{ t: x.p.name, bold: true }, { t: twoCols(`  have ${x.p.stock}`, `buy ${x.orderText}`, cols) }]),
      { feed: 3 },
    ];
    try { await printLines(L, shop, { drawer: false }); } catch (e) { toast((e as Error).message, "error"); }
  };
  const maxB = Math.max(1, ...r.buckets.map((b) => b.value));
  const maxTop = Math.max(1, ...r.top.map((t) => t.total));

  const printZ = async () => {
    if (!shop) return;
    const rep: DayReport = { from: toISODate(from), to: toISODate(addDays(to, -1)), staff: staff?.name ?? "", count: r.count, voided: r.voided, gross: r.gross, discount: r.discount,
      net: r.net, cash: r.cash, momo: r.momo, profit: seeProfit ? r.profit : null, top: r.top };
    try { await printLines(buildDayReport(rep, shop), shop, { drawer: false }); } catch (e) { toast((e as Error).message, "error"); }
  };

  const pie = [{ k: "Cash", v: r.cash, c: "#14a394" }, { k: "MoMo", v: r.momo, c: "#f5b700" }];
  const pieTotal = Math.max(1, r.cash + r.momo);
  let acc = 0;

  return (
    <div className="mx-auto max-w-7xl p-4 lg:p-8">
      <PageHeader title="Reports" subtitle={days === 1 ? fmtDate(from) : `${fmtDate(from)} – ${fmtDate(addDays(to, -1))}`}
        actions={<>
          <Segmented<Range> value={range} onChange={setRange} options={[{ value: "today", label: "Today" }, { value: "yesterday", label: "Yesterday" }, { value: "7d", label: "7 days" }, { value: "30d", label: "30 days" }]} />
          <Button variant="dark" onClick={printZ}><Printer className="size-4" /> Print end-of-day</Button>
          <Button onClick={sendDay} className="!bg-[#25D366] hover:!bg-[#1fb457]" title={shop?.whatsapp ? `Send today's summary to ${shop.whatsapp}` : "Set the owner's WhatsApp in Settings → Shop"}><MessageCircle className="size-4" /> WhatsApp summary</Button>
        </>} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Net sales" value={cedi(r.net)} sub={`${r.count} receipts${r.voided ? ` · ${r.voided} voided` : ""}`} icon={<TrendingUp className="size-5" />} />
        {seeProfit
          ? <Stat label="Gross profit" value={cedi(r.profit)} sub={r.net ? `${((r.profit / r.net) * 100).toFixed(0)}% margin` : "—"} icon={<Coins className="size-5" />} tone="gold" />
          : <Stat label="Discounts given" value={cedi(r.discount)} sub="Profit: owner only" icon={<Coins className="size-5" />} tone="gold" />}
        <Stat label="Cash in drawer" value={cedi(r.cash)} sub={`MoMo: ${cedi(r.momo)}`} icon={<Banknote className="size-5" />} tone="navy" />
        <Stat label="Average basket" value={cedi(r.avg)} sub="Per customer" icon={<ShoppingBasket className="size-5" />} tone="coral" />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <div className="card p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="font-bold">{days === 1 ? "Sales by hour" : "Sales by day"}</h3>
            <span className="text-xs text-navy-400">Busiest: {r.buckets.reduce((a, b) => (b.value > a.value ? b : a), r.buckets[0]!)?.label}{days === 1 ? ":00" : ""}</span>
          </div>
          <div className="flex h-56 items-end gap-1.5">
            {r.buckets.map((b) => (
              <div key={b.label} className="group flex h-full flex-1 flex-col items-center justify-end gap-1.5">
                <div className="relative w-full rounded-t-lg bg-gradient-to-t from-sea-600 to-sea-300 transition group-hover:from-gold-500 group-hover:to-gold-300" style={{ height: `${(b.value / maxB) * 100}%`, minHeight: b.value ? 4 : 2 }}>
                  <span className="pointer-events-none absolute -top-7 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-navy-900 px-1.5 py-0.5 text-[10px] font-bold text-white group-hover:block">{cedi(b.value)}</span>
                </div>
                <span className="text-[10px] font-semibold text-navy-400">{days === 1 ? b.label : days === 7 ? new Date(b.label).toLocaleDateString("en-GB", { weekday: "short" }) : new Date(b.label).getDate()}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="card p-5">
          <h3 className="mb-4 font-bold">How customers paid</h3>
          <div className="flex items-center gap-5">
            <svg viewBox="0 0 42 42" className="size-36 -rotate-90">
              <circle cx="21" cy="21" r="15.9" fill="none" stroke="#eef4fa" strokeWidth="6" />
              {pie.map((p) => {
                const pct = (p.v / pieTotal) * 100;
                const el = <circle key={p.k} cx="21" cy="21" r="15.9" fill="none" stroke={p.c} strokeWidth="6" strokeDasharray={`${pct} ${100 - pct}`} strokeDashoffset={-acc} />;
                acc += pct;
                return el;
              })}
            </svg>
            <ul className="flex-1 space-y-2.5 text-sm">
              {pie.map((p) => (
                <li key={p.k} className="flex items-center gap-2">
                  <span className="size-3 rounded-full" style={{ background: p.c }} />
                  <span className="flex-1 font-medium">{p.k}</span>
                  <span className="font-bold tabular">{cedi(p.v)}</span>
                </li>
              ))}
            </ul>
          </div>
          {r.byStaff.length > 0 && (
            <>
              <h4 className="mb-2 mt-6 text-xs font-bold uppercase tracking-wider text-navy-400">By cashier</h4>
              <ul className="space-y-1.5 text-sm">{r.byStaff.map(([n, v]) => <li key={n} className="flex justify-between"><span>{n}</span><b className="tabular">{cedi(v)}</b></li>)}</ul>
            </>
          )}
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="card p-5">
          <h3 className="mb-1 flex items-center gap-2 font-bold"><ReceiptText className="size-4 text-sea-500" /> Best sellers</h3>
          <p className="mb-4 text-xs text-navy-400">{days === 1 ? (range === "today" ? "Today" : "Yesterday") : `Last ${days} days`} · by money taken. Crates count as single units.</p>
          {r.top.length === 0 ? <p className="text-sm text-navy-400">No sales in this period.</p> : (
            <ul className="space-y-3">
              {r.top.map((t, i) => (
                <li key={t.name + i}>
                  <div className="mb-1 flex justify-between gap-2 text-sm"><span className="min-w-0 truncate font-semibold"><span className="mr-2 text-navy-300">{i + 1}</span>{t.name}</span><span className="shrink-0 tabular"><span className="text-navy-400">{t.qty} sold · </span><b>{cedi(t.total)}</b></span></div>
                  <div className="h-2 rounded-full bg-navy-50"><div className="h-2 rounded-full bg-gradient-to-r from-sea-500 to-sea-300" style={{ width: `${(t.total / maxTop) * 100}%` }} /></div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="card p-5">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 font-bold"><Truck className="size-4 text-gold-500" /> Reorder list</h3>
            {plan.reorder.length > 0 && (
              <div className="flex gap-1.5">
                <Button size="sm" variant="outline" onClick={printOrder}><Printer className="size-4" /> Print</Button>
                <a href={waLink(null, orderText())} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#25D366] px-3 text-sm font-semibold text-white"><MessageCircle className="size-4" /> To supplier</a>
              </div>
            )}
          </div>
          <p className="mb-3 text-xs text-navy-400">From the last 30 days of sales: what will finish within a week, and how much to buy for 2 weeks.</p>
          {plan.reorder.length === 0 ? <p className="rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-700">Nothing to reorder this week. 👍</p> : (
            <ul className="divide-y divide-navy-50">
              {plan.reorder.slice(0, 15).map((x) => (
                <li key={x.p.id} className="flex items-center gap-3 py-2.5 text-sm">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{x.p.name}</div>
                    <div className="text-xs text-navy-400">
                      {x.p.stock <= 0 ? <b className="text-coral-600">Finished</b> : <>Have {x.p.stock} {x.p.unit}</>}
                      {x.perDay > 0 ? <> · sells ~{x.perDay < 1 ? x.perDay.toFixed(1) : Math.round(x.perDay)}/day{x.p.stock > 0 && <> · <b className={x.daysLeft <= 2 ? "text-coral-600" : "text-gold-600"}>{x.daysLeft < 1 ? "finishes today" : `about ${Math.round(x.daysLeft)} day(s) left`}</b></>}</> : " · below your low-stock level"}
                    </div>
                  </div>
                  <span className="shrink-0 rounded-lg bg-gold-50 px-2 py-1 text-xs font-extrabold text-gold-700 ring-1 ring-gold-200">Buy {x.orderText}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="card p-5">
          <h3 className="mb-1 flex items-center gap-2 font-bold"><CalendarClock className="size-4 text-coral-500" /> Expiring soon</h3>
          <p className="mb-3 text-xs text-navy-400">Items with an expiry date within 30 days. Sell these first, or return them to the supplier.</p>
          {expiring.length === 0 ? <p className="text-sm text-navy-400">Nothing expiring in the next 30 days. (Add expiry dates in Products or Receive stock.)</p> : (
            <ul className="divide-y divide-navy-50">
              {expiring.slice(0, 12).map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <span className="min-w-0 truncate font-medium">{p.name} <span className="text-xs text-navy-400">· {p.stock} {p.unit}</span></span>
                  <span className={expiryState(p) === "expired" ? "chip shrink-0 bg-coral-500 text-white" : "chip shrink-0 bg-gold-50 text-gold-700"}>{expiryText(p)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="card p-5">
          <h3 className="mb-1 flex items-center gap-2 font-bold"><Snail className="size-4 text-navy-400" /> Slow movers</h3>
          <p className="mb-3 text-xs text-navy-400">In stock but not sold in 30 days: money sitting on the shelf. Think twice before buying more.</p>
          {plan.slow.length === 0 ? <p className="text-sm text-navy-400">Everything in stock sold at least once in 30 days. 👍</p> : (
            <ul className="divide-y divide-navy-50">
              {plan.slow.slice(0, 10).map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <span className="min-w-0 truncate font-medium">{p.name}</span>
                  <span className="shrink-0 text-xs text-navy-400">{p.stock} {p.unit}{seeProfit ? ` · ${cedi(r2(p.stock * p.cost))} at cost` : ""}</span>
                </li>
              ))}
            </ul>
          )}
          {plan.slow.length > 10 && <p className="mt-2 flex items-center gap-1 text-xs text-navy-400"><PackageSearch className="size-3.5" /> +{plan.slow.length - 10} more</p>}
        </div>
      </div>
    </div>
  );
}

/**
 * REORDER LIST. Speed = units sold in the last 30 days ÷ days (at least 7, so a brand-new product isn't
 * over-ordered). Reorder when it finishes within 7 days, or is at/below its low-stock level.
 * Buy enough for 14 days, rounded up to whole crates / packs when the product has one.
 */
const COVER_DAYS = 14, WARN_DAYS = 7;
function reorderPlan(products: Product[], sales30: { created_at: string; items: { product_id: string | null; qty: number }[] }[]) {
  const sold = new Map<string, number>();
  let first = Date.now();
  for (const s of sales30) {
    first = Math.min(first, new Date(s.created_at).getTime());
    for (const i of s.items) if (i.product_id) sold.set(i.product_id, (sold.get(i.product_id) ?? 0) + i.qty);
  }
  const span = Math.min(30, Math.max(7, Math.ceil((Date.now() - first) / 864e5)));
  const reorder: { p: Product; perDay: number; daysLeft: number; order: number; orderText: string }[] = [];
  const slow: Product[] = [];
  for (const p of products) {
    if (!p.active) continue;
    const units = sold.get(p.id) ?? 0;
    const perDay = units / span;
    const daysLeft = perDay > 0 ? Math.max(0, p.stock) / perDay : Infinity;
    if (units === 0 && p.stock > 0) slow.push(p);
    if (!(daysLeft <= WARN_DAYS || p.stock <= p.low_stock)) continue;
    let order = Math.max(perDay * COVER_DAYS - Math.max(0, p.stock), p.low_stock * 2 - Math.max(0, p.stock), 1);
    let orderText: string;
    if (hasPack(p)) {
      const packs = Math.max(1, Math.ceil(order / p.pack_size!));
      order = packs * p.pack_size!;
      orderText = `${packs} ${packNames(p, packs)}`;
    } else {
      order = Math.ceil(order);
      orderText = `${order} ${p.unit}`;
    }
    reorder.push({ p, perDay, daysLeft, order, orderText });
  }
  reorder.sort((a, b) => a.daysLeft - b.daysLeft || a.p.stock - b.p.stock);
  slow.sort((a, b) => b.stock * b.cost - a.stock * a.cost);
  return { reorder, slow };
}
