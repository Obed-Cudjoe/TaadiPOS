import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { BookUser, HandCoins, MessageCircle, Phone, Plus, Search, UserPlus } from "lucide-react";
import { db, type Customer } from "../../db/db";
import { recordCustomerPayment, saveCustomer } from "../../db/actions";
import { useSession } from "../../lib/session";
import { cedi, fmtDateTime, fmtPhone, initials } from "../../lib/format";
import { Button, Empty, Field, Modal, PageHeader, Stat, useToast } from "../../components/ui";

export default function Customers() {
  const customers = useLiveQuery(() => db.customers.orderBy("name").toArray(), []) ?? [];
  const [q, setQ] = useState("");
  const [add, setAdd] = useState(false);
  const [sel, setSel] = useState<Customer | null>(null);
  const rows = customers.filter((c) => !q || c.name.toLowerCase().includes(q.toLowerCase()) || (c.phone ?? "").includes(q))
    .sort((a, b) => b.balance - a.balance);
  const owed = customers.reduce((s, c) => s + Math.max(0, c.balance), 0);
  const debtors = customers.filter((c) => c.balance > 0).length;

  return (
    <div className="mx-auto max-w-5xl p-4 lg:p-8">
      <PageHeader title="Customer book" subtitle="Track who owes the shop money (credit sales) and record when they pay."
        actions={<Button onClick={() => setAdd(true)}><UserPlus className="size-4" /> Add customer</Button>} />
      <div className="mb-5 grid grid-cols-2 gap-3">
        <Stat label="Total owed to shop" value={cedi(owed)} tone="coral" icon={<HandCoins className="size-5" />} />
        <Stat label="Customers owing" value={`${debtors} of ${customers.length}`} tone="navy" icon={<BookUser className="size-5" />} />
      </div>
      <div className="card overflow-hidden">
        <div className="border-b border-navy-100 p-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-navy-300" />
            <input className="input pl-9" placeholder="Search name or phone…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
        {rows.length === 0 ? <Empty icon={<BookUser className="size-7" />} title="No customers yet" text="Customers are added when you sell on credit, or add them here." /> : (
          <ul className="divide-y divide-navy-50">
            {rows.map((c) => (
              <li key={c.id}>
                <button onClick={() => setSel(c)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-navy-50/50">
                  <span className="grid size-10 place-items-center rounded-xl bg-navy-900 text-xs font-bold text-white">{initials(c.name)}</span>
                  <div className="min-w-0 flex-1"><div className="truncate font-semibold">{c.name}</div><div className="text-xs text-navy-400">{fmtPhone(c.phone) || "No phone"}</div></div>
                  {c.balance > 0 ? <span className="text-right"><span className="block text-[11px] font-bold uppercase text-coral-500">Owes</span><span className="font-display font-extrabold tabular text-coral-600">{cedi(c.balance)}</span></span>
                    : <span className="chip bg-emerald-50 text-emerald-700">Paid up</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <AddCustomer open={add} onClose={() => setAdd(false)} />
      <CustomerModal customer={sel} onClose={() => setSel(null)} />
    </div>
  );
}

function AddCustomer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { shop } = useSession();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  return (
    <Modal open={open} onClose={onClose} size="sm" title="Add customer"
      footer={<Button disabled={!name.trim()} onClick={async () => { await saveCustomer({ shop_id: shop!.id, name, phone }); setName(""); setPhone(""); onClose(); }}><Plus className="size-4" /> Save</Button>}>
      <div className="space-y-3">
        <Field label="Name" value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder="e.g. Sister Ama (Kenkey seller)" />
        <Field label="Phone" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="024 000 0000" />
      </div>
    </Modal>
  );
}

function CustomerModal({ customer, onClose }: { customer: Customer | null; onClose: () => void }) {
  const { staff, shop } = useSession();
  const toast = useToast();
  const [amt, setAmt] = useState("");
  const live = useLiveQuery(() => (customer ? db.customers.get(customer.id) : undefined), [customer?.id]);
  const sales = useLiveQuery(() => (customer ? db.sales.where("customer_id").equals(customer.id).reverse().sortBy("created_at") : []), [customer?.id]) ?? [];
  const pays = useLiveQuery(() => (customer ? db.customerPayments.where("customer_id").equals(customer.id).reverse().sortBy("created_at") : []), [customer?.id]) ?? [];
  if (!customer) return null;
  const c = live ?? customer;
  const history = [...sales.map((s) => ({ at: s.created_at, label: `Credit sale ${s.receipt_no}`, amt: s.total - s.paid, kind: "debt" as const })),
    ...pays.map((p) => ({ at: p.created_at, label: `Payment received${p.staff_name ? ` (${p.staff_name})` : ""}`, amt: p.amount, kind: "pay" as const }))]
    .sort((a, b) => b.at.localeCompare(a.at)).slice(0, 20);
  const phone = (c.phone ?? "").replace(/\D/g, "").replace(/^0/, "233");
  const reminder = encodeURIComponent(`Hello ${c.name}, this is ${shop?.name}. Kindly remember your balance of GH₵ ${c.balance.toFixed(2)}. Thank you!`);
  return (
    <Modal open onClose={onClose} title={c.name} subtitle={fmtPhone(c.phone)}>
      <div className="rounded-2xl bg-navy-900 p-5 text-white">
        <div className="text-xs font-bold uppercase tracking-wider text-navy-300">Balance owed</div>
        <div className="font-display text-4xl font-extrabold tabular text-gold-300">{cedi(c.balance)}</div>
        {c.phone && (
          <div className="mt-3 flex gap-2">
            <a href={`https://wa.me/${phone}?text=${reminder}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg bg-[#25D366] px-3 py-1.5 text-xs font-bold"><MessageCircle className="size-3.5" /> WhatsApp reminder</a>
            <a href={`tel:${c.phone}`} className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-bold"><Phone className="size-3.5" /> Call</a>
          </div>
        )}
      </div>
      {c.balance > 0 && (
        <div className="mt-4 flex gap-2">
          <input className="input" inputMode="decimal" placeholder="Amount paid now (GH₵)" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^\d.]/g, ""))} />
          <Button disabled={!(Number(amt) > 0)} onClick={async () => { await recordCustomerPayment(c, Math.min(Number(amt), c.balance), staff?.name ?? ""); toast(`Payment of ${cedi(Number(amt))} recorded`); setAmt(""); }}>
            <HandCoins className="size-4" /> Record
          </Button>
        </div>
      )}
      <p className="mb-2 mt-6 text-xs font-bold uppercase tracking-wider text-navy-400">History</p>
      {history.length === 0 ? <p className="text-sm text-navy-400">No history yet.</p> : (
        <ul className="divide-y divide-navy-50 text-sm">
          {history.map((h, i) => (
            <li key={i} className="flex justify-between py-2">
              <span><span className="font-medium">{h.label}</span><span className="block text-xs text-navy-400">{fmtDateTime(h.at)}</span></span>
              <span className={h.kind === "pay" ? "font-bold text-emerald-600" : "font-bold text-coral-600"}>{h.kind === "pay" ? "-" : "+"}{cedi(h.amt)}</span>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
