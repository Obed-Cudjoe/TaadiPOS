import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import clsx from "clsx";
import { Banknote, Clock3, Coins, MessageCircle, Receipt as ReceiptIcon, Smartphone } from "lucide-react";
import { itemDisplay } from "../../lib/packs";
import { buildDaySummary, waLink } from "../../lib/summary";
import { db, type Sale } from "../../db/db";
import { useSession } from "../../lib/session";
import { cedi, fmtTime, r2, startOfDay } from "../../lib/format";
import { Button, Empty, PageHeader } from "../../components/ui";
import { CashCountModal } from "../../components/CashCount";
import { SaleModal } from "./Sales";

/** Seller view: ONLY this cashier's sales for today. No profit, no other staff. */
export default function MyShift() {
  const { staff, shop } = useSession();
  const [open, setOpen] = useState<Sale | null>(null);
  const [counting, setCounting] = useState(false);
  const from = startOfDay().toISOString();
  const mine = useLiveQuery(() => (staff ? db.sales.where("created_at").aboveOrEqual(from).filter((s) => s.staff_id === staff.id).reverse().toArray() : []), [staff?.id, from]) ?? [];
  const ok = mine.filter((s) => s.status === "completed");
  const by = (m: string) => r2(ok.filter((s) => s.payment_method === m).reduce((a, s) => a + s.total, 0));
  const total = r2(ok.reduce((a, s) => a + s.total, 0));
  const counts = useLiveQuery(() => (staff ? db.audit.where("created_at").aboveOrEqual(from).filter((a) => a.action === "cash_count" && a.staff_id === staff.id).toArray() : []), [staff?.id, from]) ?? [];
  return (
    <div className="mx-auto max-w-4xl p-4 lg:p-8">
      <PageHeader title="My shift" subtitle={`${staff?.name} · today`} />
      <div className="rounded-3xl p-6 text-white shadow-[var(--shadow-lift)]" style={{ background: "linear-gradient(135deg,#0d8379,#14a394)" }}>
        <div className="flex items-center gap-2 text-sm font-semibold text-sea-100"><Clock3 className="size-4" /> My sales today</div>
        <div className="mt-1 font-display text-5xl font-extrabold tabular">{cedi(total)}</div>
        <div className="mt-1 text-sm text-sea-100">{ok.length} customer(s) served{mine.length - ok.length ? ` · ${mine.length - ok.length} voided` : ""}</div>
        <div className="mt-5 grid grid-cols-2 gap-2">
          {[{ k: "Cash", v: by("cash"), i: Banknote }, { k: "MoMo", v: by("momo"), i: Smartphone }].map((x) => (
            <div key={x.k} className="rounded-2xl bg-white/15 p-3"><div className="flex items-center gap-1.5 text-xs font-semibold text-sea-50"><x.i className="size-3.5" />{x.k}</div><div className="mt-0.5 font-display text-lg font-extrabold tabular">{cedi(x.v)}</div></div>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-sea-100">Cash you should hand over: <b className="text-white">{cedi(by("cash"))}</b>.</p>
          <div className="flex gap-2">
            <Button size="sm" variant="gold" onClick={() => setCounting(true)}><Coins className="size-4" /> Count my cash</Button>
            {shop && <a href={waLink(shop.whatsapp, buildDaySummary({ shop, sales: mine, audit: counts, cashier: staff?.name }))} target="_blank" rel="noreferrer"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#25D366] px-3 text-sm font-bold text-white hover:bg-[#1fb457]" title={shop.whatsapp ? "Send my shift summary to the owner" : "Send my shift summary on WhatsApp"}>
              <MessageCircle className="size-4" /> Send to owner</a>}
          </div>
        </div>
        {counts.map((c) => <p key={c.id} className="mt-2 rounded-xl bg-white/15 px-3 py-2 text-xs">{fmtTime(c.created_at)} · {c.summary.replace(/^Cash count \([^)]*\): /, "")}</p>)}
      </div>
      <div className="card mt-4 overflow-hidden">
        {mine.length === 0 ? <Empty icon={<ReceiptIcon className="size-7" />} title="No sales yet" text="Your sales today will show here." /> : (
          <ul className="divide-y divide-navy-50">
            {mine.map((s) => (
              <li key={s.id}>
                <button onClick={() => setOpen(s)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-navy-50/50">
                  <span className="w-12 text-xs font-semibold text-navy-400 tabular">{fmtTime(s.created_at)}</span>
                  <div className="min-w-0 flex-1"><div className="font-mono text-sm font-semibold">{s.receipt_no}</div><div className="truncate text-xs text-navy-400">{s.items.map((i) => { const x = itemDisplay(i); return `${x.qty}${x.pack ? ` ${x.unit}` : ""}× ${x.name}`; }).join(", ")}</div></div>
                  <span className={clsx("font-display font-bold tabular", s.status === "voided" && "text-navy-300 line-through")}>{cedi(s.total)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="mt-3 text-center text-xs text-navy-400">Need to cancel a sale? Tap it, then "Void sale". The owner approves with their PIN.</p>
      <SaleModal sale={open} onClose={() => setOpen(null)} />
      <CashCountModal open={counting} onClose={() => setCounting(false)} expected={by("cash")} scope={`${staff?.name ?? ""}'s shift`} />
    </div>
  );
}
