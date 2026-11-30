import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { AlertTriangle, Banknote, ChevronRight, Clock3, Lock, Smartphone, TrendingUp, Trophy, Undo2, Users } from "lucide-react";
import type { AdminShop } from "../../db/db";
import { addDays, cedi, fmtDate, fmtTime, startOfDay } from "../../lib/format";
import { Badge, Empty, Modal, Segmented, Stat } from "../../components/ui";

/**
 * ADMIN · SALES — how much every rented shop is selling.
 * Numbers come from the sales each till uploads (the database works them out in
 * admin_sales_overview / admin_shop_sales, which only you can call).
 */
export interface ShopSalesRow {
  shop_id: string; sales_count: number; revenue: number; cash: number; momo: number;
  voided_count: number; voided_total: number; profit: number; items_sold: number;
  last_sale_at: string | null; last_sync_at: string | null;
}
export interface ShopSalesDetail {
  /** The owner chose "totals only" in Settings → Privacy & security. */
  details_hidden?: boolean;
  daily: { day: string; count: number; revenue: number }[];
  hours: { hour: number; count: number; revenue: number }[];
  top_products: { name: string; qty: number; revenue: number }[];
  staff: { staff_name: string; count: number; revenue: number }[];
  voids: { receipt_no: string; total: number; void_reason: string | null; staff_name: string | null; created_at: string }[];
}
export interface SalesApi {
  salesOverview(from: string, to: string): Promise<ShopSalesRow[]>;
  shopSales(shopId: string, from: string, to: string): Promise<ShopSalesDetail>;
}

type Period = "today" | "yesterday" | "7d" | "month" | "30d";
const PERIODS: { value: Period; label: string }[] = [
  { value: "today", label: "Today" }, { value: "yesterday", label: "Yesterday" }, { value: "7d", label: "7 days" },
  { value: "month", label: "This month" }, { value: "30d", label: "30 days" },
];
export function periodRange(p: Period): { from: Date; to: Date; days: number } {
  const today = startOfDay();
  const tomorrow = addDays(today, 1);
  switch (p) {
    case "today": return { from: today, to: tomorrow, days: 1 };
    case "yesterday": return { from: addDays(today, -1), to: today, days: 1 };
    case "7d": return { from: addDays(today, -6), to: tomorrow, days: 7 };
    case "month": { const f = new Date(today.getFullYear(), today.getMonth(), 1); return { from: f, to: tomorrow, days: today.getDate() }; }
    case "30d": return { from: addDays(today, -29), to: tomorrow, days: 30 };
  }
}

export function ago(iso: string | null): { text: string; days: number } {
  if (!iso) return { text: "No sales yet", days: Infinity };
  const ms = Date.now() - new Date(iso).getTime();
  const m = Math.max(0, Math.round(ms / 60000));
  const days = ms / 86400000;
  if (m < 2) return { text: "just now", days };
  if (m < 60) return { text: `${m} min ago`, days };
  if (m < 60 * 24) return { text: `${Math.round(m / 60)} h ago`, days };
  return { text: `${Math.floor(days)} day${Math.floor(days) === 1 ? "" : "s"} ago`, days };
}

