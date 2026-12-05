import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import clsx from "clsx";
import { useLiveQuery } from "dexie-react-hooks";
import { AlertTriangle, Clock3, Sparkles, CloudOff, CloudUpload, Crown, Lock, Megaphone, Printer, RefreshCw, ShoppingCart, Wifi, X } from "lucide-react";
import { useSession } from "../lib/session";
import { syncNow, useSyncState } from "../db/sync";
import { connectedName, onPrinterChange } from "../hardware/printer";
import { cedi, initials, startOfDay } from "../lib/format";
import { OWNER_PHONE } from "../lib/config";
import { applyUpdate, useUpdateReady } from "../lib/pwa";
import { useAnnouncements } from "../lib/announcements";
import { db } from "../db/db";
import { Logo, Modal } from "./ui";
import { PrinterTab } from "../pages/app/Settings";

/**
 * SELLER (cashier) shell — deliberately simple: Sell and My shift.
 * No costs, profit, staff or settings here. Owners/managers get a separate Owner Panel (OwnerShell).
 */
const NAV = [
  { to: "/app/sell", label: "Sell", icon: ShoppingCart },
  { to: "/app/shift", label: "My shift", icon: Clock3 },
];

export function AppShell({ children }: { children: ReactNode }) {
  const { shop, staff, can, lockTill } = useSession();
  const sync = useSyncState();
  const [printer, setPrinter] = useState(connectedName());
  const [printerOpen, setPrinterOpen] = useState(false);
  useEffect(() => onPrinterChange(setPrinter), []);
  const boss = can("manager");

  return (
    <div className="flex h-dvh flex-col bg-[#F3F6F9] lg:flex-row">
      {/* Sidebar (desktop / tablet landscape) */}
      <aside className="hidden w-[92px] shrink-0 flex-col items-center bg-sea-700 py-4 lg:flex" style={{ background: "linear-gradient(180deg,#0d8379,#0a5f58)" }}>
        <div className="mb-6 flex flex-col items-center gap-1">
          <BrandMark />
          <span className="text-[10px] font-bold uppercase tracking-widest text-sea-100">Till</span>
        </div>
        <nav className="flex flex-1 flex-col gap-1.5">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to}
              className={({ isActive }) => clsx("flex w-[72px] flex-col items-center gap-1 rounded-2xl py-2.5 text-[11px] font-semibold transition",
                isActive ? "bg-white text-sea-700 shadow" : "text-sea-50 hover:bg-white/10")}>
              <n.icon className="size-[22px]" />{n.label}
            </NavLink>
          ))}
        </nav>
        {boss && (
          <Link to="/app/owner" title="Back to Owner panel" className="mb-2 flex w-[72px] flex-col items-center gap-1 rounded-2xl bg-gold-400 py-2.5 text-[11px] font-bold text-navy-950 hover:bg-gold-300">
            <Crown className="size-5" /> Owner
          </Link>
        )}
        <button onClick={lockTill} title="Switch cashier / lock till" className="flex w-[72px] flex-col items-center gap-1 rounded-2xl py-2.5 text-[11px] font-semibold text-sea-50 hover:bg-white/10">
          <Lock className="size-5" /> Lock
        </button>
      </aside>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-navy-100 bg-white/90 px-4 backdrop-blur lg:h-16 lg:px-6">
          <div className="lg:hidden"><Logo size={30} /></div>
          <div className="hidden min-w-0 lg:block">
            <div className="truncate font-display text-[17px] font-bold text-navy-900">{shop?.name}</div>
            <div className="truncate text-xs text-navy-400">Till {shop?.code}</div>
          </div>
          <ShiftChip />
          <div className="ml-auto flex items-center gap-2">
            <SyncPill />
            <button onClick={() => setPrinterOpen(true)} title={printer ? `Printer: ${printer}` : "Set up / connect printer"}
              className={clsx("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold", printer ? "bg-sea-50 text-sea-700" : "bg-navy-50 text-navy-500 hover:bg-navy-100")}>
              <Printer className="size-3.5" /><span className="hidden sm:inline">{printer ? "Printer" : "Printer"}</span>
            </button>
            {boss && <Link to="/app/owner" className="inline-flex items-center gap-1 rounded-full bg-gold-400 px-2.5 py-1 text-xs font-bold text-navy-950 lg:hidden"><Crown className="size-3.5" /> Owner</Link>}
            {staff && (
              <button onClick={lockTill} className="flex items-center gap-2 rounded-full bg-navy-50 py-1 pl-1 pr-1 hover:bg-navy-100 sm:pr-3" title="Switch cashier / lock">
                <span className="grid size-7 place-items-center rounded-full bg-sea-600 text-[11px] font-bold text-white">{initials(staff.name)}</span>
                <span className="hidden text-left leading-tight sm:block">
                  <span className="block text-xs font-bold text-navy-800">{staff.name}</span>
                  <span className="block text-[10px] font-semibold uppercase tracking-wide text-navy-400">Tap to lock</span>
                </span>
              </button>
            )}
          </div>
        </header>

        <RentBanner />
        <AnnouncementBanner />
        <UpdateBanner />
        {sync.error && <div className="bg-coral-50 px-4 py-1.5 text-xs font-medium text-coral-700 lg:px-6">{sync.error}</div>}

        <main className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">{children}</main>

        <nav className="flex shrink-0 justify-around border-t border-navy-100 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to}
              className={({ isActive }) => clsx("flex flex-1 flex-col items-center gap-0.5 py-2 text-[10px] font-semibold", isActive ? "text-sea-600" : "text-navy-400")}>
              <n.icon className="size-5" />{n.label}
            </NavLink>
          ))}
          <button onClick={lockTill} className="flex flex-1 flex-col items-center gap-0.5 py-2 text-[10px] font-semibold text-navy-400"><Lock className="size-5" />Lock</button>
        </nav>
      </div>

      <Modal open={printerOpen} onClose={() => setPrinterOpen(false)} size="lg" title="Printer & scanner">
        <PrinterTab />
      </Modal>
    </div>
  );
}

