import { useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Banknote, Coins, Printer, ReceiptText, ShoppingBasket, TrendingUp } from "lucide-react";
import { db } from "../../db/db";
import { useSession } from "../../lib/session";
import { addDays, cedi, fmtDate, r2, startOfDay, toISODate } from "../../lib/format";
import { buildDayReport, type DayReport } from "../../hardware/receipt";
import { printLines } from "../../hardware/printer";
import { Button, PageHeader, Segmented, Stat, useToast } from "../../components/ui";

type Range = "today" | "yesterday" | "7d" | "30d";

export default function Reports() {
  const { shop, staff } = useSession();
  const toast = useToast();
  const [range, setRange] = useState<Range>("today");
  const { from, to, days } = useMemo(() => {
    const today = startOfDay();
    if (range === "today") return { from: today, to: addDays(today, 1), days: 1 };
    if (range === "yesterday") return { from: addDays(today, -1), to: today, days: 1 };
    if (range === "7d") return { from: addDays(today, -6), to: addDays(today, 1), days: 7 };
    return { from: addDays(today, -29), to: addDays(today, 1), days: 30 };
  }, [range]);

  const sales = useLiveQuery(() => db.sales.where("created_at").between(from.toISOString(), to.toISOString()).toArray(), [from, to]) ?? [];
  const debtPays = useLiveQuery(() => db.customerPayments.where("created_at").between(from.toISOString(), to.toISOString()).toArray(), [from, to]) ?? [];
  const products = useLiveQuery(() => db.products.toArray(), []) ?? [];

  const r = useMemo(() => {
    const ok = sales.filter((s) => s.status === "completed");
    const sum = (f: (s: (typeof ok)[number]) => number) => r2(ok.reduce((a, s) => a + f(s), 0));
    const net = sum((s) => s.total);
    const cost = r2(ok.reduce((a, s) => a + s.items.reduce((b, i) => b + i.cost * i.qty, 0), 0));
    const byProduct = new Map<string, { name: string; qty: number; total: number }>();
    ok.forEach((s) => s.items.forEach((i) => {
      const k = i.product_id ?? i.name;
      const x = byProduct.get(k) ?? { name: i.name, qty: 0, total: 0 };
      x.qty += i.qty; x.total = r2(x.total + i.line_total);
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
      credit: sum((s) => (s.payment_method === "credit" ? s.total : 0)), profit: r2(net - cost),
      avg: ok.length ? r2(net / ok.length) : 0, debtPaid: r2(debtPays.reduce((a, p) => a + p.amount, 0)),
      top: [...byProduct.values()].sort((a, b) => b.total - a.total).slice(0, 8), buckets,
      byStaff: Object.entries(ok.reduce<Record<string, number>>((m, s) => ({ ...m, [s.staff_name]: r2((m[s.staff_name] ?? 0) + s.total) }), {})).sort((a, b) => b[1] - a[1]),
    };
  }, [sales, debtPays, days, from]);

  const low = products.filter((p) => p.active && p.stock <= p.low_stock).sort((a, b) => a.stock - b.stock).slice(0, 8);
  const maxB = Math.max(1, ...r.buckets.map((b) => b.value));
  const maxTop = Math.max(1, ...r.top.map((t) => t.total));

  const printZ = async () => {
    if (!shop) return;
    const rep: DayReport = { from: toISODate(from), to: toISODate(addDays(to, -1)), staff: staff?.name ?? "", count: r.count, voided: r.voided, gross: r.gross, discount: r.discount,
      net: r.net, cash: r.cash, momo: r.momo, credit: r.credit, profit: r.profit, debtPaid: r.debtPaid, top: r.top };
    try { await printLines(buildDayReport(rep, shop), shop, { drawer: false }); } catch (e) { toast((e as Error).message, "error"); }
  };

  const pie = [{ k: "Cash", v: r.cash, c: "#14a394" }, { k: "MoMo", v: r.momo, c: "#f5b700" }, { k: "Credit", v: r.credit, c: "#ff6b4a" }];
  const pieTotal = Math.max(1, r.cash + r.momo + r.credit);
  let acc = 0;

  return (
    <div className="mx-auto max-w-7xl p-4 lg:p-8">
      <PageHeader title="Reports" subtitle={days === 1 ? fmtDate(from) : `${fmtDate(from)} – ${fmtDate(addDays(to, -1))}`}
        actions={<>
          <Segmented<Range> value={range} onChange={setRange} options={[{ value: "today", label: "Today" }, { value: "yesterday", label: "Yesterday" }, { value: "7d", label: "7 days" }, { value: "30d", label: "30 days" }]} />
          <Button variant="dark" onClick={printZ}><Printer className="size-4" /> Print end-of-day</Button>
        </>} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Net sales" value={cedi(r.net)} sub={`${r.count} receipts${r.voided ? ` · ${r.voided} voided` : ""}`} icon={<TrendingUp className="size-5" />} />
        <Stat label="Gross profit" value={cedi(r.profit)} sub={r.net ? `${((r.profit / r.net) * 100).toFixed(0)}% margin` : "—"} icon={<Coins className="size-5" />} tone="gold" />
        <Stat label="Cash in drawer" value={cedi(r.cash + r.debtPaid)} sub={`Incl. ${cedi(r.debtPaid)} debt payments`} icon={<Banknote className="size-5" />} tone="navy" />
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
          <h3 className="mb-4 flex items-center gap-2 font-bold"><ReceiptText className="size-4 text-sea-500" /> Top selling products</h3>
          {r.top.length === 0 ? <p className="text-sm text-navy-400">No sales in this period.</p> : (
            <ul className="space-y-3">
              {r.top.map((t, i) => (
                <li key={t.name}>
                  <div className="mb-1 flex justify-between text-sm"><span className="font-semibold"><span className="mr-2 text-navy-300">{i + 1}</span>{t.name}</span><span className="tabular"><span className="text-navy-400">{t.qty} sold · </span><b>{cedi(t.total)}</b></span></div>
                  <div className="h-2 rounded-full bg-navy-50"><div className="h-2 rounded-full bg-gradient-to-r from-sea-500 to-sea-300" style={{ width: `${(t.total / maxTop) * 100}%` }} /></div>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="card p-5">
          <h3 className="mb-4 font-bold">Restock soon</h3>
          {low.length === 0 ? <p className="text-sm text-navy-400">All products are well stocked. 👍</p> : (
            <ul className="divide-y divide-navy-50">
              {low.map((p) => (
                <li key={p.id} className="flex items-center justify-between py-2 text-sm">
                  <span className="font-medium">{p.name}</span>
                  <span className={p.stock <= 0 ? "chip bg-coral-50 text-coral-600" : "chip bg-gold-50 text-gold-600"}>{p.stock <= 0 ? "Out" : `${p.stock} left`}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
