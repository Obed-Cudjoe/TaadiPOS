import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import clsx from "clsx";
import {
  ArrowLeft, Camera, CheckCircle2, Minus, PackageCheck, PackagePlus, Plus, Printer, ScanLine, Search, Trash2, TriangleAlert,
} from "lucide-react";
import { db, type Product } from "../../db/db";
import { adjustStock, saveProduct, setExpiry } from "../../db/actions";
import { daysToExpiry, expiryText, hasPack, packName, packNames } from "../../lib/packs";
import { useSession } from "../../lib/session";
import { cedi, fmtDate, fmtTime, plainMoney, r2 } from "../../lib/format";
import { beep } from "../../lib/sound";
import { cameraScanSupported, useBarcodeScanner } from "../../hardware/scanner";
import { colsFor, twoCols, type RLine } from "../../hardware/receipt";
import { printLines } from "../../hardware/printer";
import { Button, Empty, Field, Modal, PageHeader, useToast } from "../../components/ui";
import { ProductModal } from "../app/Products";
import { CameraModal } from "../app/Sell";

/**
 * RECEIVE STOCK — for supplier delivery day.
 * Scan item after item: each scan adds 1 (scan again for more, or type the amount).
 * Unknown barcode → "Add product" opens with the barcode filled in.
 * Press "Save delivery" once and all stock goes up together.
 * The list is kept on the device, so a power cut halfway through loses nothing.
 */
interface Line { id: string; qty: number; cost: number; expiry?: string | null }
interface Flash { kind: "ok" | "new" | "error"; text: string; at: number }
interface Done { items: number; units: number; value: number; note: string; at: string; rows: { name: string; qty: number; cost: number }[] }

