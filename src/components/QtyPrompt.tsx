import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { AlertTriangle, Check, Delete, Minus, Plus, Trash2 } from "lucide-react";
import { expiryState, expiryText, hasPack, packName, packNames, packPrice } from "../lib/packs";
import type { Product } from "../db/db";
import { cedi, r2 } from "../lib/format";
import { getMeta, setMeta } from "../db/db";
import { Modal } from "./ui";

/** When the till asks "How many?": after a scan (default), also after tapping a product, or never. */
export type AskQty = "scan" | "always" | "off";
export const getAskQty = () => getMeta<AskQty>("askQty", "scan");
export const saveAskQty = (v: AskQty) => setMeta("askQty", v);

/** Units sold loose, by weight or length: these may be sold in halves (½ kg, 1.5 litre). */
export const looseUnit = (unit: string) => ["kg", "litre", "yard"].includes(unit);

// Quick numbers: 12 = a dozen, 24 = a crate/carton of drinks, 48 = two
const PICKS = [1, 2, 3, 4, 5, 6, 10, 12, 24, 48];
const LOOSE_PICKS = [0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 10, 20];

/**
 * "How many?" right after an item is scanned. The item is ALREADY in the cart as 1, so for a single item
 * the cashier does nothing: just scan the next item (or press Enter / Done). For more, tap a number.
 *  base   = how many of this product were in the cart before this scan
 *  qty    = how many this scan adds (starts at 1)
 */
