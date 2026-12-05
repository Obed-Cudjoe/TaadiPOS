import { itemDisplay } from "../../lib/packs";
import { useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import clsx from "clsx";
import { Ban, CloudUpload, Printer, Receipt as ReceiptIcon, Search } from "lucide-react";
import { db, type Sale } from "../../db/db";
import { voidSale } from "../../db/actions";
import { useSession } from "../../lib/session";
import { allowed } from "../../lib/perms";
import { useApproval } from "../../components/OwnerApproval";
import { addDays, cedi, fmtDate, fmtTime, startOfDay, toISODate } from "../../lib/format";
import { printLines } from "../../hardware/printer";
import { buildSaleReceipt } from "../../hardware/receipt";
import { Badge, Button, Empty, Modal, PageHeader, Segmented, useToast } from "../../components/ui";

export default function Sales() {
  const [day, setDay] = useState(toISODate(new Date()));
  const [q, setQ] = useState("");
  const [method, setMethod] = useState<"all" | "cash" | "momo">("all");
  const [open, setOpen] = useState<Sale | null>(null);
  const [who, setWho] = useState("all");
  const staffList = useLiveQuery(() => db.staff.orderBy("name").toArray(), []) ?? [];
  const from = startOfDay(new Date(day + "T00:00:00")).toISOString();
  const to = addDays(new Date(day + "T00:00:00"), 1).toISOString();
  const sales = useLiveQuery(() => db.sales.where("created_at").between(from, to).reverse().toArray(), [from, to]) ?? [];

  const rows = sales.filter((s) => (who === "all" || s.staff_id === who) && (method === "all" || s.payment_method === method) && (!q || s.receipt_no.toLowerCase().includes(q.toLowerCase()) || (s.momo_ref ?? "").toLowerCase().includes(q.toLowerCase()) || s.items.some((i) => i.name.toLowerCase().includes(q.toLowerCase())) || (s.customer_name ?? "").toLowerCase().includes(q.toLowerCase())));
  const ok = sales.filter((s) => s.status === "completed" && (who === "all" || s.staff_id === who));
  const totals = useMemo(() => ({
    all: ok.reduce((a, s) => a + s.total, 0),
    cash: ok.filter((s) => s.payment_method === "cash").reduce((a, s) => a + s.total, 0),
    momo: ok.filter((s) => s.payment_method === "momo").reduce((a, s) => a + s.total, 0),
  }), [ok]);

  return (
    <div className="mx-auto max-w-6xl p-4 lg:p-8">
      <PageHeader title="Sales & audit" subtitle={`${fmtDate(day)} · ${ok.length} receipts · ${cedi(totals.all)}`}
        actions={<>
          <select className="input w-auto" value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="all">All staff</option>
            {staffList.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <input type="date" className="input w-auto" value={day} max={toISODate(new Date())} onChange={(e) => setDay(e.target.value)} />
        </>} />

      <div className="mb-5 grid grid-cols-3 gap-3">
        {([["all", "Total", "bg-navy-900 text-white"], ["cash", "Cash", "bg-white"], ["momo", "MoMo", "bg-white"]] as const).map(([k, label, cls]) => (
          <button key={k} onClick={() => setMethod(k)} className={clsx("rounded-2xl p-4 text-left shadow-[var(--shadow-soft)] ring-1 transition", cls, method === k ? "ring-2 ring-sea-400" : "ring-navy-100")}>
            <div className={clsx("text-xs font-bold uppercase tracking-wider", k === "all" ? "text-navy-300" : "text-navy-400")}>{label}</div>
            <div className="mt-1 font-display text-xl font-extrabold tabular">{cedi(totals[k])}</div>
          </button>
        ))}
      </div>

      <div className="card overflow-hidden">
        <div className="border-b border-navy-100 p-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-navy-300" />
            <input className="input pl-9" placeholder="Search receipt no., product or MoMo ID…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
        {rows.length === 0 ? <Empty icon={<ReceiptIcon className="size-7" />} title="No sales" text="Nothing sold for this day / filter yet." /> : (
          <ul className="divide-y divide-navy-50">
            {rows.map((s) => (
              <li key={s.id}>
                <button onClick={() => setOpen(s)} className="flex w-full items-center gap-4 px-4 py-3 text-left hover:bg-navy-50/50">
                  <span className={clsx("grid size-10 shrink-0 place-items-center rounded-xl text-xs font-bold", s.payment_method === "momo" ? "bg-gold-50 text-gold-600" : "bg-emerald-50 text-emerald-700")}>
                    {s.payment_method === "momo" ? "MOMO" : "CASH"}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-navy-800">{s.receipt_no}</span>
                      {s.status === "voided" && <Badge tone="coral">Voided</Badge>}
                      {!s.synced && <CloudUpload className="size-3.5 text-gold-500" />}
                    </div>
                    <div className="truncate text-xs text-navy-400">{fmtTime(s.created_at)} · {s.staff_name} · {s.items.map((i) => { const d = itemDisplay(i); return `${d.qty}${d.pack ? ` ${d.unit}` : ""}× ${d.name}`; }).join(", ")}{s.momo_ref ? ` · MoMo ID ${s.momo_ref}` : ""}</div>
                  </div>
                  <span className={clsx("font-display font-bold tabular", s.status === "voided" && "text-navy-300 line-through")}>{cedi(s.total)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <SaleModal sale={open} onClose={() => setOpen(null)} />
    </div>
  );
}

export function SaleModal({ sale, onClose }: { sale: Sale | null; onClose: () => void }) {
  const { shop, staff } = useSession();
  const toast = useToast();
  const [voiding, setVoiding] = useState(false);
  const [reason, setReason] = useState("");
  const { gate, approval } = useApproval();
  if (!sale) return null;
  const mayVoid = allowed(staff, "void");
  return (
    <Modal open onClose={() => { setVoiding(false); onClose(); }} title={`Receipt ${sale.receipt_no}`} subtitle={`${fmtDate(sale.created_at)} ${fmtTime(sale.created_at)} · Cashier ${sale.staff_name}`}
      footer={<>
        {!!staff && sale.status === "completed" && !voiding && <Button variant="ghost" className="mr-auto !text-coral-600" onClick={() => setVoiding(true)}><Ban className="size-4" /> Void sale{mayVoid ? "" : " (owner approves)"}</Button>}
        <Button variant="outline" onClick={() => shop && printLines(buildSaleReceipt(sale, shop, { reprint: true }), shop, { drawer: false }).catch((e) => toast(e.message, "error"))}><Printer className="size-4" /> Reprint</Button>
      </>}>
      {sale.status === "voided" && <p className="mb-4 rounded-xl bg-coral-50 p-3 text-sm text-coral-700"><b>Voided.</b> {sale.void_reason}</p>}
      <ul className="divide-y divide-navy-50">
        {sale.items.map((i, k) => (
          <li key={k} className="flex justify-between py-2 text-sm">
            {(() => { const d = itemDisplay(i); return <span><b>{d.qty}{d.pack ? ` ${d.unit}` : ""}×</b> {d.name}{d.pack && <span className="text-navy-400"> ({d.unit} of {d.size})</span>} <span className="text-navy-400">@ {cedi(d.each)}</span></span>; })()}
            <span className="font-semibold tabular">{cedi(i.line_total)}</span>
          </li>
        ))}
      </ul>
      <div className="mt-3 space-y-1 border-t border-navy-100 pt-3 text-sm">
        {sale.discount > 0 && <div className="flex justify-between text-navy-500"><span>Discount</span><span>-{cedi(sale.discount)}</span></div>}
        <div className="flex justify-between font-display text-lg font-extrabold"><span>Total</span><span className="tabular">{cedi(sale.total)}</span></div>
        <div className="flex justify-between text-navy-500"><span>Paid ({sale.payment_method})</span><span className="tabular">{cedi(sale.paid)}</span></div>
        {sale.change_given > 0 && <div className="flex justify-between text-navy-500"><span>Change</span><span className="tabular">{cedi(sale.change_given)}</span></div>}
        {sale.customer_name && <div className="flex justify-between text-navy-500"><span>Customer</span><span>{sale.customer_name}</span></div>}
        {sale.momo_ref && <div className="flex justify-between text-navy-500"><span>MoMo transaction ID</span><span className="font-mono font-semibold text-navy-800">{sale.momo_ref}</span></div>}
      </div>
      {voiding && (
        <div className="mt-5 rounded-2xl bg-coral-50 p-4">
          <p className="text-sm font-semibold text-coral-700">Void this sale? Items go back into stock.</p>
          <Segmented className="mt-3" value={reason} onChange={setReason} options={["Wrong item", "Customer returned", "Mistake"].map((r) => ({ value: r, label: r }))} />
          <div className="mt-3 flex gap-2">
            <Button variant="ghost" onClick={() => setVoiding(false)}>Cancel</Button>
            <Button variant="danger" disabled={!reason} onClick={async () => {
              if (!staff) return;
              const ok = await gate("void", `Cancel receipt ${sale.receipt_no} (${cedi(sale.total)}, sold by ${sale.staff_name}) · ${reason}`);
              if (!ok) return;
              await voidSale(sale, reason, { id: staff.id, name: staff.name }, ok.by);
              toast(ok.by ? `Sale voided · approved by ${ok.by}` : "Sale voided"); setVoiding(false); onClose();
            }}>Confirm void</Button>
          </div>
        </div>
      )}
      {approval}
    </Modal>
  );
}
