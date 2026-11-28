import { useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import clsx from "clsx";
import { db } from "../../db/db";
import { addDays, cedi, initials, r2, startOfDay } from "../../lib/format";
import { PageHeader, Segmented } from "../../components/ui";
import { StaffTab } from "../app/Settings";

/** Owner panel → Staff: who is selling well, who gives discounts / voids, and PIN management. */
export default function Staff() {
  const [range, setRange] = useState<"today" | "7d" | "30d">("7d");
  const from = useMemo(() => addDays(startOfDay(), range === "today" ? 0 : range === "7d" ? -6 : -29).toISOString(), [range]);
  const sales = useLiveQuery(() => db.sales.where("created_at").aboveOrEqual(from).toArray(), [from]) ?? [];
  const moves = useLiveQuery(() => db.stockMoves.where("created_at").aboveOrEqual(from).toArray(), [from]) ?? [];
  const staff = useLiveQuery(() => db.staff.orderBy("name").toArray(), []) ?? [];

  const rows = staff.map((st) => {
    const mine = sales.filter((s) => s.staff_id === st.id);
    const ok = mine.filter((s) => s.status === "completed");
    const total = r2(ok.reduce((a, s) => a + s.total, 0));
    return {
      st, count: ok.length, total, avg: ok.length ? r2(total / ok.length) : 0,
      discount: r2(ok.reduce((a, s) => a + s.discount, 0)), voids: mine.length - ok.length,
      credit: r2(ok.filter((s) => s.payment_method === "credit").reduce((a, s) => a + s.total, 0)),
      removed: moves.filter((m) => m.staff_name === st.name && m.reason === "adjust" && m.qty_change < 0).length,
    };
  }).sort((a, b) => b.total - a.total);
  const best = Math.max(1, ...rows.map((r) => r.total));

  return (
    <div className="mx-auto max-w-6xl p-4 lg:p-8">
      <PageHeader title="Staff" subtitle="Performance and anything that needs your attention."
        actions={<Segmented value={range} onChange={setRange} options={[{ value: "today", label: "Today" }, { value: "7d", label: "7 days" }, { value: "30d", label: "30 days" }]} />} />
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {rows.map((r, i) => (
          <div key={r.st.id} className={clsx("card p-5", !r.st.active && "opacity-60")}>
            <div className="flex items-center gap-3">
              <span className={clsx("grid size-11 place-items-center rounded-2xl text-sm font-extrabold", i === 0 && r.total > 0 ? "bg-gold-400 text-navy-950" : "bg-navy-900 text-white")}>{initials(r.st.name)}</span>
              <div className="flex-1"><div className="font-bold">{r.st.name} {i === 0 && r.total > 0 && <span className="text-xs text-gold-600">★ Top seller</span>}</div><div className="text-xs capitalize text-navy-400">{r.st.role}{!r.st.active && " · disabled"}</div></div>
              <div className="text-right"><div className="font-display text-lg font-extrabold tabular">{cedi(r.total)}</div><div className="text-xs text-navy-400">{r.count} receipts</div></div>
            </div>
            <div className="mt-3 h-2 rounded-full bg-navy-50"><div className="h-2 rounded-full bg-gradient-to-r from-sea-500 to-gold-400" style={{ width: `${(r.total / best) * 100}%` }} /></div>
            <dl className="mt-4 grid grid-cols-4 gap-2 text-center text-xs">
              <Cell k="Avg sale" v={cedi(r.avg)} />
              <Cell k="Discounts" v={r.discount ? cedi(r.discount) : "—"} warn={r.discount > 0} />
              <Cell k="Voids" v={r.voids ? String(r.voids) : "—"} bad={r.voids > 0} />
              <Cell k="Stock removed" v={r.removed ? String(r.removed) : "—"} bad={r.removed > 0} />
            </dl>
          </div>
        ))}
      </div>
      <div className="mt-6"><StaffTab /></div>
    </div>
  );
}
const Cell = ({ k, v, warn, bad }: { k: string; v: string; warn?: boolean; bad?: boolean }) => (
  <div className={clsx("rounded-xl p-2", bad ? "bg-coral-50 text-coral-700" : warn ? "bg-gold-50 text-gold-700" : "bg-navy-50/60")}>
    <dt className="text-[10px] font-semibold uppercase text-navy-400">{k}</dt><dd className="mt-0.5 font-bold tabular">{v}</dd>
  </div>
);
