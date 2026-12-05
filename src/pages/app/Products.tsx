import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { expiryState, expiryText, hasPack, packLabel, packPrice } from "../../lib/packs";
import { useLiveQuery } from "dexie-react-hooks";
import clsx from "clsx";
import { Link } from "react-router-dom";
import { AlertTriangle, Boxes, Camera, ScanBarcode, PackagePlus, Pencil, Plus, ScanLine, Search, Tags, Download, Wallet } from "lucide-react";
import { db, type Product } from "../../db/db";
import { adjustStock, saveCategory, saveProduct } from "../../db/actions";
import { useSession } from "../../lib/session";
import { allowed } from "../../lib/perms";
import { makeEan13 } from "../../lib/barcode";
import { AddByCamera, NameCameraModal } from "../../components/AddByCamera";
import { CameraModal } from "../../components/CameraScanModal";
import { useApproval } from "../../components/OwnerApproval";
import { cedi, fmtDateTime } from "../../lib/format";
import { Badge, Button, Empty, Field, Modal, PageHeader, Stat, useToast } from "../../components/ui";

const COLORS = ["#0EA5E9", "#F59E0B", "#84CC16", "#A855F7", "#14B8A6", "#F43F5E", "#EC4899", "#6366F1", "#F97316", "#64748B"];