export function SalesTab({ api, shops }: { api: SalesApi; shops: AdminShop[] }) {
  const [period, setPeriod] = useState<Period>("today");
  const [rows, setRows] = useState<ShopSalesRow[] | null>(null);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<AdminShop | null>(null);
  const range = useMemo(() => periodRange(period), [period]);

  useEffect(() => {
    let cancel = false;
    setRows(null); setErr("");
    api.salesOverview(range.from.toISOString(), range.to.toISOString())
      .then((r) => { if (!cancel) setRows(r); })
      .catch((e) => { if (!cancel) setErr((e as Error).message); });
    return () => { cancel = true; };
  }, [api, range]);

  const byId = new Map(shops.map((s) => [s.id, s]));
  const list = (rows ?? []).filter((r) => byId.has(r.shop_id)).sort((a, b) => b.revenue - a.revenue);
  const t = list.reduce((a, r) => ({ rev: a.rev + r.revenue, n: a.n + r.sales_count, profit: a.profit + r.profit, cash: a.cash + r.cash, momo: a.momo + r.momo, voids: a.voids + r.voided_count }),
    { rev: 0, n: 0, profit: 0, cash: 0, momo: 0, voids: 0 });
  const quiet = list.filter((r) => ago(r.last_sale_at).days >= 3 && byId.get(r.shop_id)?.status === "active");
  const top = list[0]?.revenue || 1;

  return (
    <div className="mt-4 space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented value={period} onChange={setPeriod} options={PERIODS} />
        <span className="text-xs text-navy-400">{range.days === 1 ? fmtDate(range.from) : `${fmtDate(range.from)} – ${fmtDate(addDays(range.to, -1))}`}</span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Sales, all shops" value={rows ? cedi(t.rev) : "…"} sub={rows ? `${t.n} receipts` : ""} icon={<TrendingUp className="size-5" />} tone="navy" />
        <Stat label="Estimated profit" value={rows ? cedi(t.profit) : "…"} sub="Selling price − cost price" icon={<Banknote className="size-5" />} tone="gold" />
        <Stat label="Cash / MoMo" value={rows ? `${t.rev ? Math.round((t.cash / t.rev) * 100) : 0}% / ${t.rev ? Math.round((t.momo / t.rev) * 100) : 0}%` : "…"} sub={rows ? `${cedi(t.cash)} · ${cedi(t.momo)}` : ""} icon={<Smartphone className="size-5" />} />
        <Stat label="Voided sales" value={rows ? t.voids : "…"} sub="Cancelled after printing" icon={<Undo2 className="size-5" />} tone={t.voids ? "coral" : undefined} />
      </div>

      {quiet.length > 0 && (
        <div className="flex items-start gap-2 rounded-2xl bg-gold-50 px-4 py-3 text-sm text-gold-700 ring-1 ring-gold-200">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span><b>{quiet.map((r) => byId.get(r.shop_id)?.name).join(", ")}</b> {quiet.length === 1 ? "hasn't" : "haven't"} recorded a sale for 3+ days. Call them: they may need help, or their internet is off (sales upload when it's back).</span>
        </div>
      )}

      {err && <div className="rounded-2xl bg-coral-50 px-4 py-3 text-sm text-coral-700">{err}</div>}

      <div className="card overflow-hidden">
        {!rows && !err && <div className="p-10 text-center text-sm text-navy-400">Loading sales…</div>}
        {rows && list.length === 0 && <Empty icon={<TrendingUp className="size-7" />} title="No shops yet" text="Sales appear here as soon as your shops start selling." />}
        {list.length > 0 && (
          <div className="divide-y divide-navy-50">
            {list.map((r, i) => {
              const s = byId.get(r.shop_id)!;
              const last = ago(r.last_sale_at);
              return (
                <button key={r.shop_id} onClick={() => setOpen(s)} className="grid w-full grid-cols-[auto_1fr_auto] items-center gap-3 px-4 py-3.5 text-left hover:bg-navy-50/50 sm:grid-cols-[auto_1.4fr_1fr_1fr_auto]">
                  <span className={clsx("grid size-8 place-items-center rounded-full text-xs font-extrabold", i === 0 && r.revenue > 0 ? "bg-gold-400 text-navy-950" : "bg-navy-50 text-navy-500")}>
                    {i === 0 && r.revenue > 0 ? <Trophy className="size-4" /> : i + 1}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-navy-900">{s.name}</div>
                    <div className={clsx("flex items-center gap-1 text-xs", last.days >= 3 ? "font-semibold text-coral-600" : "text-navy-400")}>
                      <Clock3 className="size-3" /> Last sale {last.text}{s.status === "suspended" && " · locked"}
                    </div>
                  </div>
                  <div className="hidden sm:block">
                    <div className="h-2 overflow-hidden rounded-full bg-navy-50">
                      <div className="flex h-full" style={{ width: `${Math.max(2, (r.revenue / top) * 100)}%` }}>
                        <div className="h-full bg-sea-500" style={{ width: `${r.revenue ? (r.cash / r.revenue) * 100 : 0}%` }} />
                        <div className="h-full bg-gold-400" style={{ width: `${r.revenue ? (r.momo / r.revenue) * 100 : 0}%` }} />
                      </div>
                    </div>
                    <div className="mt-1 text-[11px] text-navy-400">Cash {cedi(r.cash)} · MoMo {cedi(r.momo)}</div>
                  </div>
                  <div className="hidden text-sm sm:block">
                    <div className="text-navy-500">{r.sales_count} sales · {Math.round(r.items_sold)} items</div>
                    <div className="text-xs text-navy-400">Profit ~{cedi(r.profit)}{r.voided_count > 0 && <span className="ml-1 font-semibold text-coral-600">· {r.voided_count} voided</span>}</div>
                  </div>
                  <div className="flex items-center gap-1 text-right">
                    <div>
                      <div className="font-display text-lg font-extrabold tabular text-navy-900">{cedi(r.revenue)}</div>
                      <div className="text-[11px] text-navy-400 sm:hidden">{r.sales_count} sales</div>
                    </div>
                    <ChevronRight className="size-4 text-navy-300" />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
      <p className="text-xs text-navy-400">Sales count when a till uploads them. A till that's offline uploads its sales when the internet comes back, so today's numbers can rise later.</p>

      {open && <ShopSalesModal api={api} shop={open} period={period} onClose={() => setOpen(null)} />}
    </div>
  );
}

function ShopSalesModal({ api, shop, period, onClose }: { api: SalesApi; shop: AdminShop; period: Period; onClose: () => void }) {
  // Day-by-day needs a few days: "today"/"yesterday" open on the last 7 days
  const [p, setP] = useState<Period>(period === "today" || period === "yesterday" ? "7d" : period);
  const range = useMemo(() => periodRange(p), [p]);
  const [d, setD] = useState<ShopSalesDetail | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let cancel = false; setD(null); setErr("");
    api.shopSales(shop.id, range.from.toISOString(), range.to.toISOString()).then((x) => !cancel && setD(x)).catch((e) => !cancel && setErr((e as Error).message));
    return () => { cancel = true; };
  }, [api, shop.id, range]);

  const days = useMemo(() => {
    const map = new Map((d?.daily ?? []).map((x) => [x.day, x]));
    return Array.from({ length: range.days }, (_, i) => {
      const day = addDays(range.from, i);
      const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
      return { day, revenue: Number(map.get(key)?.revenue ?? 0), count: Number(map.get(key)?.count ?? 0) };
    });
  }, [d, range]);
  const total = days.reduce((a, x) => a + x.revenue, 0);
  const maxDay = Math.max(1, ...days.map((x) => x.revenue));
  const hours = Array.from({ length: 15 }, (_, i) => i + 6).map((h) => ({ h, rev: Number(d?.hours.find((x) => x.hour === h)?.revenue ?? 0) }));
  const maxHour = Math.max(1, ...hours.map((x) => x.rev));
  const busiest = hours.reduce((a, x) => (x.rev > a.rev ? x : a), { h: -1, rev: 0 });

  return (
    <Modal open onClose={onClose} size="xl" title={shop.name} subtitle={`${shop.code} · ${shop.area ?? ""} · ${shop.owner_name ?? ""}`}>
      <Segmented value={p} onChange={setP} options={PERIODS.filter((x) => x.value !== "today" && x.value !== "yesterday")} />
      {err && <p className="mt-3 rounded-xl bg-coral-50 px-3 py-2 text-sm text-coral-700">{err}</p>}
      {!d && !err && <div className="py-12 text-center text-sm text-navy-400">Loading…</div>}
      {d && (
        <div className="mt-4 space-y-5">
          <section>
            <div className="flex items-baseline justify-between">
              <h3 className="font-bold text-navy-900">Sales per day</h3>
              <span className="text-sm text-navy-500">Total <b className="text-navy-900">{cedi(total)}</b> · average {cedi(total / Math.max(1, range.days))}/day</span>
            </div>
            <div className="mt-3 flex h-36 items-end gap-1">
              {days.map((x) => (
                <div key={x.day.toISOString()} className="group relative flex h-full flex-1 flex-col justify-end" title={`${fmtDate(x.day)}: ${cedi(x.revenue)} (${x.count} sales)`}>
                  <div className={clsx("w-full rounded-t-md transition-colors", x.revenue ? "bg-sea-500 group-hover:bg-sea-600" : "bg-navy-100")} style={{ height: `${Math.max(3, (x.revenue / maxDay) * 100)}%` }} />
                </div>
              ))}
            </div>
            <div className="mt-1 flex justify-between text-[10px] text-navy-400"><span>{fmtDate(days[0]!.day)}</span><span>{fmtDate(days[days.length - 1]!.day)}</span></div>
          </section>

          {d.details_hidden && (
            <p className="flex items-center gap-2 rounded-xl bg-navy-50 p-3 text-sm text-navy-600"><Lock className="size-4 shrink-0" /> This owner shares <b>totals only</b>. Products, staff and cancelled sales are private (their choice in Settings).</p>
          )}
          <div className="grid gap-5 lg:grid-cols-2">
            <section>
              <h3 className="font-bold text-navy-900">Busiest hours {busiest.h >= 0 && <span className="text-sm font-normal text-navy-500">· peak {busiest.h}:00–{busiest.h + 1}:00</span>}</h3>
              <div className="mt-3 flex h-24 items-end gap-0.5">
                {hours.map((x) => (
                  <div key={x.h} className="flex h-full flex-1 flex-col justify-end" title={`${x.h}:00 · ${cedi(x.rev)}`}>
                    <div className={clsx("w-full rounded-t", x.h === busiest.h ? "bg-gold-400" : "bg-navy-200")} style={{ height: `${Math.max(3, (x.rev / maxHour) * 100)}%` }} />
                  </div>
                ))}
              </div>
              <div className="mt-1 flex justify-between text-[10px] text-navy-400"><span>6 am</span><span>12 pm</span><span>8 pm</span></div>
            </section>
            <section>
              <h3 className="flex items-center gap-1.5 font-bold text-navy-900"><Users className="size-4" /> Sales by staff</h3>
              <ul className="mt-2 space-y-1.5 text-sm">
                {d.staff.map((s) => (
                  <li key={s.staff_name} className="flex justify-between rounded-lg bg-navy-50/60 px-3 py-1.5"><span className="font-semibold">{s.staff_name}</span><span className="text-navy-500">{s.count} sales · <b className="text-navy-800">{cedi(Number(s.revenue))}</b></span></li>
                ))}
                {d.staff.length === 0 && <li className="text-navy-400">{d.details_hidden ? "Private (owner's choice)." : "No sales in this period."}</li>}
              </ul>
            </section>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <section>
              <h3 className="flex items-center gap-1.5 font-bold text-navy-900"><Trophy className="size-4 text-gold-500" /> Top products</h3>
              <ol className="mt-2 space-y-1 text-sm">
                {d.top_products.map((t, i) => (
                  <li key={t.name} className="flex items-center gap-2"><span className="w-5 text-right text-xs text-navy-400">{i + 1}.</span><span className="min-w-0 flex-1 truncate">{t.name}</span><span className="text-xs text-navy-400">{Number(t.qty)} sold</span><b className="whitespace-nowrap text-right tabular">{cedi(Number(t.revenue))}</b></li>
                ))}
                {d.top_products.length === 0 && <li className="text-navy-400">{d.details_hidden ? "Private (owner's choice)." : "No sales in this period."}</li>}
              </ol>
            </section>
            <section>
              <h3 className="flex items-center gap-1.5 font-bold text-navy-900"><Undo2 className="size-4 text-coral-500" /> Voided sales <Badge tone={d.voids.length ? "coral" : "green"}>{d.voids.length}</Badge></h3>
              <ul className="mt-2 space-y-1 text-sm">
                {d.voids.map((v) => (
                  <li key={v.receipt_no + v.created_at} className="rounded-lg px-3 py-1.5 ring-1 ring-navy-100">
                    <div className="flex justify-between"><span className="font-semibold">#{v.receipt_no} · {v.staff_name ?? "—"}</span><b className="text-coral-600">{cedi(Number(v.total))}</b></div>
                    <div className="text-xs text-navy-400">{fmtDate(v.created_at)} {fmtTime(v.created_at)}{v.void_reason ? ` · "${v.void_reason}"` : ""}</div>
                  </li>
                ))}
                {d.voids.length === 0 && <li className="text-navy-400">{d.details_hidden ? "Private (owner's choice)." : "None. Good sign."}</li>}
              </ul>
              {d.voids.length >= 3 && <p className="mt-2 text-xs text-coral-600">Many voids can mean a cashier is cancelling sales after taking the money. Mention it to the owner.</p>}
            </section>
          </div>
        </div>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------- demo data (admin preview)
function rng(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 100000) / 100000; };
}
const PRODUCTS: Record<string, string[]> = {
  pharmacy: ["Paracetamol 500mg", "Vitamin C 1000mg", "ORS sachet", "Gebedol", "Hand sanitiser 250ml", "Plaster strips", "Cough syrup 100ml", "Malaria test kit"],
  building: ["Cement 50kg", "Roofing nails 1kg", "PVC pipe 1in", "Paint 4L white", "Iron rod 12mm", "Padlock"],
  fashion: ["Ankara 6 yards", "Ladies slippers", "Men's shirt", "Handbag", "Kids dress"],
  provisions: ["Milo 400g", "Ideal Milk 160g", "Indomie Chicken 70g", "Frytol Oil 1L", "Sugar 1kg", "Peak Milk 400g", "Coca-Cola 500ml", "Voltic 1.5L", "Key Soap", "Omo 500g"],
};
const kind = (s: AdminShop) => /pharm/i.test(s.name) ? "pharmacy" : /build/i.test(s.name) ? "building" : /fashion/i.test(s.name) ? "fashion" : "provisions";
function demoDays(s: AdminShop, from: Date, to: Date) {
  const base = s.plan === "supermarket" ? 3800 : s.plan === "standard" ? 1300 : 450;
  const ticket = s.plan === "supermarket" ? 62 : s.plan === "standard" ? 38 : 24;
  const lockDay = s.status === "suspended" ? addDays(new Date(s.paid_until), s.grace_days + 1) : null;
  const out: { day: Date; revenue: number; count: number }[] = [];
  for (let d = startOfDay(from); d < to && d <= new Date(); d = addDays(d, 1)) {
    if (lockDay && d >= lockDay) { out.push({ day: d, revenue: 0, count: 0 }); continue; }
    const r = rng(s.code + d.toDateString());
    const dow = d.getDay();
    let rev = base * (0.65 + r() * 0.7) * (dow === 6 ? 1.3 : dow === 0 ? 0.55 : 1);
    if (d.toDateString() === new Date().toDateString()) rev *= Math.min(1, Math.max(0, (new Date().getHours() - 7) / 13));
    rev = Math.round(rev);
    out.push({ day: d, revenue: rev, count: Math.max(rev ? 1 : 0, Math.round(rev / ticket)) });
  }
  return out;
}
const demoVoids = (s: AdminShop, from: string, nDays: number) => Math.round(nDays * rng(s.code + "voids" + from)() * 0.4);
export const demoSalesApi: (shops: () => Promise<AdminShop[]>) => SalesApi = (shops) => ({
  async salesOverview(from, to) {
    return (await shops()).map((s) => {
      const days = demoDays(s, new Date(from), new Date(to));
      const revenue = days.reduce((a, x) => a + x.revenue, 0);
      const r = rng(s.code + from);
      const momoShare = 0.25 + r() * 0.3;
      const lastDay = demoDays(s, addDays(new Date(), -20), addDays(new Date(), 1)).filter((x) => x.revenue > 0).pop();
      const last = lastDay ? (lastDay.day.toDateString() === new Date().toDateString() ? new Date(Date.now() - (5 + r() * 50) * 60000) : new Date(lastDay.day.getTime() + 18 * 3600000)) : null;
      const voids = demoVoids(s, from, days.length);
      return {
        shop_id: s.id, sales_count: days.reduce((a, x) => a + x.count, 0), revenue,
        cash: Math.round(revenue * (1 - momoShare)), momo: Math.round(revenue * momoShare),
        voided_count: voids, voided_total: voids * 30, profit: Math.round(revenue * (0.14 + r() * 0.08)),
        items_sold: Math.round(revenue / 9), last_sale_at: last?.toISOString() ?? null, last_sync_at: last?.toISOString() ?? null,
      };
    });
  },
  async shopSales(shopId, from, to) {
    const s = (await shops()).find((x) => x.id === shopId)!;
    const days = demoDays(s, new Date(from), new Date(to));
    const total = days.reduce((a, x) => a + x.revenue, 0);
    const r = rng(s.code + "detail" + from);
    const curve = [0.2, 0.5, 0.8, 0.9, 0.7, 0.6, 0.8, 1, 0.9, 0.7, 0.9, 1, 0.8, 0.5, 0.2];
    const cs = curve.reduce((a, b) => a + b, 0);
    const names = PRODUCTS[kind(s)]!;
    const weights = names.map(() => 0.3 + r());
    const ws = weights.reduce((a, b) => a + b, 0) * 1.6;
    const staff = [s.owner_name?.split(" ")[0] || "Owner", "Kojo", "Abena"];
    const shares = [0.45, 0.35, 0.2];
    const nVoids = Math.min(20, demoVoids(s, from, days.length));
    return {
      daily: days.filter((x) => x.revenue).map((x) => ({ day: `${x.day.getFullYear()}-${String(x.day.getMonth() + 1).padStart(2, "0")}-${String(x.day.getDate()).padStart(2, "0")}`, count: x.count, revenue: x.revenue })),
      hours: curve.map((c, i) => ({ hour: i + 6, count: 0, revenue: Math.round((total * c) / cs) })),
      top_products: names.map((n, i) => ({ name: n, revenue: Math.round((total * weights[i]!) / ws), qty: Math.round((total * weights[i]!) / ws / (6 + r() * 30)) })).sort((a, b) => b.revenue - a.revenue),
      staff: staff.map((n, i) => ({ staff_name: n, count: Math.round((days.reduce((a, x) => a + x.count, 0) * shares[i]!)), revenue: Math.round(total * shares[i]!) })),
      voids: Array.from({ length: nVoids }, (_, i) => ({ receipt_no: `${s.code}-${1040 + i * 7}`, total: Math.round(10 + r() * 80), void_reason: ["Wrong item scanned", "Customer changed mind", "Price mistake"][i % 3]!, staff_name: staff[1 + (i % 2)]!, created_at: new Date(Math.max(new Date(from).getTime(), Date.now() - (i + 1) * 0.7 * 86400000)).toISOString() })),
    };
  },
});
