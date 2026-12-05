import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import clsx from "clsx";
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Ban, Banknote, BookUser, CalendarClock, CalendarX2, ChevronRight, CloudUpload, Coins, Eraser, Inbox, MessageCircle, MonitorX, PackageMinus, PackageX, Percent, Printer, ShieldCheck, ShoppingCart, Tag, TrendingUp, Wallet } from "lucide-react";
import { expiryState, itemDisplay } from "../../lib/packs";
import { buildDaySummary, waLink } from "../../lib/summary";
import { db, type AuditEntry, type Sale } from "../../db/db";
import { allowed } from "../../lib/perms";
import { CashCountModal } from "../../components/CashCount";
import { useSession } from "../../lib/session";
import { addDays, cedi, fmtTime, initials, r2, startOfDay, toISODate } from "../../lib/format";
import { SaleModal } from "../app/Sales";

const sumTotal = (xs: Sale[]) => r2(xs.reduce((a, s) => a + s.total, 0));
const profitOf = (xs: Sale[]) => r2(xs.reduce((a, s) => a + s.total - s.items.reduce((b, i) => b + i.cost * i.qty, 0), 0));

export default function Dashboard() {
  const { staff, shop, rent } = useSession();
  const [open, setOpen] = useState<Sale | null>(null);
  const [counting, setCounting] = useState(false);
  const seeProfit = allowed(staff, "profit");
  const isOwner = staff?.role === "owner";
  const today = startOfDay();
  const weekStart = addDays(today, -6);

  const week = useLiveQuery(() => db.sales.where("created_at").aboveOrEqual(addDays(today, -7).toISOString()).toArray(), [today.getTime()]) ?? [];
  const moves = useLiveQuery(() => db.stockMoves.where("created_at").aboveOrEqual(today.toISOString()).toArray(), [today.getTime()]) ?? [];
  const products = useLiveQuery(() => db.products.toArray(), []) ?? [];
  const staffAll = useLiveQuery(() => db.staff.toArray(), []) ?? [];
  const pending = useLiveQuery(() => db.outbox.count(), []) ?? 0;
  const audit = useLiveQuery(() => db.audit.where("created_at").aboveOrEqual(today.toISOString()).toArray(), [today.getTime()]) ?? [];

  const d = useMemo(() => {
    const t0 = today.toISOString();
    const y0 = addDays(today, -1).toISOString();
    const todayAll = week.filter((s) => s.created_at >= t0);
    const todayOk = todayAll.filter((s) => s.status === "completed");
    // Compare with yesterday up to the same time of day (fair comparison mid-day)
    const nowY = new Date(Date.now() - 864e5).toISOString();
    const yestOk = week.filter((s) => s.status === "completed" && s.created_at >= y0 && s.created_at < t0 && s.created_at <= nowY);
    const sales = sumTotal(todayOk);
    const yest = sumTotal(yestOk);
    const cash = sumTotal(todayOk.filter((s) => s.payment_method === "cash"));
    const momo = sumTotal(todayOk.filter((s) => s.payment_method === "momo"));
    const days = Array.from({ length: 7 }, (_, i) => {
      const day = addDays(weekStart, i); const k = toISODate(day);
      return { k, label: day.toLocaleDateString("en-GB", { weekday: "short" }), v: sumTotal(week.filter((s) => s.status === "completed" && toISODate(new Date(s.created_at)) === k)) };
    });
    const byStaff = staffAll.map((st) => {
      const mine = todayAll.filter((s) => s.staff_id === st.id);
      const ok = mine.filter((s) => s.status === "completed");
      return { st, count: ok.length, total: sumTotal(ok), voids: mine.length - ok.length, discount: r2(ok.reduce((a, s) => a + s.discount, 0)), last: mine.at(-1)?.created_at };
    }).filter((x) => x.count || x.voids || x.st.active).sort((a, b) => b.total - a.total);
    return {
      todayAll, sales, yest, change: yest ? ((sales - yest) / yest) * 100 : null, profit: profitOf(todayOk), count: todayOk.length, cash, momo,
      days, byStaff, voided: todayAll.filter((s) => s.status === "voided"), discounts: todayOk.filter((s) => s.discount > 0),
      weekTotal: r2(days.reduce((a, x) => a + x.v, 0)),
    };
  }, [week, staffAll, today, weekStart]);

  const out = products.filter((p) => p.active && p.stock <= 0);
  const low = products.filter((p) => p.active && p.stock > 0 && p.stock <= p.low_stock);
  const expired = products.filter((p) => p.active && p.stock > 0 && expiryState(p) === "expired");
  const expSoon = products.filter((p) => p.active && p.stock > 0 && expiryState(p) === "soon");
  const shrink = moves.filter((m) => m.reason === "adjust" && m.qty_change < 0);
  const pname = new Map(products.map((p) => [p.id, p.name]));
  const maxDay = Math.max(1, ...d.days.map((x) => x.v));
  const feed = [...d.todayAll].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 8);
  const hour = new Date().getHours();
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const alerts = d.voided.length + shrink.length + d.discounts.length;
  const signs = useMemo(() => warningSigns(audit, new Set(staffAll.filter((x) => x.role === "owner").map((x) => x.id))), [audit, staffAll]);
  const counts = audit.filter((a) => a.action === "cash_count").sort((a, b) => b.created_at.localeCompare(a.created_at));
  const lastCount = counts[0];
  const sendSummary = () => {
    if (!shop) return;
    const text = buildDaySummary({ shop, sales: d.todayAll, audit, products, showProfit: seeProfit, ownerIds: new Set(staffAll.filter((x) => x.role === "owner").map((x) => x.id)) });
    window.open(waLink(shop.whatsapp, text), "_blank", "noopener");
  };

  return (
    <div className="mx-auto max-w-7xl p-4 lg:p-8">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-3xl bg-navy-950 p-6 text-white shadow-[var(--shadow-lift)] lg:p-8">
        <div className="pointer-events-none absolute -right-16 -top-24 size-72 rounded-full bg-gold-400/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/3 size-72 rounded-full bg-sea-500/20 blur-3xl" />
        <div className="relative flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="text-sm text-navy-300">{greet}, {staff?.name?.split(" ")[0]}</p>
            <h1 className="mt-1 text-sm font-semibold uppercase tracking-widest text-gold-300">Today's sales</h1>
            <div className="mt-1 whitespace-nowrap font-display text-4xl font-extrabold tabular sm:text-5xl lg:text-6xl">{cedi(d.sales)}</div>
            <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
              {d.change !== null && (
                <span className={clsx("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-bold", d.change >= 0 ? "bg-emerald-400/15 text-emerald-300" : "bg-coral-400/15 text-coral-300")}>
                  {d.change >= 0 ? <ArrowUpRight className="size-4" /> : <ArrowDownRight className="size-4" />}{Math.abs(d.change).toFixed(0)}% vs yesterday
                </span>
              )}
              <span className="text-navy-300">{d.count} customers served · this week {cedi(d.weekTotal)}</span>
            </div>
          </div>
          <div className="flex gap-2">
            <Link to="/app/sell" className="inline-flex h-11 items-center gap-2 rounded-xl bg-sea-500 px-4 text-sm font-bold hover:bg-sea-400"><ShoppingCart className="size-4" /> Open till</Link>
            <Link to="/app/owner/reports" className="inline-flex h-11 items-center gap-2 rounded-xl bg-white/10 px-4 text-sm font-bold ring-1 ring-white/15 hover:bg-white/15"><Printer className="size-4" /> End of day</Link>
            <button onClick={sendSummary} title={shop?.whatsapp ? `Send today's summary to ${shop.whatsapp}` : "Send today's summary on WhatsApp"}
              className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#25D366] px-4 text-sm font-bold hover:bg-[#1fb457]"><MessageCircle className="size-4" /> <span className="hidden sm:inline">WhatsApp</span></button>
          </div>
        </div>
        {/* 7-day mini chart */}
        <div className="relative mt-6 flex h-20 items-end gap-2">
          {d.days.map((x, i) => (
            <div key={x.k} className="group flex h-full flex-1 flex-col items-center justify-end gap-1">
              <div title={cedi(x.v)} className={clsx("w-full rounded-t-md transition", i === 6 ? "bg-gold-400" : "bg-white/15 group-hover:bg-white/30")} style={{ height: `${Math.max(4, (x.v / maxDay) * 100)}%` }} />
              <span className={clsx("text-[10px] font-semibold", i === 6 ? "text-gold-300" : "text-navy-400")}>{i === 6 ? "Today" : x.label}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Money cards */}
      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {seeProfit
          ? <Money label="Profit today" value={cedi(d.profit)} sub={d.sales ? `${((d.profit / d.sales) * 100).toFixed(0)}% margin` : "No sales yet"} icon={<Coins className="size-5" />} tone="gold" />
          : <Money label="Discounts today" value={cedi(d.discounts.reduce((a, s) => a + s.discount, 0))} sub={`${d.discounts.length} receipt(s) · profit: owner only`} icon={<Coins className="size-5" />} tone="gold" />}
        <Money label="Cash expected in drawer" value={cedi(d.cash)} icon={<Banknote className="size-5" />} tone="sea"
          sub={lastCount ? `Counted ${fmtTime(lastCount.created_at)} by ${lastCount.staff_name}: ${Number(lastCount.amount) === 0 ? "exact" : Number(lastCount.amount) < 0 ? `SHORT ${cedi(-Number(lastCount.amount))}` : `over ${cedi(Number(lastCount.amount))}`}` : "Count it at closing"}
          action={<button onClick={() => setCounting(true)} className="mt-2 inline-flex items-center gap-1 rounded-lg bg-sea-50 px-2.5 py-1 text-xs font-bold text-sea-700 hover:bg-sea-100"><Coins className="size-3.5" /> Count cash</button>} />
        <Money label="MoMo received" value={cedi(d.momo)} sub="Check your MoMo wallet" icon={<Wallet className="size-5" />} tone="navy" />
        <Money label="Average sale" value={cedi(d.count ? r2(d.sales / d.count) : 0)} sub={`${d.count} receipt${d.count === 1 ? "" : "s"} today`} icon={<ShoppingCart className="size-5" />} tone="coral" to="/app/owner/sales" />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        {/* Live sales */}
        <section className="card p-5 lg:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-bold"><span className="relative flex size-2.5"><span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" /><span className="relative inline-flex size-2.5 rounded-full bg-emerald-500" /></span> Live sales</h2>
            <Link to="/app/owner/sales" className="flex items-center text-sm font-semibold text-sea-600 hover:underline">All sales <ChevronRight className="size-4" /></Link>
          </div>
          {feed.length === 0 ? <p className="py-10 text-center text-sm text-navy-400">No sales yet today. They'll appear here the moment a cashier sells.</p> : (
            <ul className="divide-y divide-navy-50">
              {feed.map((s) => (
                <li key={s.id}>
                  <button onClick={() => setOpen(s)} className="flex w-full items-center gap-3 py-2.5 text-left hover:bg-navy-50/40">
                    <span className="w-12 shrink-0 text-xs font-semibold text-navy-400 tabular">{fmtTime(s.created_at)}</span>
                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-navy-100 text-[10px] font-bold text-navy-700">{initials(s.staff_name)}</span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{s.items.map((i) => { const x = itemDisplay(i); return `${x.qty}${x.pack ? ` ${x.unit}` : ""}× ${x.name}`; }).join(", ")}</div>
                      <div className="text-xs text-navy-400">{s.staff_name} · {s.payment_method.toUpperCase()}{s.customer_name ? ` · ${s.customer_name}` : ""}{s.discount > 0 ? ` · discount ${cedi(s.discount)}` : ""}</div>
                    </div>
                    {s.status === "voided" ? <span className="chip bg-coral-50 text-coral-600">Voided</span> : <span className="font-display font-bold tabular">{cedi(s.total)}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Watch list */}
        <section className="card p-5">
          <div className="mb-1 flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-bold"><AlertTriangle className="size-4 text-coral-500" /> {isOwner ? "Today's warning signs" : "Watch list"}</h2>
            {isOwner && <Link to="/app/owner/activity" className="flex items-center text-xs font-semibold text-sea-600 hover:underline">Activity log <ChevronRight className="size-3.5" /></Link>}
          </div>
          <p className="mb-3 text-xs text-navy-400">{isOwner ? "What staff did today that can hide theft. From the activity log nobody can delete." : "Things worth checking to stop losses."}</p>
          {isOwner && (
            <ul className="mb-2 space-y-2">
              {signs.map((x) => <Watch key={x.key} icon={x.icon} tone={x.tone} title={x.title} detail={x.detail} to={`/app/owner/activity?type=${x.key}`} />)}
              {signs.length === 0 && <li className="rounded-xl bg-emerald-50 p-3 text-xs font-semibold text-emerald-700">✓ No cancelled sales, items taken off, price cuts, discounts, stock removals or drawer openings by staff today.</li>}
            </ul>
          )}
          <ul className="space-y-2">
            {!isOwner && <>
            <Watch icon={<Ban className="size-4" />} tone={d.voided.length ? "coral" : "ok"} title={`${d.voided.length} voided sale(s)`} detail={d.voided.slice(0, 2).map((s) => `${s.staff_name}: ${cedi(s.total)} (${s.void_reason})`).join(" · ") || "None today"} to="/app/owner/sales" />
            <Watch icon={<Percent className="size-4" />} tone={d.discounts.length ? "gold" : "ok"} title={`${d.discounts.length} discount(s) given`} detail={d.discounts.length ? `Total ${cedi(d.discounts.reduce((a, s) => a + s.discount, 0))}` : "None today"} to="/app/owner/sales" />
            <Watch icon={<PackageMinus className="size-4" />} tone={shrink.length ? "coral" : "ok"} title={`${shrink.length} stock removal(s)`} detail={shrink.slice(0, 2).map((m) => `${m.staff_name}: ${m.qty_change} ${pname.get(m.product_id) ?? ""}${m.note ? ` (${m.note})` : ""}`).join(" · ") || "No manual stock removals"} to="/app/owner/products" />
            </>}
            <Watch icon={<PackageX className="size-4" />} tone={out.length ? "coral" : low.length ? "gold" : "ok"} title={`${out.length} out of stock · ${low.length} low`} detail={[...out, ...low].slice(0, 3).map((p) => p.name).join(", ") || "Stock looks good"} to="/app/owner/products" />
            {(expired.length > 0 || expSoon.length > 0) && <Watch icon={<CalendarX2 className="size-4" />} tone={expired.length ? "coral" : "gold"}
              title={[expired.length && `${expired.length} expired on the shelf`, expSoon.length && `${expSoon.length} expiring within 30 days`].filter(Boolean).join(" · ")}
              detail={[...expired, ...expSoon].slice(0, 3).map((p) => p.name).join(", ")} to="/app/owner/products?filter=expiry" />}
            {pending > 0 && <Watch icon={<CloudUpload className="size-4" />} tone="gold" title={`${pending} change(s) waiting to upload`} detail="Will upload when internet returns" to="/app/owner/settings" />}
            {rent && <Watch icon={<CalendarClock className="size-4" />} tone={rent.daysLeft < 0 ? "coral" : rent.daysLeft <= 5 ? "gold" : "ok"} title={rent.daysLeft >= 0 ? `TaadiPOS paid · ${rent.daysLeft} day(s) left` : `TaadiPOS rent overdue`} detail={`${cedi(shop?.monthly_fee ?? 0)}/month, cash`} to="/app/owner/settings" />}
          </ul>
          {!isOwner && alerts === 0 && <p className="mt-3 rounded-xl bg-emerald-50 p-3 text-xs font-semibold text-emerald-700">✓ Nothing suspicious today.</p>}
        </section>
      </div>

      {/* Staff today */}
      <section className="card mt-4 overflow-x-auto p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-bold">Staff today</h2>
          <Link to="/app/owner/staff" className="flex items-center text-sm font-semibold text-sea-600 hover:underline">Manage staff <ChevronRight className="size-4" /></Link>
        </div>
        <table className="w-full min-w-[560px] text-sm">
          <thead className="text-left text-xs font-bold uppercase tracking-wider text-navy-400">
            <tr><th className="pb-2">Staff</th><th className="pb-2 text-right">Receipts</th><th className="pb-2 text-right">Sales</th><th className="pb-2 text-right">Discounts</th><th className="pb-2 text-right">Voids</th><th className="pb-2 text-right">Last sale</th></tr>
          </thead>
          <tbody className="divide-y divide-navy-50">
            {d.byStaff.map(({ st, count, total, voids, discount, last }) => (
              <tr key={st.id}>
                <td className="py-2.5"><div className="flex items-center gap-2"><span className="grid size-8 place-items-center rounded-full bg-navy-900 text-[10px] font-bold text-white">{initials(st.name)}</span><span className="font-semibold">{st.name}</span><span className="text-xs capitalize text-navy-400">{st.role}</span></div></td>
                <td className="py-2.5 text-right tabular">{count}</td>
                <td className="py-2.5 text-right font-bold tabular">{cedi(total)}</td>
                <td className={clsx("py-2.5 text-right tabular", discount > 0 && "font-semibold text-gold-600")}>{discount ? cedi(discount) : "—"}</td>
                <td className={clsx("py-2.5 text-right tabular", voids > 0 && "font-semibold text-coral-600")}>{voids || "—"}</td>
                <td className="py-2.5 text-right text-navy-400">{last ? fmtTime(last) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <Quick to="/app/owner/products" icon={<TrendingUp className="size-5" />} title="Add or restock products" text="Prices, cost and stock" />
        <Quick to="/app/owner/reports" icon={<Printer className="size-5" />} title="Print end-of-day report" text="Cash-up for closing time" />
        <Quick to="/app/owner/staff" icon={<BookUser className="size-5" />} title="Add a cashier" text="Give them a 4-digit PIN" />
      </div>

      <SaleModal sale={open} onClose={() => setOpen(null)} />
      <CashCountModal open={counting} onClose={() => setCounting(false)} expected={d.cash} scope="Whole shop, today" />
    </div>
  );
}

function Money({ label, value, sub, icon, tone, to, action }: { label: string; value: string; sub: string; icon: React.ReactNode; tone: "gold" | "sea" | "navy" | "coral"; to?: string; action?: React.ReactNode }) {
  const ring = { gold: "bg-gold-50 text-gold-600", sea: "bg-sea-50 text-sea-600", navy: "bg-navy-50 text-navy-700", coral: "bg-coral-50 text-coral-600" }[tone];
  const body = (
    <div className="card h-full p-4 transition hover:shadow-[var(--shadow-lift)] lg:p-5">
      <div className="flex items-start justify-between gap-2"><span className="text-xs font-semibold text-navy-500 lg:text-sm">{label}</span><span className={clsx("grid size-9 shrink-0 place-items-center rounded-xl", ring)}>{icon}</span></div>
      <div className="mt-2 font-display text-xl font-extrabold tabular lg:text-2xl">{value}</div>
      <div className="mt-0.5 text-xs text-navy-400">{sub}</div>
      {action}
    </div>
  );
  return to ? <Link to={to}>{body}</Link> : body;
}

function Watch({ icon, tone, title, detail, to }: { icon: React.ReactNode; tone: "ok" | "gold" | "coral"; title: string; detail: string; to: string }) {
  return (
    <li>
      <Link to={to} className={clsx("flex gap-3 rounded-xl p-3 ring-1 transition hover:shadow-sm", tone === "coral" ? "bg-coral-50/60 ring-coral-100" : tone === "gold" ? "bg-gold-50/60 ring-gold-100" : "bg-navy-50/40 ring-navy-100")}>
        <span className={clsx("mt-0.5", tone === "coral" ? "text-coral-600" : tone === "gold" ? "text-gold-600" : "text-emerald-600")}>{icon}</span>
        <span className="min-w-0"><span className="block text-sm font-bold text-navy-800">{title}</span><span className="block truncate text-xs text-navy-500">{detail}</span></span>
      </Link>
    </li>
  );
}

function Quick({ to, icon, title, text }: { to: string; icon: React.ReactNode; title: string; text: string }) {
  return (
    <Link to={to} className="card flex items-center gap-3 p-4 transition hover:-translate-y-0.5 hover:shadow-[var(--shadow-lift)]">
      <span className="grid size-10 place-items-center rounded-xl bg-gold-50 text-gold-600">{icon}</span>
      <span className="min-w-0 flex-1"><span className="block font-bold">{title}</span><span className="block text-xs text-navy-400">{text}</span></span>
      <ChevronRight className="size-4 text-navy-300" />
    </Link>
  );
}

type Sign = { key: string; icon: React.ReactNode; tone: "ok" | "gold" | "coral"; title: string; detail: string };
const names = (xs: AuditEntry[]) => [...new Set(xs.map((x) => x.staff_name))].join(", ");
const sumAmt = (xs: AuditEntry[]) => r2(xs.reduce((a, x) => a + Number(x.amount ?? 0), 0));
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Turns today's activity log into short, plain warnings for the owner (the owner's own actions are left out). */
export function warningSigns(audit: AuditEntry[], ownerIds: Set<string>): Sign[] {
  const staffDid = audit.filter((a) => !(a.staff_id && ownerIds.has(a.staff_id)));
  const of = (k: string) => staffDid.filter((a) => a.action === k);
  const out: Sign[] = [];
  const voids = of("void_sale");
  if (voids.length) out.push({ key: "void_sale", icon: <Ban className="size-4" />, tone: "coral", title: `${plural(voids.length, "sale", "sales")} cancelled (${cedi(sumAmt(voids))}) by ${names(voids)}`, detail: voids.slice(0, 2).map((v) => `${String(v.details.receipt_no ?? "")} ${v.approved_by ? `· OK by ${v.approved_by}` : "· no approval needed"}`).join(" · ") });
  const cuts = of("price_till");
  if (cuts.length) out.push({ key: "price_till", icon: <Tag className="size-4" />, tone: "coral", title: `${plural(cuts.length, "price cut", "price cuts")} at the till (${cedi(sumAmt(cuts))} less)`, detail: `By ${names(cuts)}` });
  const disc = of("discount");
  if (disc.length) out.push({ key: "discount", icon: <Percent className="size-4" />, tone: "gold", title: `${plural(disc.length, "discount", "discounts")} (${cedi(sumAmt(disc))})`, detail: `By ${names(disc)}` });
  const prod = of("product_price");
  if (prod.length) out.push({ key: "product_price", icon: <Tag className="size-4" />, tone: "gold", title: `${plural(prod.length, "product price change", "product price changes")}`, detail: prod.slice(0, 2).map((x) => x.summary).join(" · ") });
  const down = of("stock_down");
  if (down.length) out.push({ key: "stock_down", icon: <PackageMinus className="size-4" />, tone: "coral", title: `Stock lowered on ${down.slice(0, 2).map((x) => `${String(x.details.name ?? "?")} ×${String(x.details.qty ?? "")}`).join(", ")}${down.length > 2 ? ` +${down.length - 2} more` : ""}`, detail: `${cedi(sumAmt(down))} at cost · by ${names(down)}` });
  const taken = staffDid.filter((a) => a.action === "items_removed" || a.action === "cart_cleared" || a.action === "held_deleted");
  if (taken.length) {
    const paid = taken.filter((a) => a.action === "items_removed");
    out.push({ key: "items_removed", icon: <Eraser className="size-4" />, tone: paid.length ? "coral" : "gold",
      title: `Items taken off ${plural(taken.length, "sale", "sales")} before payment (${cedi(sumAmt(taken))})`,
      detail: `${paid.length ? `${paid.length} then paid for the rest · ` : ""}by ${names(taken)}` });
  }
  const devOut = of("device_removed");
  if (devOut.length) out.push({ key: "device_removed", icon: <MonitorX className="size-4" />, tone: "gold", title: `${plural(devOut.length, "device", "devices")} signed out of the shop`, detail: devOut.slice(0, 2).map((x) => x.summary).join(" · ") });
  const drawer = of("drawer_open");
  if (drawer.length) out.push({ key: "drawer_open", icon: <Inbox className="size-4" />, tone: "gold", title: `Cash drawer opened ${plural(drawer.length, "time", "times")} without a sale`, detail: `By ${names(drawer)}` });
  const counts = audit.filter((a) => a.action === "cash_count");
  const short = counts.filter((c) => Number(c.amount) < 0);
  if (short.length) out.push({ key: "cash_count", icon: <Banknote className="size-4" />, tone: "coral", title: `Cash SHORT ${cedi(-sumAmt(short))}`, detail: short.map((c) => `${c.staff_name}: short ${cedi(-Number(c.amount))}`).join(" · ") });
  else if (counts.length) out.push({ key: "cash_count", icon: <Banknote className="size-4" />, tone: "ok", title: `Cash counted ${plural(counts.length, "time", "times")} · no shortage`, detail: counts.map((c) => c.staff_name).join(", ") });
  const approved = staffDid.filter((a) => a.approved_by);
  if (approved.length) out.push({ key: "approved", icon: <ShieldCheck className="size-4" />, tone: "ok", title: `${plural(approved.length, "action", "actions")} approved with a PIN`, detail: [...new Set(approved.map((a) => a.approved_by))].map((n) => `by ${n}`).join(", ") });
  return out;
}