export default function Products() {
  const { staff } = useSession();
  const seeProfit = allowed(staff, "profit");
  const products = useLiveQuery(() => db.products.orderBy("name").toArray(), []) ?? [];
  const categories = useLiveQuery(() => db.categories.orderBy("sort").filter((c) => !c.deleted).toArray(), []) ?? [];
  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const [q, setQ] = useState("");
  const [sp] = useSearchParams();
  const [filter, setFilter] = useState<"all" | "low" | "out" | "expiry" | string>(() => sp.get("filter") || "all");
  const [edit, setEdit] = useState<Product | "new" | null>(null);
  const [restock, setRestock] = useState<Product | null>(null);
  const [catsOpen, setCatsOpen] = useState(false);
  const [camAdd, setCamAdd] = useState(false);

  const rows = products.filter((p) =>
    (filter === "all" || (filter === "low" ? p.stock > 0 && p.stock <= p.low_stock : filter === "out" ? p.stock <= 0 : filter === "expiry" ? !!expiryState(p) : p.category_id === filter)) &&
    (!q || p.name.toLowerCase().includes(q.toLowerCase()) || (p.barcode ?? "").includes(q)));

  const stockValue = products.reduce((s, p) => s + Math.max(0, p.stock) * p.cost, 0);
  const retailValue = products.reduce((s, p) => s + Math.max(0, p.stock) * p.price, 0);
  const low = products.filter((p) => p.stock > 0 && p.stock <= p.low_stock).length;
  const out = products.filter((p) => p.stock <= 0).length;

  const exportCsv = () => {
    const head = seeProfit ? "Name,Barcode,Category,Price,Cost,Stock,Unit\n" : "Name,Barcode,Category,Price,Stock,Unit\n";
    const body = products.map((p) => (seeProfit ? [p.name, p.barcode ?? "", catMap.get(p.category_id ?? "")?.name ?? "", p.price, p.cost, p.stock, p.unit] : [p.name, p.barcode ?? "", catMap.get(p.category_id ?? "")?.name ?? "", p.price, p.stock, p.unit]).map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([head + body], { type: "text/csv" }));
    a.download = `taadipos-stock-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  };

  return (
    <div className="mx-auto max-w-7xl p-4 lg:p-8">
      <PageHeader title="Products & stock" subtitle={`${products.length} products in ${categories.length} categories`}
        actions={<>
          <Button variant="outline" onClick={exportCsv}><Download className="size-4" /> Export</Button>
          <Button variant="outline" onClick={() => setCatsOpen(true)}><Tags className="size-4" /> Categories</Button>
          <Link to="/app/owner/receive"><Button variant="gold"><ScanLine className="size-4" /> Receive stock</Button></Link>
          <Button variant="dark" onClick={() => setCamAdd(true)}><Camera className="size-4" /> Add with camera</Button>
          <Button onClick={() => setEdit("new")}><Plus className="size-4" /> Add product</Button>
        </>} />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {seeProfit
          ? <Stat label="Stock value (cost)" value={cedi(stockValue)} icon={<Wallet className="size-5" />} />
          : <Stat label="Products" value={products.length} sub={`${products.filter((p) => p.active).length} on the Sell screen`} icon={<Wallet className="size-5" />} />}
        <Stat label="Stock value (selling)" value={cedi(retailValue)} sub={seeProfit ? `Potential profit ${cedi(retailValue - stockValue)}` : "At selling prices"} icon={<Boxes className="size-5" />} tone="navy" />
        <button onClick={() => setFilter("low")} className="text-left"><Stat label="Running low" value={low} sub="Tap to see" icon={<AlertTriangle className="size-5" />} tone="gold" /></button>
        <button onClick={() => setFilter("out")} className="text-left"><Stat label="Out of stock" value={out} sub="Tap to see" icon={<AlertTriangle className="size-5" />} tone="coral" /></button>
      </div>

      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-navy-100 p-4">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-navy-300" />
            <input className="input pl-9" placeholder="Search name or barcode…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <select className="input w-auto" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="all">All products</option>
            <option value="low">Running low</option>
            <option value="out">Out of stock</option>
            <option value="expiry">Expired or expiring soon</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        {rows.length === 0 ? <Empty icon={<PackagePlus className="size-7" />} title="No products here" text="Add your first product or change the filter." action={<div className="flex flex-wrap justify-center gap-2"><Button variant="dark" onClick={() => setCamAdd(true)}><Camera className="size-4" /> Add with camera</Button><Button onClick={() => setEdit("new")}><Plus className="size-4" /> Add product</Button></div>} /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-navy-50/60 text-left text-xs font-bold uppercase tracking-wider text-navy-400">
                <tr><th className="px-4 py-3">Product</th><th className="px-4 py-3">Category</th><th className="px-4 py-3 text-right">Price</th>{seeProfit && <><th className="px-4 py-3 text-right">Cost</th><th className="px-4 py-3 text-right">Margin</th></>}<th className="px-4 py-3 text-right">Stock</th><th className="px-4 py-3" /></tr>
              </thead>
              <tbody className="divide-y divide-navy-50">
                {rows.map((p) => {
                  const c = catMap.get(p.category_id ?? "");
                  const margin = p.price > 0 ? ((p.price - p.cost) / p.price) * 100 : 0;
                  return (
                    <tr key={p.id} className={clsx("hover:bg-navy-50/40", !p.active && "opacity-50")}>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-navy-800">{p.name}</div>
                        <div className="font-mono text-xs text-navy-400">{p.barcode || "no barcode"}{hasPack(p) && <span className="ml-2 font-sans font-semibold text-sea-700">· {packLabel(p)} {cedi(packPrice(p))}</span>}</div>
                        {expiryState(p) && <div className={clsx("mt-0.5 text-xs font-bold", expiryState(p) === "expired" ? "text-coral-600" : "text-gold-600")}>{expiryText(p)}</div>}
                      </td>
                      <td className="px-4 py-3">{c && <span className="chip" style={{ background: `${c.color}1A`, color: c.color }}>{c.name}</span>}</td>
                      <td className="px-4 py-3 text-right font-semibold tabular">{cedi(p.price)}</td>
                      {seeProfit && <>
                        <td className="px-4 py-3 text-right tabular text-navy-500">{cedi(p.cost)}</td>
                        <td className="px-4 py-3 text-right tabular"><span className={margin < 10 ? "text-coral-600" : "text-emerald-600"}>{margin.toFixed(0)}%</span></td>
                      </>}
                      <td className="px-4 py-3 text-right">
                        <Badge tone={p.stock <= 0 ? "coral" : p.stock <= p.low_stock ? "gold" : "slate"}>{p.stock} {p.unit}</Badge>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-1">
                          <Button size="sm" variant="soft" onClick={() => setRestock(p)}><PackagePlus className="size-4" /> Stock</Button>
                          <Button size="sm" variant="ghost" onClick={() => setEdit(p)}><Pencil className="size-4" /></Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ProductModal product={edit} onClose={() => setEdit(null)} categories={categories} />
      <RestockModal product={restock} onClose={() => setRestock(null)} />
      <CategoriesModal open={catsOpen} onClose={() => setCatsOpen(false)} />
      <AddByCamera open={camAdd} onClose={() => setCamAdd(false)} />
    </div>
  );
}

export function ProductModal({ product, onClose, categories, initialBarcode, hideOpening, onSaved }: {
  product: Product | "new" | null; onClose: () => void; categories: { id: string; name: string }[];
  /** Pre-fill the barcode (used when an unknown item is scanned in Receive stock). */
  initialBarcode?: string;
  /** Hide "Opening stock" (Receive stock adds the quantity itself). */
  hideOpening?: boolean;
  onSaved?: (p: Product) => void;
}) {
  const { shop, staff } = useSession();
  const toast = useToast();
  const { gate, approval } = useApproval();
  const seeCost = allowed(staff, "profit");
  const isNew = product === "new";
  const p = product && product !== "new" ? product : null;
  const [form, setForm] = useState<Record<string, string | boolean>>({});
  const [nameCam, setNameCam] = useState(false);
  const [codeCam, setCodeCam] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const key = product === null ? "none" : isNew ? `new:${initialBarcode ?? ""}` : p!.id;
  const [lastKey, setLastKey] = useState("");
  if (key !== lastKey) {
    setLastKey(key);
    setErr("");
    setForm(p ? { name: p.name, barcode: p.barcode ?? "", category_id: p.category_id ?? "", price: String(p.price), cost: String(p.cost), low_stock: String(p.low_stock), unit: p.unit, active: p.active,
        pack_on: hasPack(p), pack_size: p.pack_size ? String(p.pack_size) : "", pack_name: p.pack_name ?? "crate", pack_price: p.pack_price ? String(p.pack_price) : "", expiry: p.expiry ?? "" }
      : { name: "", barcode: initialBarcode ?? "", category_id: categories[0]?.id ?? "", price: "", cost: "", low_stock: "5", unit: "pc", opening: "", active: true,
        pack_on: false, pack_size: "", pack_name: "crate", pack_price: "", expiry: "" });
  }
  const f = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((x) => ({ ...x, [k]: e.target.value }));
  const save = async () => {
    if (!String(form.name).trim()) return setErr("Enter a product name");
    if (!(Number(form.price) > 0)) return setErr("Enter a selling price");
    const packOn = Boolean(form.pack_on);
    if (packOn && !(Number(form.pack_size) > 1)) return setErr("How many are in one pack? (e.g. 24 in a crate)");
    const packPriceNew = packOn && Number(form.pack_price) > 0 ? Math.round(Number(form.pack_price) * 100) / 100 : null;
    let approvedBy: string | null = null;
    if (p && staff) {
      const price = Math.round(Number(form.price) * 100) / 100, cost = Math.round(Number(form.cost || 0) * 100) / 100;
      const changes = [p.price !== price && `price ${cedi(p.price)} → ${cedi(price)}`, p.cost !== cost && (seeCost ? `cost ${cedi(p.cost)} → ${cedi(cost)}` : "cost price"),
        (p.pack_price ?? null) !== packPriceNew && `${String(form.pack_name || "pack")} price ${p.pack_price ? cedi(p.pack_price) : "none"} → ${packPriceNew ? cedi(packPriceNew) : "none"}`].filter(Boolean);
      if (changes.length) {
        const ok = await gate("edit_products", `${p.name}: change ${changes.join(", ")}`);
        if (!ok) return;
        approvedBy = ok.by;
      }
    }
    setBusy(true);
    try {
      const saved = await saveProduct({ id: p?.id, shop_id: shop!.id, name: String(form.name), barcode: String(form.barcode), category_id: String(form.category_id) || null,
        price: Number(form.price), cost: Number(form.cost || 0), low_stock: Number(form.low_stock || 0), unit: String(form.unit), active: Boolean(form.active),
        pack_size: packOn ? Number(form.pack_size) : null, pack_name: packOn ? String(form.pack_name || "pack") : null, pack_price: packPriceNew, expiry: String(form.expiry || "") || null }, Number(form.opening || 0), staff?.name, staff ? { id: staff.id, name: staff.name } : undefined, approvedBy);
      toast(isNew ? "Product added" : "Product saved");
      onSaved?.(saved);
      onClose();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Modal open={!!product} onClose={onClose} title={isNew ? "Add product" : "Edit product"} subtitle="Tip: click the barcode box and scan the item with your scanner."
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={save}>Save product</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex items-end gap-2 sm:col-span-2">
          <Field className="flex-1" label="Product name" value={String(form.name ?? "")} onChange={f("name")} placeholder="e.g. Milo Tin 400g" autoFocus />
          <Button type="button" variant="soft" className="h-[46px]" onClick={() => setNameCam(true)} title="Read the name with the camera"><Camera className="size-4" /><span className="hidden sm:inline">Read</span></Button>
        </div>
        <div>
          <div className="flex items-end gap-2">
            <Field className="flex-1" label="Barcode" value={String(form.barcode ?? "")} onChange={f("barcode")} placeholder="Scan or type" 
              onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} />
            <Button type="button" variant="soft" className="h-[46px]" onClick={() => setCodeCam(true)} title="Scan the barcode with the camera"><ScanBarcode className="size-4" /></Button>
          </div>
          {!form.barcode && (
            <button type="button" className="mt-1 text-xs font-semibold text-sea-600 hover:underline"
              onClick={() => setForm({ ...form, barcode: makeEan13() })}>
              No barcode? Generate one for a printed label
            </button>
          )}
        </div>
        <label className="block"><span className="label">Category</span>
          <select className="input" value={String(form.category_id ?? "")} onChange={f("category_id")}>
            <option value="">— None —</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <Field label="Selling price (GH₵)" inputMode="decimal" value={String(form.price ?? "")} onChange={f("price")} placeholder="0.00" />
        {isNew || seeCost
          ? <Field label="Cost price (GH₵)" inputMode="decimal" value={String(form.cost ?? "")} onChange={f("cost")} placeholder="0.00" hint="What you paid the supplier" />
          : <div><span className="label">Cost price</span><p className="input flex items-center text-sm text-navy-400">Hidden · owner only</p></div>}
        {isNew && !hideOpening && <Field label="Opening stock" inputMode="decimal" value={String(form.opening ?? "")} onChange={f("opening")} placeholder="0" />}
        <Field label="Low-stock alert at" inputMode="decimal" value={String(form.low_stock ?? "")} onChange={f("low_stock")} />
        <label className="block"><span className="label">Unit</span>
          <select className="input" value={String(form.unit ?? "pc")} onChange={f("unit")}>
            {["pc", "btl", "can", "tin", "pack", "bag", "box", "sachet", "card", "kg", "litre", "dozen", "crate", "yard"].map((u) => <option key={u}>{u}</option>)}
          </select>
        </label>
        <Field label="Expiry date (earliest on the shelf)" type="date" value={String(form.expiry ?? "")} onChange={f("expiry")}
          hint={form.expiry ? expiryText({ expiry: String(form.expiry) }) : "Optional. You get a warning 30 days before."} />
        <div className="rounded-2xl bg-navy-50/60 p-3 sm:col-span-2">
          <label className="flex items-center gap-2 text-sm font-semibold text-navy-700">
            <input type="checkbox" checked={Boolean(form.pack_on)} onChange={(e) => setForm((x) => ({ ...x, pack_on: e.target.checked }))} className="size-4 accent-sea-500" />
            Also sold by the crate / pack / bag (e.g. a crate of 24, a bag of 30 sachets)
          </label>
          {Boolean(form.pack_on) && (
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <label className="block"><span className="label">Pack name</span>
                <select className="input" value={String(form.pack_name || "crate")} onChange={f("pack_name")}>
                  {["crate", "carton", "pack", "box", "bag", "dozen", "tray", "roll", "sack", "bundle"].map((u) => <option key={u}>{u}</option>)}
                </select>
              </label>
              <Field label={`${String(form.unit || "pc")} in one ${String(form.pack_name || "pack")}`} inputMode="numeric" value={String(form.pack_size ?? "")} onChange={f("pack_size")} placeholder="24" />
              <Field label={`Price for one ${String(form.pack_name || "pack")} (GH₵)`} inputMode="decimal" value={String(form.pack_price ?? "")} onChange={f("pack_price")}
                placeholder={Number(form.pack_size) > 1 && Number(form.price) > 0 ? String(Math.round(Number(form.pack_size) * Number(form.price) * 100) / 100) : "0.00"}
                hint="Leave empty = same as singles" />
            </div>
          )}
        </div>
        {!isNew && (
          <label className="flex items-center gap-2 text-sm font-semibold text-navy-700 sm:col-span-2">
            <input type="checkbox" checked={Boolean(form.active)} onChange={(e) => setForm((x) => ({ ...x, active: e.target.checked }))} className="size-4 accent-sea-500" />
            Show on the Sell screen (untick to hide discontinued items)
          </label>
        )}
      </div>
      {!isNew && !allowed(staff, "edit_products") && <p className="mt-4 rounded-xl bg-gold-50 p-3 text-xs text-gold-700">Changing the price or cost needs the owner's PIN. Every change is written in the activity log.</p>}
      {err && <p className="mt-4 rounded-xl bg-coral-50 p-3 text-sm font-medium text-coral-700">{err}</p>}
      {approval}
      <NameCameraModal open={nameCam} onClose={() => setNameCam(false)} categories={categories.map((c) => c.name)}
        onName={(n, r) => setForm((x) => ({ ...x, name: n, ...(r?.barcode && !x.barcode ? { barcode: r.barcode } : {}), ...(r?.category ? { category_id: categories.find((c) => c.name === r.category)?.id ?? x.category_id } : {}) }))} />
      {codeCam && <CameraModal onClose={() => setCodeCam(false)} onCode={(c) => { setForm((x) => ({ ...x, barcode: c })); setCodeCam(false); }} />}
    </Modal>
  );
}

function RestockModal({ product, onClose }: { product: Product | null; onClose: () => void }) {
  const { staff } = useSession();
  const toast = useToast();
  const { gate, approval } = useApproval();
  const [qty, setQty] = useState("");
  const [mode, setMode] = useState<"restock" | "adjust">("restock");
  const [note, setNote] = useState("");
  const history = useLiveQuery(async () => (product ? (await db.stockMoves.where("product_id").equals(product.id).reverse().sortBy("created_at")).slice(0, 8) : []), [product?.id]) ?? [];
  if (!product) return null;
  const n = Number(qty || 0);
  const delta = mode === "restock" ? n : n - product.stock;
  return (
    <Modal open onClose={() => { setQty(""); setNote(""); onClose(); }} title={product.name} subtitle={`In stock now: ${product.stock} ${product.unit}`}
      footer={<Button disabled={!qty || delta === 0} onClick={async () => {
        let by: string | null = null;
        if (delta < 0) {
          const ok = await gate("stock_down", `Lower ${product.name} stock by ${-delta} (${product.stock} → ${product.stock + delta})`);
          if (!ok) return;
          by = ok.by;
        }
        await adjustStock(product.id, delta, mode, staff?.name ?? "", note || (mode === "restock" ? "Supplier delivery" : "Stock count"), staff ? { id: staff.id, name: staff.name } : undefined, by);
        toast(`Stock updated: ${product.stock + delta} ${product.unit}`); setQty(""); setNote(""); onClose();
      }}>{mode === "restock" ? `Add ${n || 0} ${product.unit}` : `Set stock to ${n || 0}`}</Button>}>
      <div className="mb-4 inline-flex rounded-xl bg-navy-50 p-1">
        {(["restock", "adjust"] as const).map((m) => (
          <button key={m} onClick={() => setMode(m)} className={clsx("rounded-lg px-3.5 py-1.5 text-sm font-semibold", mode === m ? "bg-white shadow-sm" : "text-navy-500")}>
            {m === "restock" ? "Received goods (+)" : "Stock count (set)"}
          </button>
        ))}
      </div>
      <Field autoFocus label={mode === "restock" ? "Quantity received" : "Actual quantity counted on shelf"} inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value.replace(/[^\d.-]/g, ""))} />
      <Field className="mt-3" label={delta < 0 ? "Why is stock lower? (e.g. damaged, expired)" : "Note (optional)"} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. From Melcom wholesale, invoice 233" />
      {delta < 0 && !allowed(staff, "stock_down") && <p className="mt-3 rounded-xl bg-gold-50 p-3 text-xs text-gold-700">Lowering stock by {-delta} needs the owner's PIN. It's written in the activity log.</p>}
      {history.length > 0 && (
        <div className="mt-5">
          <p className="mb-2 text-xs font-bold uppercase tracking-wider text-navy-400">Recent movements</p>
          <ul className="divide-y divide-navy-50 text-sm">
            {history.map((m) => (
              <li key={m.id} className="flex justify-between py-1.5">
                <span className="text-navy-500">{fmtDateTime(m.created_at)} · {m.reason}{m.staff_name ? ` · ${m.staff_name}` : ""}</span>
                <span className={clsx("font-bold tabular", m.qty_change > 0 ? "text-emerald-600" : "text-coral-600")}>{m.qty_change > 0 ? "+" : ""}{m.qty_change}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {approval}
    </Modal>
  );
}

function CategoriesModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { shop } = useSession();
  const cats = useLiveQuery(() => db.categories.orderBy("sort").filter((c) => !c.deleted).toArray(), []) ?? [];
  const [name, setName] = useState("");
  const [color, setColor] = useState(COLORS[0]!);
  return (
    <Modal open={open} onClose={onClose} title="Categories" subtitle="Group products so cashiers find them fast.">
      <div className="flex gap-2">
        <input className="input" placeholder="New category name" value={name} onChange={(e) => setName(e.target.value)} />
        <Button disabled={!name.trim()} onClick={async () => { await saveCategory({ shop_id: shop!.id, name, color }); setName(""); }}><Plus className="size-4" /></Button>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {COLORS.map((c) => <button key={c} onClick={() => setColor(c)} className={clsx("size-7 rounded-full ring-offset-2", color === c && "ring-2 ring-navy-900")} style={{ background: c }} />)}
      </div>
      <ul className="mt-5 divide-y divide-navy-50">
        {cats.map((c) => (
          <li key={c.id} className="flex items-center gap-3 py-2.5">
            <span className="size-3.5 rounded-full" style={{ background: c.color }} />
            <span className="flex-1 font-semibold">{c.name}</span>
            <Button size="sm" variant="ghost" onClick={() => { if (confirm(`Remove category "${c.name}"? Products stay but lose this category.`)) void saveCategory({ ...c, deleted: true }); }}>Remove</Button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
