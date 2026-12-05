import { useState, type ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import clsx from "clsx";
import { BarChart3, KeyRound, Crown, ShieldCheck, LayoutDashboard, Lock, Menu, Package, Receipt, ScanLine, Settings, ShoppingCart, Users, X } from "lucide-react";
import { useSession } from "../lib/session";
import { useSyncState } from "../db/sync";
import { initials } from "../lib/format";
import { AnnouncementBanner, BrandMark, RentBanner, SyncPill, UpdateBanner } from "./AppShell";

/**
 * OWNER PANEL shell — for shop owners & managers. Different look (navy + gold) and different
 * purpose from the till: watch the business, staff, stock and money — from the shop or from home.
 */
const NAV = [
  { to: "/app/owner", label: "Overview", icon: LayoutDashboard, end: true },
  { to: "/app/owner/sales", label: "Sales & audit", icon: Receipt },
  { to: "/app/owner/products", label: "Products & stock", icon: Package },
  { to: "/app/owner/receive", label: "Receive stock", icon: ScanLine },
  { to: "/app/owner/reports", label: "Reports", icon: BarChart3 },
  { to: "/app/owner/staff", label: "Staff", icon: Users },
  { to: "/app/owner/activity", label: "Activity log", icon: ShieldCheck, ownerOnly: true },
  { to: "/app/owner/settings", label: "Settings", icon: Settings },
];
const MOBILE = [NAV[0]!, NAV[1]!, NAV[2]!, NAV[3]!];

export function OwnerShell({ children }: { children: ReactNode }) {
  const { shop, staff, lockTill, pwState } = useSession();
  const sync = useSyncState();
  const [menu, setMenu] = useState(false);
  const loc = useLocation();
  const title = staff?.role === "owner" ? "Owner panel" : "Manager panel";
  const nav = NAV.filter((n) => !("ownerOnly" in n) || staff?.role === "owner");

  return (
    <div className="flex h-dvh flex-col bg-[#F4F2EC] lg:flex-row">
      {/* Desktop sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col bg-navy-950 text-navy-100 lg:flex">
        <div className="flex items-center gap-3 px-5 pb-5 pt-6">
          <BrandMark size={40} />
          <div className="leading-tight">
            <div className="font-display text-lg font-extrabold text-white">Taadi<span className="text-sea-300">POS</span></div>
            <div className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-widest text-gold-300"><Crown className="size-3" /> {title}</div>
          </div>
        </div>
        <div className="mx-4 mb-4 rounded-2xl bg-white/5 p-3 ring-1 ring-white/10">
          <div className="truncate text-sm font-bold text-white">{shop?.name}</div>
          <div className="truncate text-xs text-navy-300">{shop?.area || shop?.address} · {shop?.code}</div>
        </div>
        <nav className="flex flex-1 flex-col gap-0.5 px-3">
          {nav.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end}
              className={({ isActive }) => clsx("flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition",
                isActive ? "bg-gold-400 text-navy-950 shadow-[0_8px_24px_-10px_rgb(245_183_0/0.8)]" : "text-navy-200 hover:bg-white/5 hover:text-white")}>
              <n.icon className="size-[18px]" />{n.label}
            </NavLink>
          ))}
        </nav>
        <div className="space-y-2 p-4">
          <Link to="/app/sell" className="flex items-center justify-center gap-2 rounded-xl bg-sea-500 px-3 py-3 text-sm font-bold text-white hover:bg-sea-400">
            <ShoppingCart className="size-4" /> Open till (sell)
          </Link>
          <div className="flex items-center gap-3 rounded-xl bg-white/5 p-2.5">
            <span className="grid size-9 place-items-center rounded-full bg-gold-400 text-xs font-extrabold text-navy-950">{initials(staff?.name ?? "")}</span>
            <div className="min-w-0 flex-1 leading-tight"><div className="truncate text-sm font-bold text-white">{staff?.name}</div><div className="text-[11px] capitalize text-navy-300">{staff?.role}</div></div>
            <button onClick={lockTill} title="Lock" className="rounded-lg p-2 text-navy-300 hover:bg-white/10 hover:text-white"><Lock className="size-4" /></button>
          </div>
        </div>
      </aside>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* Top bar */}
        <header className="flex h-14 shrink-0 items-center gap-3 bg-navy-950 px-4 text-white lg:h-16 lg:bg-white/70 lg:px-8 lg:text-navy-900 lg:backdrop-blur">
          <div className="flex items-center gap-2 lg:hidden">
            <BrandMark size={30} />
            <span className="flex items-center gap-1 text-xs font-bold uppercase tracking-widest text-gold-300"><Crown className="size-3.5" /> {title}</span>
          </div>
          <div className="hidden text-sm text-navy-400 lg:block">
            {new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
          </div>
          <div className="ml-auto flex items-center gap-2">
            <span className="lg:hidden"><SyncPill dark /></span>
            <span className="hidden lg:inline"><SyncPill /></span>
            <Link to="/app/sell" className="hidden items-center gap-1.5 rounded-full bg-sea-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-sea-600 sm:inline-flex lg:hidden"><ShoppingCart className="size-3.5" /> Open till</Link>
          </div>
        </header>

        <RentBanner />
        <AnnouncementBanner />
        {pwState === "suggested" && staff?.role === "owner" && (
          <Link to="/app/owner/settings?tab=privacy" className="flex items-center gap-2 bg-gold-100 px-4 py-2 text-sm font-semibold text-gold-700 lg:px-8">
            <KeyRound className="size-4 shrink-0" /> TaadiPOS set up your password. Choose your own so only you know it. <span className="ml-auto underline">Choose now</span>
          </Link>
        )}
        <UpdateBanner />
        {sync.error && <div className="bg-coral-50 px-4 py-1.5 text-xs font-medium text-coral-700 lg:px-8">{sync.error}</div>}

        <main className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">{children}</main>

        {/* Mobile bottom nav */}
        <nav className="flex shrink-0 justify-around bg-navy-950 pb-[env(safe-area-inset-bottom)] lg:hidden">
          {MOBILE.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end}
              className={({ isActive }) => clsx("flex flex-1 flex-col items-center gap-0.5 py-2 text-[10px] font-semibold", isActive ? "text-gold-300" : "text-navy-300")}>
              <n.icon className="size-5" />{n.label.split(" ")[0]}
            </NavLink>
          ))}
          <button onClick={() => setMenu(true)} className={clsx("flex flex-1 flex-col items-center gap-0.5 py-2 text-[10px] font-semibold", menu ? "text-gold-300" : "text-navy-300")}><Menu className="size-5" />More</button>
        </nav>
      </div>

      {/* Mobile "More" sheet */}
      {menu && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end bg-navy-950/60 lg:hidden" onClick={() => setMenu(false)}>
          <div className="animate-slide-up rounded-t-3xl bg-white p-5 pb-[calc(env(safe-area-inset-bottom)+1.25rem)]" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <div><div className="font-bold">{shop?.name}</div><div className="text-xs text-navy-400">{staff?.name} · {staff?.role}</div></div>
              <button onClick={() => setMenu(false)} className="rounded-lg p-2 hover:bg-navy-50"><X className="size-5" /></button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {nav.map((n) => (
                <Link key={n.to} to={n.to} onClick={() => setMenu(false)}
                  className={clsx("flex flex-col items-center gap-1.5 rounded-2xl p-3 text-center text-xs font-semibold ring-1", loc.pathname === n.to ? "bg-gold-50 text-navy-900 ring-gold-300" : "ring-navy-100 text-navy-600")}>
                  <n.icon className="size-5" />{n.label}
                </Link>
              ))}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Link to="/app/sell" onClick={() => setMenu(false)} className="flex items-center justify-center gap-2 rounded-xl bg-sea-500 py-3 text-sm font-bold text-white"><ShoppingCart className="size-4" /> Open till</Link>
              <button onClick={lockTill} className="flex items-center justify-center gap-2 rounded-xl bg-navy-900 py-3 text-sm font-bold text-white"><Lock className="size-4" /> Lock</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