/** "Kojo · 12 sales · GH₵ 840" — the cashier's own running total for today. */
function ShiftChip() {
  const { staff } = useSession();
  const from = startOfDay().toISOString();
  const mine = useLiveQuery(() => (staff ? db.sales.where("created_at").aboveOrEqual(from).filter((s) => s.staff_id === staff.id && s.status === "completed").toArray() : []), [staff?.id, from]) ?? [];
  if (!staff) return null;
  return (
    <Link to="/app/shift" className="hidden items-center gap-2 rounded-full bg-sea-50 px-3 py-1 text-xs font-semibold text-sea-800 ring-1 ring-sea-100 md:inline-flex">
      <Clock3 className="size-3.5" /> My sales today: <b className="tabular">{mine.length}</b> · <b className="tabular">{cedi(mine.reduce((a, s) => a + s.total, 0))}</b>
    </Link>
  );
}

export function BrandMark({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-label="TaadiPOS">
      <defs><linearGradient id="bm" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#2dbfae" /><stop offset="1" stopColor="#0d8379" /></linearGradient></defs>
      <rect width="64" height="64" rx="16" fill="#ffffff1f" /><rect x="8" y="8" width="48" height="48" rx="12" fill="url(#bm)" />
      <path d="M20 22h24v6H35v18h-6V28h-9z" fill="#fff" /><circle cx="46" cy="44" r="5" fill="#F5B700" />
    </svg>
  );
}

export function UpdateBanner({ className }: { className?: string }) {
  const ready = useUpdateReady();
  if (!ready) return null;
  return (
    <div className={clsx("flex items-center gap-2 bg-sea-600 px-4 py-2 text-sm font-semibold text-white lg:px-6", className)}>
      <Sparkles className="size-4 shrink-0" />
      <span className="min-w-0">A new version of TaadiPOS is ready. Finish what you're doing, then tap Update.</span>
      <button onClick={applyUpdate} className="ml-auto shrink-0 rounded-lg bg-white/15 px-3 py-1 text-xs font-bold hover:bg-white/25">Update now</button>
    </div>
  );
}