export function QtyPrompt({ product, base, qty, pack = false, onPack, onQty, onDone, onRemove }: {
  product: Product; base: number; qty: number;
  /** Counting whole crates / packs instead of singles */
  pack?: boolean; onPack?: (on: boolean) => void;
  onQty: (q: number) => void; onDone: () => void; onRemove: () => void;
}) {
  const loose = !pack && looseUnit(product.unit);
  const each = pack ? packPrice(product) : product.price;
  const unitWord = pack ? packNames(product, qty) : product.unit;
  const exp = expiryState(product);
  // What the cashier is typing on the keypad. The first key replaces the starting "1".
  const [typed, setTyped] = useState<string | null>(null);
  useEffect(() => { setTyped(null); }, [pack]);
  const [pad, setPad] = useState(false); // keypad for other numbers (e.g. 15, 36)
  const shown = typed ?? String(qty);
  const total = base + qty;
  const left = r2(product.stock - total * (pack ? product.pack_size ?? 1 : 1));

  const set = (q: number) => { setTyped(null); onQty(Math.max(loose ? 0.5 : 1, Math.min(9999, r2(q)))); };
  const key = (k: string) => {
    let next = typed ?? "";
    if (k === "del") next = next.slice(0, -1);
    else if (k === ".") { if (!loose || next.includes(".")) return; next = (next || "0") + "."; }
    else { if (next.replace(".", "").length >= 4) return; next = (next + k).replace(/^0+(?=\d)/, ""); }
    setTyped(next);
    const n = Number(next);
    if (next && n > 0) onQty(Math.min(9999, r2(n)));
  };

  // Typing on a keyboard works too (digits, Backspace, Enter). A barcode scanner also "types" digits, but
  // super fast: those bursts are ignored here (the scan itself is handled by the till: it saves this item
  // and adds the next one).
  const pending = useRef<{ keys: string[]; last: number; timer: number | undefined }>({ keys: [], last: 0, timer: undefined });
  const keyRef = useRef(key); keyRef.current = key;
  const doneRef = useRef(onDone); doneRef.current = onDone;
  useEffect(() => {
    const p = pending.current;
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      const now = performance.now();
      if (/^[\d.]$/.test(e.key)) {
        const burst = now - p.last < 45;
        p.last = now;
        if (burst) { p.keys = []; clearTimeout(p.timer); p.timer = undefined; return; } // scanner, not a person
        p.keys.push(e.key);
        clearTimeout(p.timer);
        p.timer = window.setTimeout(() => { const ks = p.keys; p.keys = []; ks.forEach((k) => keyRef.current(k)); }, 70);
      } else if (e.key === "Backspace") { e.preventDefault(); keyRef.current("del"); }
      else if (e.key === "Enter") {
        if (e.defaultPrevented) return; // the scanner's Enter: the till handles that scan
        if (now - p.last < 45) return;
        e.preventDefault(); doneRef.current();
      }
    };
    window.addEventListener("keydown", h);
    return () => { window.removeEventListener("keydown", h); clearTimeout(p.timer); };
  }, []);

  return (
    <Modal open onClose={onDone} size="sm">
      <div className="-mt-1 text-center">
        <div className="text-xs font-bold uppercase tracking-wider text-sea-600">How many?</div>
        <div className="mt-0.5 line-clamp-2 font-display text-xl font-extrabold text-navy-900">{product.name}</div>
        <div className="text-sm text-navy-400">{cedi(each)} {pack ? `per ${packName(product)}` : "each"}{base > 0 && <> · {base} {pack ? packNames(product, base) : ""} already in this sale</>}</div>
      </div>
      {exp && (
        <p role="alert" className={clsx("mt-3 flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-sm font-bold", exp === "expired" ? "bg-coral-500 text-white" : "bg-gold-50 text-gold-700 ring-1 ring-gold-200")}>
          <AlertTriangle className="size-4 shrink-0" /> {expiryText(product)}{exp === "expired" ? ". Check the item before selling." : ""}
        </p>
      )}
      {hasPack(product) && onPack && (
        <div className="mt-3 grid grid-cols-2 gap-1 rounded-2xl bg-navy-50 p-1" role="tablist">
          {[false, true].map((v) => (
            <button key={String(v)} role="tab" aria-selected={pack === v} onClick={() => onPack(v)}
              className={clsx("rounded-xl py-2 text-sm font-bold transition", pack === v ? "bg-white text-navy-900 shadow-sm" : "text-navy-500")}>
              {v ? `By the ${packName(product)} (${product.pack_size})` : `Single ${product.unit}`}
            </button>
          ))}
        </div>
      )}

      <div className="mt-4 flex items-center justify-center gap-3">
        <button aria-label="One less" onClick={() => set(qty - (loose && qty <= 1 ? 0.5 : 1))} className="grid size-14 place-items-center rounded-2xl bg-navy-50 text-navy-700 active:scale-95"><Minus className="size-6" /></button>
        <div className={clsx("min-w-[7rem] rounded-2xl border-2 px-4 py-2 text-center", typed !== null ? "border-sea-400 bg-sea-50" : "border-navy-100")}>
          <div data-testid="qty-value" className="font-display text-5xl font-extrabold tabular text-navy-900">{shown || "0"}</div>
          <div className="text-xs font-semibold text-navy-400">{unitWord}</div>
        </div>
        <button aria-label="One more" onClick={() => set(qty + 1)} className="grid size-14 place-items-center rounded-2xl bg-navy-50 text-navy-700 active:scale-95"><Plus className="size-6" /></button>
      </div>

      <div className="mt-2 text-center text-sm">
        <span className="font-display text-lg font-bold tabular text-navy-900">{cedi(r2(qty * each))}</span>
        {pack && <span className="ml-2 text-xs text-navy-400">= {r2(qty * (product.pack_size ?? 1))} {product.unit}</span>}
        {left < 0 && <span className="ml-2 rounded-full bg-gold-50 px-2 py-0.5 text-xs font-bold text-gold-700">System shows only {Math.max(0, product.stock)} left</span>}
      </div>

      <div className="mt-4 grid grid-cols-5 gap-2">
        {(loose ? LOOSE_PICKS : PICKS).map((n) => (
          <button key={n} onClick={() => set(n)}
            className={clsx("h-12 rounded-xl text-lg font-extrabold tabular transition active:scale-95", n === qty && typed === null ? "bg-sea-500 text-white" : "bg-sea-50 text-sea-800 ring-1 ring-sea-100")}>
            {n === 0.5 ? "½" : n}
          </button>
        ))}
      </div>

      {!pad && (
        <button onClick={() => { setPad(true); setTyped(""); }} className="mt-2 w-full rounded-xl py-2 text-sm font-bold text-sea-700 ring-1 ring-sea-200 hover:bg-sea-50">
          Other number…
        </button>
      )}
      {pad && <div className="mt-3 grid grid-cols-6 gap-1.5">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", loose ? "." : "", "0", "del"].map((k, i) => k === "" ? <span key={i} /> : (
          <button key={k} onClick={() => key(k)} aria-label={k === "del" ? "Delete" : k}
            className={clsx("h-11 rounded-xl text-lg font-bold transition active:scale-95", k === "del" ? "bg-coral-50 text-coral-600" : "bg-navy-50 text-navy-800")}>
            {k === "del" ? <Delete className="mx-auto size-5" /> : k}
          </button>
        ))}
      </div>}

      <button onClick={onDone} className="mt-4 flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-navy-900 font-display text-lg font-extrabold text-white active:scale-[0.98]">
        <Check className="size-6" /> Done · {total} {pack ? packNames(product, total) : ""} in sale <kbd className="ml-1 rounded bg-white/20 px-1.5 text-xs">↵</kbd>
      </button>
      <p className="mt-2 text-center text-xs text-navy-400">Just one? Scan the next item. It saves this one by itself.</p>
      <button onClick={onRemove} className="mx-auto mt-2 flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-coral-600 hover:bg-coral-50">
        <Trash2 className="size-3.5" /> Scanned by mistake? Remove it
      </button>
    </Modal>
  );
}
