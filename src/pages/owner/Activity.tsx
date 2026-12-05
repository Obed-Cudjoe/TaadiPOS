import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import clsx from "clsx";
import { Ban, Banknote, Eraser, Inbox, Lock, MonitorX, PackageMinus, PauseCircle, Percent, ShieldCheck, Tag, UserCog, X } from "lucide-react";
import { db, type AuditAction } from "../../db/db";
import { addDays, cedi, fmtDate, fmtTime, startOfDay, toISODate } from "../../lib/format";
import { Badge, Empty, PageHeader } from "../../components/ui";

const TYPES: { k: AuditAction | "all" | "approved"; label: string }[] = [
  { k: "all", label: "Everything" },
  { k: "void_sale", label: "Cancelled sales" },
  { k: "price_till", label: "Price cuts at till" },
  { k: "discount", label: "Discounts" },
  { k: "product_price", label: "Product price changes" },
  { k: "stock_down", label: "Stock lowered" },
  { k: "drawer_open", label: "Drawer opened" },
  { k: "cash_count", label: "Cash counts" },
  { k: "items_removed", label: "Items taken off a sale" },
  { k: "cart_cleared", label: "Sales cleared" },
  { k: "held_deleted", label: "Held sales deleted" },
  { k: "perms_change", label: "Staff permissions" },
  { k: "device_removed", label: "Devices removed" },
  { k: "approved", label: "Approved with PIN" },
];
const ICON: Record<AuditAction, React.ReactNode> = {
  void_sale: <Ban className="size-4" />, price_till: <Tag className="size-4" />, discount: <Percent className="size-4" />,
  product_price: <Tag className="size-4" />, stock_down: <PackageMinus className="size-4" />, drawer_open: <Inbox className="size-4" />,
  cash_count: <Banknote className="size-4" />, perms_change: <UserCog className="size-4" />,
  items_removed: <X className="size-4" />, cart_cleared: <Eraser className="size-4" />, held_deleted: <PauseCircle className="size-4" />,
  device_removed: <MonitorX className="size-4" />,
};

/** OWNER ONLY: the shop's tamper-proof activity log. */
export default function Activity() {
  const [sp, setSp] = useSearchParams();
  const day = sp.get("day") || toISODate(new Date());
  const type = sp.get("type") || "all";
  const set = (k: string, v: string) => { const n = new URLSearchParams(sp); n.set(k, v); setSp(n, { replace: true }); };
  const from = startOfDay(new Date(day + "T00:00:00"));
  const rows = useLiveQuery(() => db.audit.where("created_at").between(from.toISOString(), addDays(from, 1).toISOString()).reverse().sortBy("created_at"), [day]) ?? [];
  const waiting = useLiveQuery(() => db.outbox.where("type").equals("audit").count(), []) ?? 0;
  const shown = useMemo(() => rows.filter((r) => type === "all" || (type === "approved" ? !!r.approved_by : r.action === type)), [rows, type]);

  return (
    <div className="mx-auto max-w-5xl p-4 lg:p-8">
      <PageHeader title="Activity log" subtitle="Who cancelled, changed, discounted, lowered stock, opened the drawer or counted cash."
        actions={<input type="date" aria-label="Day" className="input w-auto" value={day} max={toISODate(new Date())} onChange={(e) => set("day", e.target.value || toISODate(new Date()))} />} />
      <div className="mb-4 flex gap-3 rounded-2xl bg-navy-950 p-4 text-sm text-navy-200">
        <Lock className="size-5 shrink-0 text-gold-300" />
        <p>This log is kept on the TaadiPOS server. Entries can only be <b className="text-white">added</b>: nobody, not even you, can edit or delete them. Only you (the owner) see this page.{waiting > 0 && <> <b className="text-gold-300">{waiting} entr{waiting === 1 ? "y is" : "ies are"} waiting for internet to upload.</b></>}</p>
      </div>
      <div className="mb-4 flex flex-wrap gap-1.5">
        {TYPES.map((t) => (
          <button key={t.k} onClick={() => set("type", t.k)} className={clsx("rounded-full px-3 py-1.5 text-xs font-semibold ring-1 transition", type === t.k ? "bg-navy-900 text-white ring-navy-900" : "bg-white text-navy-600 ring-navy-100 hover:bg-navy-50")}>{t.label}</button>
        ))}
      </div>
      <div className="card overflow-hidden">
        {shown.length === 0 ? <Empty icon={<ShieldCheck className="size-7" />} title="Nothing here" text={`No ${type === "all" ? "" : "matching "}activity on ${fmtDate(from)}.`} /> : (
          <ul className="divide-y divide-navy-50">
            {shown.map((r) => {
              const bad = r.action === "void_sale" || r.action === "price_till" || r.action === "stock_down" || (r.action === "cash_count" && Number(r.amount) < 0);
              return (
                <li key={r.id} className="flex gap-3 px-4 py-3">
                  <span className="w-12 shrink-0 pt-0.5 text-xs font-semibold text-navy-400 tabular">{fmtTime(r.created_at)}</span>
                  <span className={clsx("grid size-8 shrink-0 place-items-center rounded-lg", bad ? "bg-coral-50 text-coral-600" : "bg-navy-50 text-navy-600")}>{ICON[r.action] ?? <ShieldCheck className="size-4" />}</span>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-navy-800">{r.summary}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-navy-400">
                      <span className="font-semibold text-navy-600">{r.staff_name}</span>
                      {r.approved_by && <Badge tone="gold">Approved by {r.approved_by}</Badge>}
                      {r.device_id && <span>· till {r.device_id}</span>}
                    </div>
                  </div>
                  {r.amount != null && r.action !== "perms_change" && <span className={clsx("shrink-0 font-display text-sm font-bold tabular", bad ? "text-coral-600" : "text-navy-700")}>{cedi(Math.abs(Number(r.amount)))}</span>}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <p className="mt-3 text-center text-xs text-navy-400">The last 45 days are kept on this device. Older entries stay safe on the server.</p>
    </div>
  );
}