/** Messages from TaadiPOS (posted in the admin panel). Newest first; the shop can close each one. */
export function AnnouncementBanner() {
  const { mode, shop } = useSession();
  const { visible, dismiss } = useAnnouncements(mode, shop?.plan);
  const [open, setOpen] = useState(false);
  const a = visible[0];
  if (!a) return null;
  const tone = a.tone === "warning" ? "bg-coral-50 text-coral-800 ring-coral-200" : a.tone === "new" ? "bg-gold-50 text-navy-900 ring-gold-200" : "bg-sea-50 text-sea-900 ring-sea-200";
  return (
    <div data-announcement className={clsx("flex items-start gap-2 px-4 py-2 text-sm ring-1 ring-inset lg:px-6", tone)}>
      <Megaphone className="mt-0.5 size-4 shrink-0" />
      <button className="min-w-0 flex-1 text-left" onClick={() => setOpen(!open)} title={a.body ? "Tap to read" : undefined}>
        <b>{a.title}</b>
        {a.body && <span className={clsx("ml-1.5 opacity-80", !open && "line-clamp-1 sm:inline")}>{a.body}</span>}
        {visible.length > 1 && <span className="ml-2 text-xs font-semibold opacity-60">+{visible.length - 1} more</span>}
      </button>
      <button onClick={() => { dismiss(a.id); setOpen(false); }} className="shrink-0 rounded-md p-0.5 opacity-60 hover:bg-black/5 hover:opacity-100" title="Close this message" aria-label="Close message"><X className="size-4" /></button>
    </div>
  );
}

export function RentBanner() {
  const { rent, shop } = useSession();
  if (!rent || rent.locked || !(rent.inGrace || rent.daysLeft <= 5)) return null;
  return (
    <div className={clsx("flex items-center gap-2 px-4 py-2 text-sm font-semibold lg:px-6", rent.inGrace ? "bg-coral-500 text-white" : "bg-gold-100 text-gold-600")}>
      <AlertTriangle className="size-4 shrink-0" />
      {rent.inGrace
        ? `TaadiPOS rent is overdue. The till locks in ${rent.graceLeft} day(s). Please pay to keep selling.`
        : `TaadiPOS rent is due in ${rent.daysLeft} day(s) (GH₵ ${shop?.monthly_fee}).`}
      <a className="ml-auto underline" href={`https://wa.me/${OWNER_PHONE}`} target="_blank" rel="noreferrer">Contact us</a>
    </div>
  );
}

export function SyncPill({ dark }: { dark?: boolean }) {
  const { mode } = useSession();
  const s = useSyncState();
  if (mode === "demo") return (
    <span className={clsx("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold", dark ? "bg-white/10 text-navy-100" : "bg-navy-50 text-navy-500")} title="Demo data is saved on this device only">
      <Wifi className="size-3.5" /> Demo · local
    </span>
  );
  const offline = !s.online;
  return (
    <button onClick={() => void syncNow()} title={s.lastSync ? `Last synced ${new Date(s.lastSync).toLocaleTimeString()}` : "Not synced yet"}
      className={clsx("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold",
        offline ? "bg-coral-50 text-coral-700" : s.pending ? "bg-gold-50 text-gold-600" : "bg-emerald-50 text-emerald-700")}>
      {offline ? <CloudOff className="size-3.5" /> : s.syncing ? <RefreshCw className="size-3.5 animate-spin" /> : s.pending ? <CloudUpload className="size-3.5" /> : <Wifi className="size-3.5" />}
      {offline ? `Offline${s.pending ? ` · ${s.pending} waiting` : ""}` : s.syncing ? "Syncing" : s.pending ? `${s.pending} to upload` : "Online"}
    </button>
  );
}