export default function ReceiveStock() {
  const { shop, staff } = useSession();
  const toast = useToast();
  const products = useLiveQuery(() => db.products.toArray(), []) ?? [];
  const categories = useLiveQuery(() => db.categories.orderBy("sort").filter((c) => !c.deleted).toArray(), []) ?? [];
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const draftKey = `taadi-receive-draft-${shop?.id ?? "x"}`;
  const [lines, setLines] = useState<Line[]>(() => {
    try { return JSON.parse(localStorage.getItem(draftKey) || "[]") as Line[]; } catch { return []; }
  });
  useEffect(() => { localStorage.setItem(draftKey, JSON.stringify(lines)); }, [lines, draftKey]);

  const [flash, setFlash] = useState<Flash | null>(null);
  const [q, setQ] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  const [newCode, setNewCode] = useState<string | null>(null);
  const [camOpen, setCamOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [done, setDone] = useState<Done | null>(null);

  const linesRef = useRef(lines);
  linesRef.current = lines;
  const addProduct = useCallback((p: Product, n = 1) => {
    const existing = linesRef.current.find((l) => l.id === p.id);
    const newQty = r2((existing?.qty ?? 0) + n);
    setLines((ls) => {
      const i = ls.findIndex((l) => l.id === p.id);
      if (i >= 0) return [{ ...ls[i]!, qty: r2(ls[i]!.qty + n) }, ...ls.filter((_, j) => j !== i)];
      return [{ id: p.id, qty: n, cost: p.cost }, ...ls];
    });
    setFlash({ kind: "ok", text: `${p.name} · receiving ${newQty}`, at: Date.now() });
  }, []);

  const productsRef = useRef(products);
  productsRef.current = products;
  const onCode = useCallback((raw: string) => {
    const code = raw.trim();
    const p = productsRef.current.find((x) => x.barcode === code);
    if (p) { beep("ok"); addProduct(p); }
    else { beep("error"); setFlash({ kind: "new", text: `New barcode ${code}. Add the product details.`, at: Date.now() }); setNewCode(code); setCamOpen(false); }
  }, [addProduct]);

  const modalOpen = !!editId || !!newCode || saveOpen || camOpen || !!done;
  useBarcodeScanner(onCode, !modalOpen);

  // Name search for items without a barcode (also accepts a scan typed into the box)
  const matches = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (s.length < 2) return [];
    return products.filter((p) => p.active && (p.name.toLowerCase().includes(s) || (p.barcode ?? "") === s)).slice(0, 6);
  }, [q, products]);
  const onSearchEnter = () => {
    const s = q.trim();
    if (!s) return;
    const exact = products.find((p) => p.barcode === s);
    if (exact) { beep("ok"); addProduct(exact); setQ(""); return; }
    if (/^\d{6,}$/.test(s)) { onCode(s); setQ(""); return; }
    if (matches.length === 1) { addProduct(matches[0]!); setQ(""); }
  };

  const rows = lines.map((l) => ({ ...l, p: byId.get(l.id) })).filter((r): r is Line & { p: Product } => !!r.p);
  const units = r2(rows.reduce((a, r) => a + r.qty, 0));
  const value = r2(rows.reduce((a, r) => a + r.qty * r.cost, 0));
  const setQty = (id: string, qty: number) => setLines((ls) => (qty <= 0 ? ls.filter((l) => l.id !== id) : ls.map((l) => (l.id === id ? { ...l, qty: r2(qty) } : l))));

  const save = async (note: string) => {
    if (!staff) return;
    const snapshot: Done = { items: rows.length, units, value, note, at: new Date().toISOString(), rows: rows.map((r) => ({ name: r.p.name, qty: r.qty, cost: r.cost })) };
    for (const r of rows) {
      const p = await db.products.get(r.id);
      if (!p) continue;
      if (r.cost > 0 && r2(r.cost) !== r2(p.cost)) await saveProduct({ ...p, cost: r.cost }, 0, staff.name, { id: staff.id, name: staff.name });
      await adjustStock(p.id, r.qty, "restock", staff.name, note || "Supplier delivery");
      if (r.expiry) {
        // The product shows the EARLIEST date still on the shelf. Old stock gone or already expired → the new date.
        const old = p.expiry && p.stock > 0 && (daysToExpiry(p) ?? -1) >= 0 ? p.expiry : null;
        await setExpiry(p.id, old && old < r.expiry ? old : r.expiry);
      }
    }
    setLines([]);
    setSaveOpen(false);
    setDone(snapshot);
  };

  const printList = async (d: Done) => {
    if (!shop) return;
    const cols = colsFor(shop.receipt_width);
    const L: RLine[] = [
      { t: shop.name, align: "center", bold: true, big: true },
      { t: "STOCK RECEIVED", align: "center", bold: true },
      { t: `${fmtDate(d.at)} ${fmtTime(d.at)} by ${staff?.name ?? ""}`, align: "center" },
      ...(d.note ? [{ t: d.note, align: "center" as const }] : []),
      { hr: true },
      ...d.rows.map((r) => ({ t: twoCols(`${r.qty} x ${r.name}`, plainMoney(r.qty * r.cost), cols) })),
      { hr: true },
      { t: twoCols("Products", String(d.items), cols) },
      { t: twoCols("Units", String(d.units), cols) },
      { t: twoCols("COST VALUE GHS", plainMoney(d.value), cols), bold: true },
      { feed: 3 },
    ];
    try { await printLines(L, shop, { drawer: false }); } catch (e) { toast((e as Error).message, "error"); }
  };

  const editing = editId ? rows.find((r) => r.id === editId) : undefined;

  return (
    <div className="mx-auto max-w-7xl p-4 lg:p-8">
      <PageHeader title="Receive stock" subtitle="Supplier delivery? Scan each item. Every scan adds 1."
        actions={<Link to="/app/owner/products"><Button variant="outline"><ArrowLeft className="size-4" /> Products</Button></Link>} />

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Scanner + summary (right on desktop, top on phones) */}
        <div className="space-y-4 lg:order-2">
          <section className="card p-5">
            <div className="flex items-center gap-3 rounded-2xl border-2 border-dashed border-sea-300 bg-sea-50/50 p-4">
              <span className="relative flex size-3">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-sea-400 opacity-75" />
                <span className="relative inline-flex size-3 rounded-full bg-sea-500" />
              </span>
              <div className="flex-1">
                <div className="font-bold text-navy-900">Ready to scan</div>
                <div className="text-xs text-navy-500">Point the scanner at each item. Scan the same item again to add more.</div>
              </div>
              <ScanLine className="size-7 text-sea-500" />
            </div>
            {cameraScanSupported() && (
              <Button variant="outline" className="mt-3 w-full" onClick={() => setCamOpen(true)}><Camera className="size-4" /> Scan with camera</Button>
            )}
            <div className="relative mt-3">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-navy-300" />
              <input className="input pl-9" placeholder="No barcode? Search by name…" value={q} data-scan-target="1"
                onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onSearchEnter(); } }} />
            </div>
            {matches.length > 0 && (
              <div className="mt-2 grid gap-1.5">
                {matches.map((p) => (
                  <button key={p.id} onClick={() => { addProduct(p); setQ(""); }} className="flex items-center justify-between rounded-xl px-3 py-2 text-left text-sm ring-1 ring-navy-100 hover:bg-navy-50">
                    <span className="font-semibold text-navy-800">{p.name}</span>
                    <span className="text-xs text-navy-400">in stock {p.stock}</span>
                  </button>
                ))}
              </div>
            )}
            {flash && (
              <div key={flash.at} className={clsx("mt-3 flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold animate-fade",
                flash.kind === "ok" ? "bg-emerald-50 text-emerald-700" : flash.kind === "new" ? "bg-gold-50 text-gold-600" : "bg-coral-50 text-coral-600")}>
                {flash.kind === "ok" ? <CheckCircle2 className="size-4 shrink-0" /> : <TriangleAlert className="size-4 shrink-0" />} <span className="truncate">{flash.text}</span>
              </div>
            )}
          </section>

          <section className="card p-5 lg:sticky lg:top-4">
            <div className="grid grid-cols-3 gap-2 text-center">
              <div><div className="text-xs font-semibold text-navy-400">Products</div><div className="font-display text-2xl font-extrabold tabular">{rows.length}</div></div>
              <div><div className="text-xs font-semibold text-navy-400">Units</div><div className="font-display text-2xl font-extrabold tabular">{units}</div></div>
              <div><div className="text-xs font-semibold text-navy-400">Cost value</div><div className="whitespace-nowrap font-display text-base font-extrabold leading-8 tabular">{cedi(value)}</div></div>
            </div>
            <Button size="lg" className="mt-4 w-full" disabled={!rows.length} onClick={() => setSaveOpen(true)}><PackageCheck className="size-5" /> Save delivery</Button>
            {rows.length > 0 && (
              <button className="mt-2 w-full text-center text-xs font-semibold text-navy-400 hover:text-coral-600" onClick={() => { if (confirm("Clear this list? Nothing will be added to stock.")) setLines([]); }}>
                Clear list
              </button>
            )}
            <p className="mt-3 text-center text-[11px] text-navy-400">The list is saved on this device, so a power cut won't lose it.</p>
          </section>
        </div>

        {/* The delivery list */}
        <section className="card overflow-hidden lg:order-1 lg:col-span-2">
          {rows.length === 0 ? (
            <Empty icon={<PackagePlus className="size-7" />} title="Nothing scanned yet" text="Scan the first item from the delivery. New items you've never sold before will ask for a name and price." />
          ) : (
            <ul className="divide-y divide-navy-50">
              {rows.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <button className="min-w-0 flex-1 text-left" onClick={() => setEditId(r.id)}>
                    <div className="truncate font-semibold text-navy-900">{r.p.name}</div>
                    <div className="text-xs text-navy-400">
                      In stock {r.p.stock} → <b className="text-emerald-600">{r2(r.p.stock + r.qty)}</b> · cost {cedi(r.cost)}
                      {r.cost >= r.p.price && <span className="ml-1 font-bold text-coral-600">· cost is above selling price!</span>}
                      {hasPack(r.p) && r.qty >= (r.p.pack_size ?? 1) && <span className="ml-1 text-sea-700">· {Math.floor(r.qty / r.p.pack_size!)} {packNames(r.p, Math.floor(r.qty / r.p.pack_size!))}{r.qty % r.p.pack_size! ? ` + ${r2(r.qty % r.p.pack_size!)}` : ""}</span>}
                      {r.expiry ? <span className={clsx("ml-1", (daysToExpiry({ expiry: r.expiry }) ?? 99) <= 30 ? "font-bold text-coral-600" : "text-navy-500")}>· exp. {fmtDate(r.expiry)}</span>
                        : <span className="ml-1 text-navy-300">· tap to add expiry date</span>}
                    </div>
                  </button>
                  <div className="flex items-center gap-1.5">
                    <button onClick={() => setQty(r.id, r.qty - 1)} className="grid size-9 place-items-center rounded-lg bg-navy-50 text-navy-600 hover:bg-navy-100"><Minus className="size-4" /></button>
                    <button onClick={() => setEditId(r.id)} className="min-w-14 rounded-lg px-2 py-1.5 text-center font-display text-lg font-extrabold tabular ring-1 ring-navy-100 hover:ring-sea-300">{r.qty}</button>
                    <button onClick={() => setQty(r.id, r.qty + 1)} className="grid size-9 place-items-center rounded-lg bg-navy-50 text-navy-600 hover:bg-navy-100"><Plus className="size-4" /></button>
                    {hasPack(r.p) && (
                      <button onClick={() => setQty(r.id, r.qty + r.p.pack_size!)} title={`Add one ${packName(r.p)} (${r.p.pack_size})`}
                        className="h-9 rounded-lg bg-sea-50 px-2.5 text-xs font-bold text-sea-800 ring-1 ring-sea-200 hover:bg-sea-100">+{packName(r.p)}</button>
                    )}
                    <button onClick={() => setQty(r.id, 0)} className="ml-1 grid size-9 place-items-center rounded-lg text-navy-300 hover:bg-coral-50 hover:text-coral-600" title="Remove"><Trash2 className="size-4" /></button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {editing && (
        <LineModal key={editing.id} product={editing.p} qty={editing.qty} cost={editing.cost} expiry={editing.expiry ?? ""} onClose={() => setEditId(null)}
          onSave={(qty, cost, expiry) => { setLines((ls) => (qty <= 0 ? ls.filter((l) => l.id !== editing.id) : ls.map((l) => (l.id === editing.id ? { ...l, qty: r2(qty), cost: r2(cost), expiry: expiry || null } : l)))); setEditId(null); }} />
      )}

      <ProductModal product={newCode ? "new" : null} initialBarcode={newCode ?? undefined} hideOpening categories={categories}
        onClose={() => setNewCode(null)} onSaved={(p) => addProduct(p)} />

      {camOpen && <CameraModal onClose={() => setCamOpen(false)} onCode={onCode} />}

      {saveOpen && <SaveModal items={rows.length} units={units} value={value} onClose={() => setSaveOpen(false)} onSave={save} />}

      {done && (
        <Modal open onClose={() => setDone(null)} size="sm" title="Stock updated" subtitle={`${done.items} products · ${done.units} units · cost ${cedi(done.value)}`}>
          <div className="grid place-items-center py-2"><CheckCircle2 className="size-14 text-emerald-500" /></div>
          <p className="text-center text-sm text-navy-500">The new quantities are live on every till in the shop.</p>
          <div className="mt-5 grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={() => printList(done)}><Printer className="size-4" /> Print list</Button>
            <Button onClick={() => setDone(null)}><ScanLine className="size-4" /> New delivery</Button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function LineModal({ product, qty, cost, expiry, onClose, onSave }: { product: Product; qty: number; cost: number; expiry: string; onClose: () => void; onSave: (qty: number, cost: number, expiry: string) => void }) {
  const [q, setQ] = useState(String(qty));
  const [c, setC] = useState(String(cost));
  const [exp, setExp] = useState(expiry);
  const size = hasPack(product) ? product.pack_size! : 0;
  const [packs, setPacks] = useState(size && qty % size === 0 ? String(qty / size) : "");
  const [packCost, setPackCost] = useState(size && cost ? String(r2(cost * size)) : "");
  const nq = Number(q || 0), nc = Number(c || 0);
  const margin = product.price > 0 ? ((product.price - nc) / product.price) * 100 : 0;
  const save = () => onSave(nq, nc, exp);
  return (
    <Modal open onClose={onClose} size="sm" title={product.name} subtitle={`In stock now: ${product.stock} ${product.unit} · sells at ${cedi(product.price)}`}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save}>Save</Button></>}>
      <div className="space-y-3">
        {size > 0 && (
          <div className="grid grid-cols-2 gap-3 rounded-2xl bg-sea-50/60 p-3">
            <Field autoFocus label={`Whole ${packNames(product, 2)} (${size} each)`} inputMode="numeric" value={packs}
              onChange={(e) => { const v = e.target.value.replace(/\D/g, ""); setPacks(v); if (v) setQ(String(r2(Number(v) * size))); }} onKeyDown={(e) => e.key === "Enter" && save()} />
            <Field label={`Cost per ${packName(product)} (GH₵)`} inputMode="decimal" value={packCost}
              onChange={(e) => { const v = e.target.value.replace(/[^\d.]/g, ""); setPackCost(v); if (Number(v) > 0) setC(String(Math.round((Number(v) / size) * 10000) / 10000)); }} />
          </div>
        )}
        <Field autoFocus={!size} label={`Quantity received (${product.unit})`} inputMode="decimal" value={q} onChange={(e) => { setQ(e.target.value.replace(/[^\d.]/g, "")); setPacks(""); }}
          onKeyDown={(e) => e.key === "Enter" && save()} hint={size ? `= ${r2(nq / size)} ${packNames(product, 2)}` : "Tip: for a carton of 24, type 24."} />
        <Field label="Cost price per unit (GH₵)" inputMode="decimal" value={c} onChange={(e) => { setC(e.target.value.replace(/[^\d.]/g, "")); setPackCost(""); }}
          hint={nc > 0 ? (nc >= product.price ? "Careful: cost is the same as or above the selling price." : `Margin ${margin.toFixed(0)}%. Change it if the supplier's price changed.`) : "What you paid the supplier for one unit"} />
        <Field label="Expiry date on this delivery (optional)" type="date" value={exp} onChange={(e) => setExp(e.target.value)}
          hint={exp ? expiryText({ expiry: exp }) : "You'll be warned 30 days before it expires."} />
      </div>
    </Modal>
  );
}

function SaveModal({ items, units, value, onClose, onSave }: { items: number; units: number; value: number; onClose: () => void; onSave: (note: string) => Promise<void> }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal open onClose={onClose} size="sm" title="Save this delivery?" subtitle={`${items} products · ${units} units · cost ${cedi(value)}`}
      footer={<><Button variant="ghost" onClick={onClose}>Back</Button>
        <Button loading={busy} onClick={async () => { setBusy(true); try { await onSave(note.trim()); } finally { setBusy(false); } }}><PackageCheck className="size-4" /> Add to stock</Button></>}>
      <Field autoFocus label="Supplier / note (optional)" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Melcom wholesale, invoice 233" />
      <p className="mt-3 text-xs text-navy-400">This goes into each product's stock history, so you can always check who received what, and when.</p>
    </Modal>
  );
}
