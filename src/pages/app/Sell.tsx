import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import clsx from "clsx";
import {
  Banknote, Camera, CheckCircle2, ChevronRight, CircleDollarSign, Minus, PackageX, PauseCircle, Pencil, Percent, Plus, Printer,
  ScanBarcode, Search, ShieldCheck, ShoppingBag, Smartphone, Trash2, X, PlayCircle,
} from "lucide-react";
import { db, type PaymentMethod, type Product, type Sale } from "../../db/db";
import { completeSale, logCartEvent, type CartLine, type RemovedItem } from "../../db/actions";
import { expiryState, hasPack, lineKey, normalPrice, packName, packPrice } from "../../lib/packs";
import { useSession } from "../../lib/session";
import { cedi, initials, r2, fmtTime } from "../../lib/format";
import { beep } from "../../lib/sound";
import { cameraScanSupported, useBarcodeScanner } from "../../hardware/scanner";
import { CameraModal } from "../../components/CameraScanModal";
export { CameraModal };
import { getPrinterSettings, printLines } from "../../hardware/printer";
import { buildSaleReceipt } from "../../hardware/receipt";
import { Button, Modal, Segmented, useToast } from "../../components/ui";
import { useApproval } from "../../components/OwnerApproval";
import { allowed, discountMax } from "../../lib/perms";
import { QtyPrompt, getAskQty, looseUnit, type AskQty } from "../../components/QtyPrompt";

interface HeldCart { id: string; at: string; lines: { productId: string; qty: number; price: number; okBy?: string | null; pack?: number | null }[]; label: string; discount?: number; discountOkBy?: string | null; removed?: Removed[] }
/** Something taken off the current sale (key = which cart line). */
type Removed = RemovedItem & { key: string };
const stripKey = (xs: Removed[]): RemovedItem[] => xs.map(({ key: _k, ...r }) => { void _k; return r; });
const removedName = (l: CartLine) => (l.pack ? `${l.product.name} (${packName(l.product)} of ${l.pack})` : l.product.name);

