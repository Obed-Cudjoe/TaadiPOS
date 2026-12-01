import { createContext, useCallback, useContext, useEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";
import clsx from "clsx";
import { createPortal } from "react-dom";
import { CheckCircle2, AlertTriangle, Info, X, Loader2 } from "lucide-react";

// ------------------------------------------------------------------ Button
type Variant = "primary" | "gold" | "dark" | "ghost" | "outline" | "danger" | "soft";
const variants: Record<Variant, string> = {
  primary: "bg-sea-500 text-white hover:bg-sea-600 shadow-[var(--shadow-glow)] active:bg-sea-700",
  gold: "bg-gold-400 text-navy-950 hover:bg-gold-300 shadow-[0_10px_30px_-10px_rgb(245_183_0/0.7)]",
  dark: "bg-navy-900 text-white hover:bg-navy-800",
  ghost: "text-navy-600 hover:bg-navy-50",
  outline: "border border-navy-200 bg-white text-navy-700 hover:border-navy-300 hover:bg-navy-50",
  danger: "bg-coral-500 text-white hover:bg-coral-600",
  soft: "bg-sea-50 text-sea-700 hover:bg-sea-100",
};
const sizes = { sm: "h-9 px-3 text-sm rounded-lg gap-1.5", md: "h-11 px-4 text-[15px] rounded-xl gap-2", lg: "h-14 px-6 text-lg rounded-2xl gap-2.5" };

export function Button({ variant = "primary", size = "md", loading, className, children, ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: keyof typeof sizes; loading?: boolean }) {
  return (
    <button
      {...rest}
      disabled={rest.disabled || loading}
      className={clsx("inline-flex select-none items-center justify-center font-semibold transition active:scale-[0.98] disabled:opacity-50", variants[variant], sizes[size], className)}
    >
      {loading && <Loader2 className="size-4 animate-spin" />}
      {children}
    </button>
  );
}

// ------------------------------------------------------------------ Field
export function Field({ label, hint, error, className, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label?: string; hint?: string; error?: string }) {
  return (
    <label className={clsx("block", className)}>
      {label && <span className="label">{label}</span>}
      <input {...rest} className={clsx("input", error && "border-coral-400 focus:ring-coral-100")} />
      {error ? <span className="mt-1 block text-xs font-medium text-coral-600">{error}</span> : hint && <span className="mt-1 block text-xs text-navy-400">{hint}</span>}
    </label>
  );
}

// ------------------------------------------------------------------ Modal
let modalSeq = 0;
const modalStack: number[] = [];
export function Modal({ open, onClose, title, subtitle, children, footer, size = "md" }:
  { open: boolean; onClose: () => void; title?: ReactNode; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode; size?: "sm" | "md" | "lg" | "xl" }) {
  // Windows can open on top of each other (e.g. the camera over the product form): Esc closes only the top one.
  const id = useRef(0);
  useEffect(() => {
    if (!open) return;
    id.current = ++modalSeq;
    modalStack.push(id.current);
    const me = id.current;
    const h = (e: KeyboardEvent) => { if (e.key === "Escape" && modalStack[modalStack.length - 1] === me) onClose(); };
    window.addEventListener("keydown", h);
    return () => { window.removeEventListener("keydown", h); const i = modalStack.indexOf(me); if (i >= 0) modalStack.splice(i, 1); };
  }, [open, onClose]);
  const typed = useRef(false);
  const [nudge, setNudge] = useState(false);
  useEffect(() => { if (open) typed.current = false; }, [open]);
  if (!open) return null;
  const w = { sm: "max-w-sm", md: "max-w-lg", lg: "max-w-2xl", xl: "max-w-4xl" }[size];
  // Rendered at page level so a window opened from inside another window is never squashed or clipped
  return createPortal(
    <div data-modal className="fixed inset-0 z-50 flex items-end justify-center bg-navy-950/55 p-0 backdrop-blur-sm animate-fade sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target !== e.currentTarget) return;
        // Don't throw away a half-filled form because of a stray tap outside it
        if (typed.current) { setNudge(true); setTimeout(() => setNudge(false), 400); return; }
        onClose();
      }}>
      <div className={clsx("flex max-h-[94vh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-[var(--shadow-lift)] animate-slide-up transition-transform sm:rounded-3xl", nudge && "scale-[1.02]", w)}
        onInput={() => { typed.current = true; }} onChange={() => { typed.current = true; }}>
        {(title || subtitle) && (
          <div className="flex items-start justify-between gap-4 border-b border-navy-100 px-6 py-4">
            <div>
              <h2 className="text-lg font-bold text-navy-900">{title}</h2>
              {subtitle && <p className="mt-0.5 text-sm text-navy-400">{subtitle}</p>}
            </div>
            <button onClick={onClose} className="rounded-full p-1.5 text-navy-400 hover:bg-navy-50 hover:text-navy-700" aria-label="Close"><X className="size-5" /></button>
          </div>
        )}
        <div className="scrollbar-thin flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-navy-100 bg-navy-50/40 px-6 py-4">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

// ------------------------------------------------------------------ Misc
export function Badge({ tone = "slate", children, className }: { tone?: "sea" | "gold" | "coral" | "slate" | "navy" | "green"; children: ReactNode; className?: string }) {
  const t = {
    sea: "bg-sea-50 text-sea-700 ring-sea-200",
    gold: "bg-gold-50 text-gold-600 ring-gold-200",
    coral: "bg-coral-50 text-coral-700 ring-coral-100",
    slate: "bg-navy-50 text-navy-600 ring-navy-100",
    navy: "bg-navy-900 text-white ring-navy-900",
    green: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  }[tone];
  return <span className={clsx("chip ring-1 ring-inset", t, className)}>{children}</span>;
}

export function Stat({ label, value, sub, icon, tone = "sea" }: { label: string; value: ReactNode; sub?: ReactNode; icon?: ReactNode; tone?: "sea" | "gold" | "coral" | "navy" }) {
  const ring = { sea: "bg-sea-50 text-sea-600", gold: "bg-gold-50 text-gold-600", coral: "bg-coral-50 text-coral-600", navy: "bg-navy-50 text-navy-700" }[tone];
  return (
    <div className="card p-5">
      <div className="flex items-center justify-between">
        <span className="text-[13px] font-semibold text-navy-400">{label}</span>
        {icon && <span className={clsx("grid size-9 place-items-center rounded-xl", ring)}>{icon}</span>}
      </div>
      <div className="mt-2 font-display text-2xl font-extrabold tabular text-navy-900">{value}</div>
      {sub && <div className="mt-1 text-xs text-navy-400">{sub}</div>}
    </div>
  );
}

export function Empty({ icon, title, text, action }: { icon: ReactNode; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="grid size-14 place-items-center rounded-2xl bg-navy-50 text-navy-300">{icon}</div>
      <h3 className="mt-4 font-bold text-navy-800">{title}</h3>
      {text && <p className="mt-1 max-w-sm text-sm text-navy-400">{text}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="font-display text-2xl font-extrabold text-navy-900 sm:text-[28px]">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-navy-400">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Segmented<T extends string>({ value, onChange, options, className }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; className?: string }) {
  return (
    <div className={clsx("inline-flex rounded-xl bg-navy-50 p-1", className)}>
      {options.map((o) => (
        <button key={o.value} onClick={() => onChange(o.value)}
          className={clsx("rounded-lg px-3.5 py-1.5 text-sm font-semibold transition", value === o.value ? "bg-white text-navy-900 shadow-sm" : "text-navy-500 hover:text-navy-800")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 py-2">
      <span>
        <span className="block text-sm font-semibold text-navy-800">{label}</span>
        {hint && <span className="block text-xs text-navy-400">{hint}</span>}
      </span>
      <button type="button" onClick={() => onChange(!checked)} className={clsx("relative h-6 w-11 shrink-0 rounded-full transition", checked ? "bg-sea-500" : "bg-navy-200")}>
        <span className={clsx("absolute top-0.5 size-5 rounded-full bg-white shadow transition", checked ? "left-[22px]" : "left-0.5")} />
      </button>
    </label>
  );
}

// ------------------------------------------------------------------ Toasts
type Toast = { id: number; tone: "ok" | "error" | "info"; text: string };
const ToastCtx = createContext<(text: string, tone?: Toast["tone"]) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((text: string, tone: Toast["tone"] = "ok") => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-3), { id, tone, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === "error" ? 5000 : 2600);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-3 z-[60] flex flex-col items-center gap-2 px-3">
        {toasts.map((t) => (
          <div key={t.id} className={clsx("pointer-events-auto flex max-w-md items-center gap-2.5 rounded-2xl px-4 py-3 text-sm font-semibold shadow-[var(--shadow-lift)] animate-slide-up",
            t.tone === "ok" && "bg-navy-900 text-white", t.tone === "error" && "bg-coral-600 text-white", t.tone === "info" && "bg-white text-navy-800 ring-1 ring-navy-100")}>
            {t.tone === "ok" ? <CheckCircle2 className="size-5 text-sea-300" /> : t.tone === "error" ? <AlertTriangle className="size-5" /> : <Info className="size-5 text-sea-500" />}
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function Logo({ light, size = 36 }: { light?: boolean; size?: number }) {
  return (
    <div className="flex items-center gap-2.5">
      <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden>
        <defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#2dbfae" /><stop offset="1" stopColor="#0d8379" /></linearGradient></defs>
        <rect width="64" height="64" rx="16" fill={light ? "#ffffff14" : "#0B1F33"} />
        <rect x="8" y="8" width="48" height="48" rx="12" fill="url(#lg)" />
        <path d="M20 22h24v6H35v18h-6V28h-9z" fill="#fff" />
        <circle cx="46" cy="44" r="5" fill="#F5B700" />
      </svg>
      <span className={clsx("font-display text-xl font-extrabold tracking-tight", light ? "text-white" : "text-navy-900")}>
        Taadi<span className="text-sea-400">POS</span>
      </span>
    </div>
  );
}