export default function Sell() {
  const { shop, staff } = useSession();
  const toast = useToast();
  const { gate, approval } = useApproval();
  const [discountOkBy, setDiscountOkBy] = useState<string | null>(null);
  const [priceFor, setPriceFor] = useState<CartLine | null>(null);
  const products = useLiveQuery(() => db.products.filter((p) => p.active).toArray(), []) ?? [];
  const categories = useLiveQuery(() => db.categories.orderBy("sort").filter((c) => !c.deleted).toArray(), []) ?? [];
  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const [query, setQuery] = useState("");
  const [cat, setCat] = useState<string>("all");
  const [lines, setLines] = useState<CartLine[]>([]);
  const [discount, setDiscount] = useState(0);
  const [payOpen, setPayOpen] = useState(false);
  const [done, setDone] = useState<Sale | null>(null);
  const [cartOpen, setCartOpen] = useState(false); // mobile
  const [held, setHeld] = useState<HeldCart[]>(() => JSON.parse(localStorage.getItem("taadi-held") || "[]"));
  const [heldOpen, setHeldOpen] = useState(false);
  const [discOpen, setDiscOpen] = useState(false);
  const [camOpen, setCamOpen] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  // "How many?" after a scan: the product, how many were in the sale before, how many this scan adds
  const [ask, setAsk] = useState<{ product: Product; base: number; qty: number; pack: boolean } | null>(null);
  // Items taken off this sale before payment: shown to the owner in the activity log
  const [removed, setRemoved] = useState<Removed[]>([]);
  const [askMode, setAskMode] = useState<AskQty>("scan");
  useEffect(() => { void getAskQty().then(setAskMode); }, []);
  const searchRef = useRef<HTMLInputElement>(null);
  const kicked = useRef(new Set<string>());

  useEffect(() => localStorage.setItem("taadi-held", JSON.stringify(held)), [held]);
  // Cart emptied item by item → the discount must not carry over to the next customer
  useEffect(() => { if (lines.length === 0) { setDiscount(0); setDiscountOkBy(null); } }, [lines.length]);
  // Every item taken off one by one, without a sale → tell the owner
  useEffect(() => {
    if (lines.length === 0 && removed.length && shop && staff) {
      void logCartEvent({ shop_id: shop.id, actor: staff, kind: "emptied", lines: stripKey(removed) });
      setRemoved([]);
    }
  }, [lines.length, removed, shop, staff]);

  /** Write down a change of quantity: less = taken off (logged); more = cancels an earlier removal of the same line. */
  const noteChange = (l: CartLine, diff: number) => {
    if (!diff) return;
    const key = lineKey(l);
    if (diff < 0) { setRemoved((r) => [...r, { key, name: removedName(l), qty: r2(-diff), price: l.price, at: new Date().toISOString() }]); return; }
    setRemoved((r) => {
      let left = diff;
      const out: Removed[] = [];
      for (const x of [...r].reverse()) {
        if (left > 0 && x.key === key) { const take = Math.min(left, x.qty); left = r2(left - take); if (x.qty - take > 0) out.unshift({ ...x, qty: r2(x.qty - take) }); }
        else out.unshift(x);
      }
      return out;
    });
  };
  /** Set one cart line to an exact number, creating or removing it (used by "How many?", not logged). */
  const putLine = (p: Product, pack: boolean, qty: number) => setLines((ls) => {
    const key = pack ? `${p.id}#pack` : p.id;
    const i = ls.findIndex((l) => lineKey(l) === key);
    if (qty <= 0) return ls.filter((l) => lineKey(l) !== key);
    if (i >= 0) { const c = [...ls]; c[i] = { ...c[i]!, qty: r2(qty) }; return c; }
    return [...ls, { product: p, qty: r2(qty), price: pack ? packPrice(p) : p.price, pack: pack ? p.pack_size : null }];
  });

  const subtotal = r2(lines.reduce((s, l) => s + l.qty * l.price, 0));
  const total = Math.max(0, r2(subtotal - discount));
  const itemCount = r2(lines.reduce((s, l) => s + l.qty, 0));

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products
      .filter((p) => (cat === "all" ? true : cat === "low" ? p.stock <= p.low_stock : p.category_id === cat))
      .filter((p) => !q || p.name.toLowerCase().includes(q) || (p.barcode ?? "").includes(q))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [products, query, cat]);

  const add = useCallback((p: Product, qty = 1, prompt = false, packIn = false) => {
    const pack = packIn && hasPack(p);
    const key = pack ? `${p.id}#pack` : p.id;
    const line = lines.find((l) => lineKey(l) === key);
    const before = line?.qty ?? 0;
    const unitsBefore = lines.filter((l) => l.product.id === p.id).reduce((a, l) => a + l.qty * (l.pack ?? 1), 0);
    if (line) noteChange(line, qty);
    if (prompt) {
      setAsk({ product: p, base: before, qty, pack });
      // take the cursor out of the search box, so typed numbers go to "How many?" and the next scan still works
      (document.activeElement as HTMLElement | null)?.blur?.();
    }
    setLines((ls) => {
      const i = ls.findIndex((l) => lineKey(l) === key);
      if (i >= 0) { const c = [...ls]; c[i] = { ...c[i]!, qty: r2(c[i]!.qty + qty) }; return c; }
      return [...ls, { product: p, qty, price: pack ? packPrice(p) : p.price, pack: pack ? p.pack_size : null }];
    });
    setFlash(p.id);
    setTimeout(() => setFlash(null), 350);
    if (!prompt && p.stock - unitsBefore <= 0) toast(`${p.name}: system shows no stock left. Restock in Products.`, "info");
    else if (!prompt && expiryState(p) === "expired") toast(`${p.name}: expired. Check the date before selling.`, "error");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines, toast]);

  const onCode = useCallback((code: string) => {
    // A new scan while "How many?" is open saves that item as it is, then adds the new one
    setAsk(null);
    const p = products.find((x) => x.barcode === code.trim());
    if (p) { beep("ok"); add(p, 1, askMode !== "off"); }
    else { beep("error"); toast(`Barcode ${code} not found. Add it in Products.`, "error"); }
  }, [products, add, toast, askMode]);
  useBarcodeScanner(onCode, !payOpen && !done && !camOpen);

  // Keyboard shortcuts: F2 search · F9 charge · Esc clear search
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === "F2") { e.preventDefault(); searchRef.current?.focus(); }
      if (e.key === "F9" && lines.length && !payOpen && !done) { e.preventDefault(); setAsk(null); setPayOpen(true); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [lines.length, payOpen, done]);

  /** Change a cart line's quantity from the cart (minus, plus, typing, bin). Less = logged for the owner. */
  const setQty = (key: string, qty: number) => {
    const l = lines.find((x) => lineKey(x) === key);
    if (!l) return;
    const next = qty <= 0 || !Number.isFinite(qty) ? 0 : looseUnit(l.product.unit) && !l.pack ? r2(qty) : Math.max(1, Math.round(qty));
    noteChange(l, r2(next - l.qty));
    setLines((ls) => (next === 0 ? ls.filter((x) => lineKey(x) !== key) : ls.map((x) => (lineKey(x) === key ? { ...x, qty: next } : x))));
  };

  /** Empty the cart. log = the seller pressed the bin (owner sees it); not logged after payment or hold. */
  const clear = (log = false) => {
    if (log && shop && staff && lines.length) {
      void logCartEvent({ shop_id: shop.id, actor: staff, kind: "cart_cleared",
        lines: [...lines.map((l) => ({ name: removedName(l), qty: l.qty, price: l.price, at: new Date().toISOString() })), ...stripKey(removed)] });
    }
    setRemoved([]); setLines([]); setDiscount(0); setDiscountOkBy(null);
  };

  const hold = () => {
    if (!lines.length) return;
    const label = `Customer ${held.length + 1}`;
    setHeld((h) => [...h, { id: crypto.randomUUID(), at: new Date().toISOString(), label, discount, discountOkBy, removed,
      lines: lines.map((l) => ({ productId: l.product.id, qty: l.qty, price: l.price, okBy: l.price_ok_by ?? null, pack: l.pack ?? null })) }]);
    setAsk(null);
    clear();
    toast(`Sale held as "${label}". Serve the next customer.`);
  };
  const heldLines = (h: HeldCart): RemovedItem[] => h.lines.map((l) => {
    const p = products.find((x) => x.id === l.productId);
    const name = p ? (l.pack ? `${p.name} (${packName(p)} of ${l.pack})` : p.name) : "Deleted product";
    return { name, qty: l.qty, price: l.price, at: h.at };
  });
  const deleteHeld = (h: HeldCart) => {
    if (shop && staff) void logCartEvent({ shop_id: shop.id, actor: staff, kind: "held_deleted", label: h.label, lines: [...heldLines(h), ...stripKey(h.removed ?? [])] });
    setHeld((x) => x.filter((y) => y.id !== h.id));
  };
  const resume = (h: HeldCart) => {
    const restored: CartLine[] = h.lines.map((l) => {
      const product = products.find((p) => p.id === l.productId)!;
      return { product, qty: l.qty, price: l.price, price_ok_by: l.okBy ?? null, pack: l.pack && product && hasPack(product) ? l.pack : null };
    }).filter((l) => l.product);
    if (lines.length) hold();
    setLines(restored);
    setTimeout(() => setRemoved(h.removed ?? []), 0);
    // the discount comes back with the sale (after the cart is filled, so it isn't reset as "empty")
    setTimeout(() => { setDiscount(Math.min(h.discount ?? 0, r2(restored.reduce((a, l) => a + l.qty * l.price, 0)))); setDiscountOkBy(h.discountOkBy ?? null); }, 0);
    setHeld((x) => x.filter((y) => y.id !== h.id));
    setHeldOpen(false);
    const gone = h.lines.length - restored.length;
    if (gone > 0) toast(`${gone} item(s) in this held sale were deleted from Products and left out.`, "info");
  };

  const finish = async (method: PaymentMethod, paid: number, momoRef?: string) => {
    if (!shop || !staff) return;
    const free = lines.find((l) => !(l.price > 0));
    if (free) { toast(`${free.product.name} has no price (GH₵0). Set the price first.`, "error"); setPayOpen(false); return; }
    // The basket may have shrunk after the discount was given, making it a bigger % than allowed → check again
    let okBy = discountOkBy;
    const pctNow = subtotal > 0 ? (discount / subtotal) * 100 : 0;
    if (discount > 0 && !okBy && pctNow > discountMax(staff) + 0.01) {
      const ok = await gate("discount", `Discount ${cedi(discount)} (${pctNow.toFixed(0)}% of ${cedi(subtotal)})`, { alone: false, approver: (s) => s.active && discountMax(s) + 0.01 >= pctNow });
      if (!ok) return;
      okBy = ok.by;
    }
    const sale = await completeSale({ shop, staff, lines, discount, method, paid, discount_ok_by: okBy, momo_ref: momoRef ?? null, removed: stripKey(removed) });
    setPayOpen(false);
    setDone(sale);
    clear();
    setCartOpen(false);
    const ps = await getPrinterSettings();
    if (ps.autoPrint) void printReceipt(sale);
  };

  const printReceipt = async (sale: Sale) => {
    if (!shop) return;
    try {
      // The drawer opens once per cash sale (if switched on in printer settings). Printing the same receipt
      // again must NOT open it again — that would be a drawer opening without a sale.
      const first = !kicked.current.has(sale.id);
      kicked.current.add(sale.id);
      await printLines(buildSaleReceipt(sale, shop), shop, { drawer: first && sale.payment_method === "cash" ? undefined : false });
    } catch (e) { toast((e as Error).message, "error"); }
  };

  const cart = (
    <CartPanel
      lines={lines} subtotal={subtotal} discount={discount} total={total} itemCount={itemCount}
      canEditPrice={allowed(staff, "price")} setQty={setQty}
      setPrice={(key, price) => setLines((ls) => ls.map((l) => (lineKey(l) === key ? { ...l, price } : l)))}
      onAskPrice={(l) => setPriceFor(l)}
      onClear={() => clear(true)} onHold={hold} onDiscount={() => setDiscOpen(true)} onCharge={() => { setAsk(null); setPayOpen(true); }}
      onClose={() => setCartOpen(false)}
    />
  );

  return (
    <div className="flex h-full min-h-0">
      {/* Products side */}
      <section className="flex min-w-0 flex-1 flex-col">
        <div className="space-y-3 px-4 pb-3 pt-4 lg:px-6">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-navy-300" />
              <input
                ref={searchRef} data-scan-target="1" value={query} onChange={(e) => setQuery(e.target.value)} autoFocus
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    const exact = products.find((p) => p.barcode && p.barcode === query.trim());
                    if (exact) { setAsk(null); beep("ok"); add(exact, 1, askMode !== "off"); setQuery(""); }
                    else if (filtered.length === 1) { setAsk(null); add(filtered[0]!, 1, askMode === "always"); setQuery(""); }
                    else if (/^\d{6,}$/.test(query.trim())) { beep("error"); toast(`Barcode ${query} not found`, "error"); setQuery(""); }
                  }
                  if (e.key === "Escape") setQuery("");
                }}
                placeholder="Search product or scan barcode…  (F2)"
                className="h-12 w-full rounded-2xl border border-navy-100 bg-white pl-12 pr-24 text-[15px] shadow-[var(--shadow-soft)] outline-none transition placeholder:text-navy-300 focus:border-sea-300 focus:ring-4 focus:ring-sea-100"
              />
              <span className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 items-center gap-1 rounded-lg bg-sea-50 px-2 py-1 text-[11px] font-bold text-sea-700 sm:flex">
                <ScanBarcode className="size-3.5" /> Scanner ready
              </span>
            </div>
            {cameraScanSupported() && (
              <Button variant="outline" className="h-12 w-12 !px-0" onClick={() => setCamOpen(true)} title="Scan with camera"><Camera className="size-5" /></Button>
            )}
            {held.length > 0 && (
              <Button variant="outline" className="h-12" onClick={() => setHeldOpen(true)}>
                <PauseCircle className="size-5 text-gold-500" /> <span className="hidden sm:inline">Held</span>
                <span className="grid size-6 place-items-center rounded-full bg-gold-400 text-xs font-bold text-navy-950">{held.length}</span>
              </Button>
            )}
          </div>
          <div className="scrollbar-thin -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
            <CatChip active={cat === "all"} onClick={() => setCat("all")} color="#0B1F33">All · {products.length}</CatChip>
            {categories.map((c) => (
              <CatChip key={c.id} active={cat === c.id} onClick={() => setCat(c.id)} color={c.color}>{c.name}</CatChip>
            ))}
            <CatChip active={cat === "low"} onClick={() => setCat("low")} color="#FF6B4A">Low stock</CatChip>
          </div>
        </div>

        <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-4 pb-28 lg:px-6 lg:pb-6">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center py-20 text-center text-navy-400">
              <PackageX className="size-10 text-navy-200" />
              <p className="mt-3 font-semibold text-navy-600">No products match "{query}"</p>
              <p className="text-sm">Check the spelling or add it in Products.</p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
              {filtered.map((p) => {
                const c = p.category_id ? catMap.get(p.category_id) : undefined;
                const inCart = lines.filter((l) => l.product.id === p.id).reduce((a, l) => r2(a + l.qty * (l.pack ?? 1)), 0) || undefined;
                const out = p.stock <= 0;
                const low = !out && p.stock <= p.low_stock;
                const pk = hasPack(p);
                const exp = expiryState(p);
                return (
                  <div key={p.id} className="relative">
                  <button onClick={() => add(p, 1, askMode === "always")}
                    className={clsx("group relative flex w-full flex-col overflow-hidden rounded-2xl border bg-white p-3.5 text-left shadow-[var(--shadow-soft)] transition hover:-translate-y-0.5 hover:shadow-[var(--shadow-lift)] active:scale-[0.97]",
                      inCart ? "border-sea-300 ring-2 ring-sea-200" : "border-navy-100/70", flash === p.id && "animate-pop", pk && "pb-12")}>
                    <span className="absolute inset-x-0 top-0 h-1" style={{ background: c?.color ?? "#94a3b8" }} />
                    <div className="flex items-start justify-between gap-2">
                      <span className="grid size-10 shrink-0 place-items-center rounded-xl text-sm font-extrabold" style={{ background: `${c?.color ?? "#94a3b8"}1A`, color: c?.color ?? "#475569" }}>
                        {initials(p.name)}
                      </span>
                      {inCart && <span className="grid h-6 min-w-6 place-items-center rounded-full bg-sea-500 px-1.5 text-xs font-bold text-white">{inCart}</span>}
                    </div>
                    <span className="mt-2.5 line-clamp-2 min-h-[2.5rem] text-[14px] font-semibold leading-5 text-navy-800">{p.name}</span>
                    <div className="mt-2 flex flex-wrap items-end justify-between gap-1">
                      <span className="whitespace-nowrap font-display text-[17px] font-extrabold tabular text-navy-900">{cedi(p.price)}</span>
                      <span className={clsx("rounded-md px-1.5 py-0.5 text-[11px] font-bold tabular", out ? "bg-coral-50 text-coral-600" : low ? "bg-gold-50 text-gold-600" : "bg-navy-50 text-navy-400")}>
                        {out ? "Out" : `${p.stock} ${p.unit}`}
                      </span>
                    </div>
                    {exp && <span className={clsx("mt-1.5 self-start rounded-md px-1.5 py-0.5 text-[10px] font-extrabold uppercase", exp === "expired" ? "bg-coral-500 text-white" : "bg-gold-100 text-gold-700")}>{exp === "expired" ? "Expired" : "Expires soon"}</span>}
                  </button>
                  {pk && (
                    <button onClick={() => add(p, 1, askMode === "always", true)} title={`Sell a whole ${packName(p)} of ${p.pack_size}`}
                      className="absolute inset-x-3 bottom-3 flex h-8 items-center justify-center gap-1 rounded-xl bg-sea-50 text-xs font-bold text-sea-800 ring-1 ring-sea-200 transition hover:bg-sea-100 active:scale-95">
                      <Plus className="size-3.5" /> {packName(p)} ({p.pack_size}) · {cedi(packPrice(p))}
                    </button>
                  )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Cart side (desktop / tablet) */}
      <aside className="hidden w-[380px] shrink-0 border-l border-navy-100 bg-white md:flex xl:w-[420px]">{cart}</aside>

      {/* Mobile cart bar + sheet */}
      {lines.length > 0 && !cartOpen && (
        <button onClick={() => setCartOpen(true)} className="fixed inset-x-3 bottom-[72px] z-30 flex items-center gap-3 rounded-2xl bg-navy-900 px-4 py-3.5 text-white shadow-[var(--shadow-lift)] animate-slide-up md:hidden">
          <span className="grid size-9 place-items-center rounded-xl bg-sea-500"><ShoppingBag className="size-5" /></span>
          <span className="text-left text-sm"><b>{itemCount} item(s)</b><br /><span className="text-navy-300">Tap to view cart</span></span>
          <span className="ml-auto font-display text-lg font-extrabold">{cedi(total)}</span>
          <ChevronRight className="size-5" />
        </button>
      )}
      {cartOpen && (
        <div className="fixed inset-0 z-40 flex flex-col bg-navy-950/50 md:hidden" onClick={() => setCartOpen(false)}>
          <div className="mt-auto flex h-[88dvh] rounded-t-3xl bg-white animate-slide-up" onClick={(e) => e.stopPropagation()}>{cart}</div>
        </div>
      )}

      <PaymentModal open={payOpen} total={total} onClose={() => setPayOpen(false)} onPay={finish} refRequired={!!shop?.momo_ref_required} />
      <DiscountModal open={discOpen} subtotal={subtotal} current={discount} maxPct={discountMax(staff)} onClose={() => setDiscOpen(false)}
        onApply={async (d) => {
          const pct = subtotal > 0 ? (d / subtotal) * 100 : 0;
          if (d > 0 && pct > discountMax(staff) + 0.01) {
            const ok = await gate("discount", `Discount ${cedi(d)} (${pct.toFixed(0)}% of ${cedi(subtotal)})`, { alone: false, approver: (s) => s.active && discountMax(s) + 0.01 >= pct });
            if (!ok) return;
            setDiscountOkBy(ok.by);
          } else setDiscountOkBy(null);
          setDiscount(d); setDiscOpen(false);
        }} />
      <PriceModal line={priceFor} onClose={() => setPriceFor(null)}
        onApply={async (l, price) => {
          let by: string | null = null;
          const normal = normalPrice(l);
          if (price < normal) {
            const ok = await gate("price", `Sell ${removedName(l)} at ${cedi(price)} instead of ${cedi(normal)}`, { alone: false });
            if (!ok) return;
            by = ok.by;
          }
          setLines((ls) => ls.map((x) => (lineKey(x) === lineKey(l) ? { ...x, price, price_ok_by: by } : x)));
          setPriceFor(null);
        }} />
      {approval}
      <DoneModal sale={done} onClose={() => { setDone(null); setTimeout(() => searchRef.current?.focus(), 50); }} onPrint={printReceipt} />
      <Modal open={heldOpen} onClose={() => setHeldOpen(false)} title="Held sales" subtitle="Customers who stepped aside. Tap to continue their sale.">
        <div className="space-y-2">
          {held.map((h) => (
            <div key={h.id} className="flex items-center gap-3 rounded-2xl border border-navy-100 p-3">
              <span className="grid size-10 place-items-center rounded-xl bg-gold-50 text-gold-600"><PauseCircle className="size-5" /></span>
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-navy-800">{h.label}</div>
                <div className="text-xs text-navy-400">{h.lines.length} item(s) · {cedi(r2(h.lines.reduce((a, l) => a + l.qty * l.price, 0)))} · held at {fmtTime(h.at)}</div>
              </div>
              <Button size="sm" variant="ghost" onClick={() => deleteHeld(h)} title="Delete this held sale (the owner sees it)"><Trash2 className="size-4" /></Button>
              <Button size="sm" onClick={() => resume(h)}><PlayCircle className="size-4" /> Resume</Button>
            </div>
          ))}
        </div>
      </Modal>
      {camOpen && <CameraModal onClose={() => setCamOpen(false)} onCode={onCode} />}
      {ask && (
        <QtyPrompt product={ask.product} base={ask.base} qty={ask.qty} pack={ask.pack}
          onPack={(v) => {
            if (v === ask.pack) return;
            putLine(ask.product, ask.pack, ask.base);
            const newBase = lines.find((l) => lineKey(l) === (v ? `${ask.product.id}#pack` : ask.product.id))?.qty ?? 0;
            putLine(ask.product, v, newBase + 1);
            setAsk({ ...ask, pack: v, base: newBase, qty: 1 });
          }}
          onQty={(q) => { setAsk((a) => (a ? { ...a, qty: q } : a)); putLine(ask.product, ask.pack, ask.base + q); }}
          onDone={() => { setAsk(null); if (!camOpen) setTimeout(() => searchRef.current?.focus(), 50); }}
          onRemove={() => {
            const l = lines.find((x) => lineKey(x) === (ask.pack ? `${ask.product.id}#pack` : ask.product.id));
            if (l) noteChange(l, -ask.qty);
            putLine(ask.product, ask.pack, ask.base); setAsk(null);
          }} />
      )}
    </div>
  );
}

function CatChip({ active, onClick, color, children }: { active: boolean; onClick: () => void; color: string; children: React.ReactNode }) {
  return (
    <button onClick={onClick}
      className={clsx("flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition", active ? "text-white shadow-md" : "bg-white text-navy-600 ring-1 ring-navy-100 hover:ring-navy-200")}
      style={active ? { background: color } : undefined}>
      {!active && <span className="size-2 rounded-full" style={{ background: color }} />}
      {children}
    </button>
  );
}

// ------------------------------------------------------------------ Cart
function CartPanel(props: {
  lines: CartLine[]; subtotal: number; discount: number; total: number; itemCount: number; canEditPrice: boolean;
  setQty: (key: string, q: number) => void; setPrice: (key: string, p: number) => void; onAskPrice: (l: CartLine) => void; onClear: () => void; onHold: () => void;
  onDiscount: () => void; onCharge: () => void; onClose: () => void;
}) {
  const { lines, subtotal, discount, total, itemCount } = props;
  return (
    <div className="flex h-full w-full flex-col">
      <div className="flex items-center justify-between px-5 pb-3 pt-5">
        <div>
          <h2 className="font-display text-lg font-extrabold">Current sale</h2>
          <p className="text-xs text-navy-400">{itemCount} item(s)</p>
        </div>
        <div className="flex gap-1">
          <Button size="sm" variant="ghost" onClick={props.onHold} disabled={!lines.length} title="Hold this sale"><PauseCircle className="size-4" /> Hold</Button>
          <Button size="sm" variant="ghost" onClick={props.onClear} disabled={!lines.length} className="hover:!bg-coral-50 hover:!text-coral-600"><Trash2 className="size-4" /></Button>
          <button onClick={props.onClose} className="rounded-lg p-2 text-navy-400 md:hidden"><X className="size-5" /></button>
        </div>
      </div>
      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-3">
        {lines.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center">
            <div className="grid size-16 place-items-center rounded-3xl bg-navy-50"><ScanBarcode className="size-8 text-navy-300" /></div>
            <p className="mt-4 font-bold text-navy-700">Scan or tap a product</p>
            <p className="mt-1 text-sm text-navy-400">Items appear here. Point the scanner at a barcode any time.</p>
          </div>
        ) : (
          <ul className="space-y-1.5 pb-2">
            {lines.map((l) => { const k = lineKey(l); return (
              <li key={k} className="group rounded-2xl px-2.5 py-2.5 transition hover:bg-navy-50/70">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[14px] font-semibold text-navy-800">{l.product.name}</div>
                    {l.pack ? <div className="mt-0.5"><span className="chip bg-sea-50 px-1.5 text-[10px] font-bold text-sea-800">{packName(l.product)} of {l.pack} · {r2(l.qty * l.pack)} {l.product.unit}</span></div> : null}
                    {props.canEditPrice ? (
                      <label className="mt-0.5 flex items-center gap-1 text-xs text-navy-400">@ GH₵
                        <input type="number" step="0.5" min="0" value={l.price} onChange={(e) => props.setPrice(k, Math.max(0, Number(e.target.value)))}
                          className="w-16 rounded border-transparent bg-transparent px-1 tabular hover:border-navy-200 focus:border-sea-300 focus:bg-white focus:outline-none" />
                      </label>
                    ) : (
                      <button onClick={() => props.onAskPrice(l)} title="Change price (owner approves)" className="mt-0.5 flex items-center gap-1 text-xs text-navy-400 tabular hover:text-sea-700">
                        @ {cedi(l.price)}{l.price !== normalPrice(l) && <span className="chip bg-gold-50 px-1.5 text-[10px] text-gold-700">{l.price_ok_by ? `OK by ${l.price_ok_by}` : "changed"}</span>}<Pencil className="size-3 opacity-60" />
                      </button>
                    )}
                  </div>
                  <div className="font-display text-[15px] font-bold tabular text-navy-900">{cedi(l.qty * l.price)}</div>
                </div>
                <div className="mt-1.5 flex items-center gap-1.5">
                  <button onClick={() => props.setQty(k, l.qty - 1)} aria-label="One less" className="grid size-8 place-items-center rounded-lg bg-navy-50 text-navy-600 hover:bg-navy-100"><Minus className="size-4" /></button>
                  <QtyBox qty={l.qty} loose={looseUnit(l.product.unit) && !l.pack} onSet={(q) => props.setQty(k, q)} />
                  <button onClick={() => props.setQty(k, l.qty + 1)} aria-label="One more" className="grid size-8 place-items-center rounded-lg bg-navy-50 text-navy-600 hover:bg-navy-100"><Plus className="size-4" /></button>
                  <button onClick={() => props.setQty(k, 0)} aria-label={`Remove ${l.product.name}`} title="Remove from sale"
                    className="ml-auto grid size-9 place-items-center rounded-lg text-navy-400 ring-1 ring-navy-100 transition hover:bg-coral-50 hover:text-coral-600 hover:ring-coral-200 active:bg-coral-50 active:text-coral-600"><Trash2 className="size-4" /></button>
                </div>
              </li>
            ); })}
          </ul>
        )}
      </div>
      <div className="border-t border-navy-100 bg-gradient-to-b from-white to-navy-50/60 p-5">
        <div className="space-y-1.5 text-sm">
          <div className="flex justify-between text-navy-500"><span>Subtotal</span><span className="tabular">{cedi(subtotal)}</span></div>
          <button onClick={props.onDiscount} disabled={!lines.length} className="flex w-full justify-between text-navy-500 hover:text-sea-700 disabled:opacity-50">
            <span className="flex items-center gap-1"><Percent className="size-3.5" /> Discount</span>
            <span className="tabular">{discount > 0 ? `- ${cedi(discount)}` : "Add"}</span>
          </button>
        </div>
        <div className="mt-3 flex items-end justify-between">
          <span className="text-sm font-semibold text-navy-500">Total</span>
          <span className="font-display text-[34px] font-extrabold leading-none tabular text-navy-900">{cedi(total)}</span>
        </div>
        {lines.some((l) => !(l.price > 0)) && (
          <p className="mt-3 rounded-xl bg-coral-50 p-2.5 text-center text-xs font-semibold text-coral-600">{lines.find((l) => !(l.price > 0))!.product.name} has no price. Set its price to charge.</p>
        )}
        <Button size="lg" className="mt-4 w-full" disabled={!lines.length || lines.some((l) => !(l.price > 0))} onClick={props.onCharge}>
          <CircleDollarSign className="size-6" /> Charge {cedi(total)} <kbd className="ml-1 rounded bg-white/20 px-1.5 text-xs">F9</kbd>
        </Button>
      </div>
    </div>
  );
}

/**
 * Quantity box in the cart. Typing goes into a draft and is applied when you finish (Enter or tap away),
 * so clearing the box to type a new number no longer deletes the item. Empty or 0 → back to the old number
 * (use the bin to remove an item).
 */
function QtyBox({ qty, loose, onSet }: { qty: number; loose: boolean; onSet: (q: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const apply = () => {
    if (draft === null) return;
    const n = Number(draft);
    if (draft.trim() && n > 0) onSet(Math.min(9999, n));
    setDraft(null);
  };
  return (
    <input aria-label="Quantity" inputMode={loose ? "decimal" : "numeric"} value={draft ?? String(qty)}
      onFocus={(e) => { setDraft(String(qty)); e.target.select(); }}
      onChange={(e) => setDraft(e.target.value.replace(loose ? /[^\d.]/g : /\D/g, "").slice(0, 6))}
      onBlur={apply} onKeyDown={(e) => { if (e.key === "Enter") { apply(); (e.target as HTMLInputElement).blur(); } if (e.key === "Escape") { setDraft(null); (e.target as HTMLInputElement).blur(); } }}
      className="h-8 w-14 rounded-lg border border-navy-100 text-center text-sm font-bold tabular focus:border-sea-300 focus:outline-none" />
  );
}

// ------------------------------------------------------------------ Payment
const NOTES = [1, 2, 5, 10, 20, 50, 100, 200];

function PaymentModal({ open, total, onClose, onPay, refRequired }:
  { open: boolean; total: number; onClose: () => void; onPay: (m: PaymentMethod, paid: number, momoRef?: string) => Promise<void>; refRequired: boolean }) {
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [amount, setAmount] = useState("");
  const [ref, setRef] = useState("");
  const [busy, setBusy] = useState(false);
  const { shop } = useSession();

  useEffect(() => { if (open) { setAmount(""); setRef(""); setMethod("cash"); setBusy(false); } }, [open]);
  const refOk = ref.trim().length >= 4;

  const paid = Number(amount || 0);
  const change = r2(paid - total);
  const suggestions = useMemo(() => {
    const s = new Set<number>([total]);
    for (const n of [5, 10, 20, 50, 100, 200]) { const v = Math.ceil(total / n) * n; if (v >= total) s.add(v); }
    return [...s].sort((a, b) => a - b).slice(0, 5);
  }, [total]);

  // A typing slip (an extra 0: GH₵500 for a GH₵50 sale) would show a big wrong change. Ask once to check.
  const bigChange = method === "cash" && total > 0 && change >= 100 && paid >= total * 5;
  const [checked, setChecked] = useState(false);
  useEffect(() => setChecked(false), [amount, method]);
  const canPay = method === "cash" ? paid >= total : !refRequired || refOk;
  const pay = async () => {
    if (!canPay || busy) return;
    if (bigChange && !checked) { setChecked(true); return; }
    setBusy(true); try { await onPay(method, method === "cash" ? paid : total, method === "momo" ? ref.trim() : undefined); } finally { setBusy(false); }
  };

  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === "INPUT" && !(e.target as HTMLElement).dataset.pay) return;
      if (e.key === "Enter") { e.preventDefault(); void pay(); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });

  const key = (k: string) => setAmount((a) => (k === "C" ? "" : k === "." ? (a.includes(".") ? a : (a || "0") + ".") : (a + k).replace(/^0+(?=\d)/, "")));

  return (
    <Modal open={open} onClose={onClose} size="lg" title={<span>Take payment · <span className="text-sea-600">{cedi(total)}</span></span>}>
      <Segmented<PaymentMethod> value={method} onChange={setMethod} className="w-full [&>button]:flex-1" options={[
        { value: "cash", label: <span className="flex items-center justify-center gap-1.5"><Banknote className="size-4" /> Cash</span> },
        { value: "momo", label: <span className="flex items-center justify-center gap-1.5"><Smartphone className="size-4" /> MoMo</span> },
      ]} />

      {method === "cash" && (
        <div className="mt-5 grid gap-5 md:grid-cols-2">
          <div>
            <label className="label">Cash received from customer</label>
            <div className="flex items-center rounded-2xl border-2 border-sea-300 bg-sea-50/40 px-4 focus-within:ring-4 focus-within:ring-sea-100">
              <span className="font-display text-xl font-bold text-navy-400">GH₵</span>
              <input data-pay="1" autoFocus inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))}
                className="h-16 w-full bg-transparent px-2 text-right font-display text-3xl font-extrabold tabular outline-none" placeholder="0.00" />
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {suggestions.map((s, i) => (
                <button key={s} onClick={() => setAmount(String(s))} className={clsx("rounded-xl px-3 py-2 text-sm font-bold ring-1 transition", i === 0 ? "bg-navy-900 text-white ring-navy-900" : "bg-white text-navy-700 ring-navy-200 hover:ring-sea-300")}>
                  {i === 0 ? "Exact" : cedi(s)}
                </button>
              ))}
            </div>
            <p className="mb-2 mt-4 text-xs font-semibold uppercase tracking-wider text-navy-400">Add notes</p>
            <div className="grid grid-cols-4 gap-2">
              {NOTES.map((n) => (
                <button key={n} onClick={() => setAmount((a) => String(r2(Number(a || 0) + n)))}
                  className="rounded-xl bg-gradient-to-br from-emerald-50 to-sea-50 py-2.5 text-sm font-extrabold text-sea-800 ring-1 ring-sea-100 hover:ring-sea-300 active:scale-95">
                  +{n}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-col">
            <div className="grid grid-cols-3 gap-2">
              {["7", "8", "9", "4", "5", "6", "1", "2", "3", ".", "0", "C"].map((k) => (
                <button key={k} onClick={() => key(k)} className={clsx("h-14 rounded-xl text-xl font-bold transition active:scale-95", k === "C" ? "bg-coral-50 text-coral-600" : "bg-navy-50 text-navy-800 hover:bg-navy-100")}>{k}</button>
              ))}
            </div>
            <div className={clsx("mt-4 rounded-2xl p-4 text-center", change >= 0 && paid > 0 ? "bg-emerald-50 text-emerald-700" : "bg-navy-50 text-navy-400")}>
              <div className="text-xs font-bold uppercase tracking-wider">{paid === 0 ? "Enter amount" : change >= 0 ? "Give change" : "Still short"}</div>
              <div className="font-display text-4xl font-extrabold tabular">{cedi(Math.abs(paid ? change : 0))}</div>
            </div>
          </div>
        </div>
      )}

      {method === "momo" && (
        <div className="mt-5 rounded-2xl bg-gold-50 p-5 ring-1 ring-gold-200">
          <Smartphone className="size-8 text-gold-500" />
          <p className="mt-2 font-display text-lg font-bold text-navy-900">Ask the customer to send {cedi(total)}</p>
          <p className="text-sm text-navy-500">to the shop's MoMo number {shop?.phone ? <b>{shop.phone}</b> : ""}. Only confirm after you see the payment SMS.</p>
          <label className="mt-4 block">
            <span className="label">MoMo transaction ID from the SMS {refRequired ? <b className="text-coral-600">(required)</b> : <span className="font-normal text-navy-400">(optional)</span>}</span>
            <input data-pay="1" autoFocus value={ref} onChange={(e) => setRef(e.target.value.replace(/[^\w\-./]/g, "").slice(0, 40))}
              inputMode="text" autoCapitalize="characters" placeholder="e.g. 51234567890" className="input h-12 bg-white font-mono text-lg tracking-wider" />
            <span className="mt-1 block text-xs text-navy-500">Printed on the receipt. If a customer says "I paid", the owner can match it with the SMS.</span>
          </label>
        </div>
      )}

      {bigChange && checked && (
        <p role="alert" className="mt-5 rounded-2xl bg-gold-50 p-3 text-center text-sm font-semibold text-gold-800 ring-1 ring-gold-300">
          Check the amount: the customer gave <b>{cedi(paid)}</b> for {cedi(total)}? Change will be <b>{cedi(change)}</b>. Tap again to confirm.
        </p>
      )}
      <Button size="lg" className="mt-6 w-full" disabled={!canPay} loading={busy} onClick={pay}>
        <CheckCircle2 className="size-6" />
        {method === "cash" ? (paid >= total ? (bigChange && checked ? `Yes, give change ${cedi(change)}` : `Complete · change ${cedi(Math.max(0, change))}`) : "Enter cash received") : canPay ? "MoMo received · Complete" : "Type the MoMo transaction ID"}
      </Button>
    </Modal>
  );
}

function DiscountModal({ open, subtotal, current, maxPct, onClose, onApply }: { open: boolean; subtotal: number; current: number; maxPct: number; onClose: () => void; onApply: (d: number) => void }) {
  const [v, setV] = useState("");
  const [pct, setPct] = useState(false);
  useEffect(() => { if (open) setV(current ? String(current) : ""); }, [open, current]);
  const value = r2(Math.min(subtotal, pct ? (subtotal * Number(v || 0)) / 100 : Number(v || 0)));
  const over = value > 0 && subtotal > 0 && (value / subtotal) * 100 > maxPct + 0.01;
  return (
    <Modal open={open} onClose={onClose} size="sm" title="Discount" footer={<><Button variant="ghost" onClick={() => onApply(0)}>Remove</Button><Button onClick={() => onApply(value)}>{over ? <><ShieldCheck className="size-4" /> Ask owner · {cedi(value)}</> : <>Apply {cedi(value)}</>}</Button></>}>
      {maxPct < 100 && <p className="mb-3 rounded-xl bg-gold-50 p-3 text-sm text-gold-700">{maxPct > 0 ? `You can give up to ${maxPct}% alone.` : "You can't give discounts alone."} Bigger discounts need the owner's PIN.</p>}
      <Segmented value={pct ? "p" : "a"} onChange={(x) => setPct(x === "p")} options={[{ value: "a", label: "GH₵ amount" }, { value: "p", label: "Percent %" }]} />
      <input autoFocus className="input mt-3 h-14 text-2xl font-bold" inputMode="decimal" value={v} onChange={(e) => setV(e.target.value.replace(/[^\d.]/g, ""))} placeholder={pct ? "10" : "5.00"} />
      {value > 0 && <p className="mt-2 text-xs text-navy-400">{cedi(value)} = {subtotal ? ((value / subtotal) * 100).toFixed(0) : 0}% of {cedi(subtotal)}</p>}
    </Modal>
  );
}

function DoneModal({ sale, onClose, onPrint }: { sale: Sale | null; onClose: () => void; onPrint: (s: Sale) => void }) {
  useEffect(() => {
    if (!sale) return;
    const h = (e: KeyboardEvent) => { if (e.key === "Enter") { e.preventDefault(); onClose(); } if (e.key.toLowerCase() === "p") onPrint(sale); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [sale, onClose, onPrint]);
  if (!sale) return null;
  return (
    <Modal open onClose={onClose} size="sm">
      <div className="text-center">
        <div className="mx-auto grid size-20 place-items-center rounded-full bg-emerald-50 animate-pop"><CheckCircle2 className="size-12 text-emerald-500" /></div>
        <h2 className="mt-4 font-display text-2xl font-extrabold">Sale complete</h2>
        <p className="text-sm text-navy-400">Receipt {sale.receipt_no} · {cedi(sale.total)} · {sale.payment_method.toUpperCase()}{sale.momo_ref ? ` · ID ${sale.momo_ref}` : ""}</p>
        {sale.payment_method === "cash" && (
          <div className="mt-5 rounded-2xl bg-navy-900 p-5 text-white">
            <div className="text-xs font-bold uppercase tracking-wider text-navy-300">Change to give</div>
            <div className="font-display text-5xl font-extrabold tabular text-gold-300">{cedi(sale.change_given)}</div>
          </div>
        )}
        <div className="mt-5 grid grid-cols-2 gap-2">
          <Button variant="outline" size="lg" onClick={() => onPrint(sale)}><Printer className="size-5" /> Print</Button>
          <Button size="lg" onClick={onClose} autoFocus>New sale ↵</Button>
        </div>
      </div>
    </Modal>
  );
}

function PriceModal({ line, onClose, onApply }: { line: CartLine | null; onClose: () => void; onApply: (l: CartLine, price: number) => void }) {
  const [v, setV] = useState("");
  useEffect(() => { if (line) setV(String(line.price)); }, [line]);
  if (!line) return null;
  const price = r2(Math.max(0, Number(v || 0)));
  const normal = normalPrice(line);
  const lower = price < normal;
  return (
    <Modal open onClose={onClose} size="sm" title={`Price: ${removedName(line)}`} subtitle={`Normal price ${cedi(normal)}`}
      footer={<><Button variant="ghost" onClick={() => onApply(line, normal)}>Normal price</Button><Button onClick={() => onApply(line, price)}>{lower ? <><ShieldCheck className="size-4" /> Ask owner</> : "Apply"}</Button></>}>
      <input autoFocus aria-label="New price" className="input h-14 text-2xl font-bold" inputMode="decimal" value={v} onChange={(e) => setV(e.target.value.replace(/[^\d.]/g, ""))} />
      {lower && <p className="mt-2 text-sm text-gold-700">Selling below the normal price needs the owner's PIN. It's written in the activity log.</p>}
    </Modal>
  );
}
