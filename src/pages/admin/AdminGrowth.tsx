/**
 * ADMIN GROWTH TOOLS: the boss's money & visits side of the admin panel.
 *   Income       expected vs collected, owed, extra devices, 12-month chart, Excel download
 *   Collect      today's rent round grouped by area: Paid → receipt on WhatsApp
 *   Health       shops that stopped selling, devices offline, old app versions
 *   Grow         upgrade list (device / staff limits, big sellers) + referrals
 *   News         announcements shown inside every shop's app
 */
import { useEffect, useMemo, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import clsx from "clsx";
import { ArrowUpCircle, Banknote, CalendarClock, CheckCircle2, Download, Gift, HeartPulse, MapPin, Megaphone, MessageCircle, Phone, Printer, RotateCcw, Send, Settings2, Smartphone, Sparkles, Trash2, TrendingDown, Users, Wallet, WifiOff } from "lucide-react";
import { EXTRA_DEVICE_FEE, PLANS, type PlanKey } from "../../lib/config";
import type { AdminRent, AdminShop } from "../../db/db";
import { cedi, daysBetween, fmtDate, fmtPhone, toISODate, todayISO } from "../../lib/format";
import { uuid } from "../../lib/id";
import { linesToHtml, twoCols, type RLine } from "../../hardware/receipt";
import { waNumber } from "../../lib/summary";
import { saveCsv, toCsv } from "../../lib/export";
import { APP_BUILD } from "../../lib/version";
import { demoAnnouncements, isLive, saveDemoAnnouncements, type AnnTarget, type AnnTone, type Announcement } from "../../lib/announcements";
import { Badge, Button, Empty, Field, Modal, Segmented, Stat, useToast } from "../../components/ui";
import { ago, type ShopSalesRow } from "./AdminSales";

/* ------------------------------------------------------------------ shared helpers */

export type ShopState = "active" | "due" | "grace" | "locked";
export const shopState = (s: AdminShop): { state: ShopState; days: number } => {
  const days = daysBetween(todayISO(), s.paid_until);
  if (s.status === "suspended" || days + s.grace_days < 0) return { state: "locked", days };
  if (days < 0) return { state: "grace", days };
  if (days <= 5) return { state: "due", days };
  return { state: "active", days };
};
export const stateBadge: Record<ShopState, { tone: "green" | "gold" | "coral" | "slate"; label: string }> = {
  active: { tone: "green", label: "Paid" }, due: { tone: "gold", label: "Due soon" }, grace: { tone: "coral", label: "Overdue" }, locked: { tone: "slate", label: "Locked" },
};
export const addMonths = (iso: string, m: number) => { const d = new Date(iso + "T00:00:00"); d.setMonth(d.getMonth() + m); return toISODate(d); };
/** Months of rent owed now (1 if it's only due soon). */
export const monthsOwed = (s: AdminShop) => { const d = shopState(s).days; return d < 0 ? Math.max(1, Math.ceil(-d / 30)) : 1; };
export const owedAmount = (s: AdminShop) => monthsOwed(s) * s.monthly_fee;

const wa = (phone: string | null | undefined, text: string) => { const n = waNumber(phone); return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : ""; };
const first = (s: AdminShop) => (s.owner_name ?? "").split(" ")[0] || "boss";
const NEXT_PLAN: Record<PlanKey, PlanKey | null> = { starter: "standard", standard: "supermarket", supermarket: null };
/** "2026-11-28 10:30 GMT" → time (builds are stamped like this) */
const buildTime = (v: string | null | undefined) => { if (!v || v === "dev") return NaN; return new Date(v.replace(" GMT", "Z").replace(" ", "T")).getTime(); };

function WaButton({ href, label = "WhatsApp", small }: { href: string; label?: string; small?: boolean }) {
  if (!href) return null;
  return <a href={href} target="_blank" rel="noreferrer" className={clsx("inline-flex items-center gap-1.5 rounded-lg bg-[#25D366] font-semibold text-white hover:bg-[#1fb857]", small ? "h-8 px-2.5 text-xs" : "h-9 px-3 text-sm")}><MessageCircle className="size-4" />{label}</a>;
}

/* ------------------------------------------------------------------ API */

export interface HealthDevice { label: string; code: string | null; last_seen: string; first_seen: string; app_version: string | null }
export interface HealthRow { shop_id: string; device_limit: number; devices_active: number; devices: HealthDevice[]; staff_active: number; staff_limit: number; denials_30d: number; last_denied_at: string | null }
export interface NewAnnouncement { title: string; body: string; tone: AnnTone; target: AnnTarget; shop_id: string | null; ends_at: string | null }
export interface GrowthApi {
  health(): Promise<HealthRow[]>;
  announcements(): Promise<Announcement[]>;
  postAnnouncement(a: NewAnnouncement): Promise<void>;
  endAnnouncement(id: string): Promise<void>;
  deleteAnnouncement(id: string): Promise<void>;
}

const OLD_DEMO_BUILD = "2026-10-02 09:14 GMT";
export const demoGrowthApi = (shops: () => Promise<AdminShop[]>): GrowthApi => ({
  async health() {
    const t = Date.now(), h = (n: number) => new Date(t - n * 3600e3).toISOString();
    const stamp = (d: Date) => d.toISOString().slice(0, 16).replace("T", " ") + " GMT";
    const cur = stamp(new Date(t - 6 * 864e5)); // demo: everyone updated to last week's version
    const dev = (label: string, seenH: number, v: string | null = cur): HealthDevice => ({ label, code: label.slice(0, 2).toUpperCase(), last_seen: h(seenH), first_seen: h(24 * 60), app_version: v });
    return (await shops()).map((s) => {
      const lim = PLANS[s.plan].tills + (s.extra_devices ?? 0), staffLim = PLANS[s.plan].staff;
      const base = { shop_id: s.id, device_limit: lim, staff_limit: staffLim, denials_30d: 0, last_denied_at: null as string | null };
      switch (s.code) {
        case "MKC01": return { ...base, devices: [dev("Front counter · Chrome", 0.2), dev("Owner phone · Android", 2)], devices_active: 2, staff_active: 6 };
        case "ANJ02": return { ...base, devices: [1, 2, 3, 4, 5, 6].map((i) => dev(`Till ${i} · Chrome`, 0.1 * i)), devices_active: 6, staff_active: 11, denials_30d: 3, last_denied_at: h(20) };
        case "EFF03": return { ...base, devices: [dev("Counter laptop · Windows", 79)], devices_active: 1, staff_active: 3 };
        case "SEK05": return { ...base, devices: [dev("Owner phone · Android", 1, null)], devices_active: 1, staff_active: 2 };
        case "TNK06": return { ...base, devices: [dev("Yard tablet · Android", 3, OLD_DEMO_BUILD), dev("Office PC · Chrome", 0.5)], devices_active: 2, staff_active: 4 };
        default: return { ...base, devices: [dev("Counter · Chrome", 5)], devices_active: 1, staff_active: 1 };
      }
    });
  },
  async announcements() { return [...demoAnnouncements()].sort((a, b) => b.created_at.localeCompare(a.created_at)); },
  async postAnnouncement(a) { const now = new Date().toISOString(); saveDemoAnnouncements([{ ...a, id: uuid(), starts_at: now, created_at: now }, ...demoAnnouncements()]); },
  async endAnnouncement(id) { saveDemoAnnouncements(demoAnnouncements().map((a) => (a.id === id ? { ...a, ends_at: new Date().toISOString() } : a))); },
  async deleteAnnouncement(id) { saveDemoAnnouncements(demoAnnouncements().filter((a) => a.id !== id)); },
});

export const cloudGrowthApi = (sb: SupabaseClient): GrowthApi => {
  const ok = <T,>(r: { data: T; error: { message: string } | null }) => { if (r.error) throw new Error(r.error.message); return r.data; };
  return {
    async health() {
      return ((ok(await sb.rpc("admin_shop_health")) ?? []) as HealthRow[]).map((r) => ({ ...r, devices: r.devices ?? [] }));
    },
    announcements: async () => ok(await sb.from("announcements").select("*").order("created_at", { ascending: false }).limit(100)) as Announcement[],
    async postAnnouncement(a) { ok(await sb.from("announcements").insert({ ...a, shop_id: a.target === "shop" ? a.shop_id : null })); },
    async endAnnouncement(id) { ok(await sb.from("announcements").update({ ends_at: new Date().toISOString() }).eq("id", id)); },
    async deleteAnnouncement(id) { ok(await sb.from("announcements").delete().eq("id", id)); },
  };
};

/* ------------------------------------------------------------------ rent receipt (print + WhatsApp) */

export interface RentReceipt { shop: AdminShop; amount: number; months: number; start: string; end: string; by: string; at: string; referrer?: AdminShop | null }

export function printRentReceipt(r: Omit<RentReceipt, "at" | "referrer">) {
  const cols = 32;
  const L: RLine[] = [
    { t: "TaadiPOS", align: "center", bold: true, big: true }, { t: "RENT RECEIPT", align: "center", bold: true }, { hr: true },
    { t: twoCols("Date", fmtDate(new Date()), cols) }, { t: `Shop: ${r.shop.name}` }, { t: `Code: ${r.shop.code}` },
    { t: twoCols("Months", String(r.months), cols) }, { t: twoCols("Period", `${fmtDate(r.start)}`, cols) }, { t: twoCols("to", fmtDate(r.end), cols) },
    { hr: true }, { t: twoCols("PAID GHS", Number(r.amount).toFixed(2), 16), bold: true, big: true }, { hr: true },
    { t: `Received by: ${r.by}` }, { t: "Thank you for your business!", align: "center" }, { feed: 3 },
  ];
  const w = window.open("", "_blank", "width=380,height=600");
  if (w) { w.document.write(linesToHtml(L, 58)); w.document.close(); setTimeout(() => w.print(), 300); }
}

export const receiptText = (r: RentReceipt) =>
  `*TaadiPOS rent receipt* ✅\nShop: ${r.shop.name} (${r.shop.code})\nPaid: GH₵ ${r.amount.toFixed(2)} cash\nFor: ${r.months} month${r.months === 1 ? "" : "s"}, ${fmtDate(r.start)} to ${fmtDate(r.end)}\nReceived by: ${r.by}, ${fmtDate(r.at)}\n\nYour till is active until *${fmtDate(r.end)}*. Thank you, ${first(r.shop)}!`;

/** Shown right after "Save payment": send the receipt on WhatsApp (and thank the shop that referred them). */
export function ReceiptShareModal({ receipt, onClose }: { receipt: RentReceipt | null; onClose: () => void }) {
  if (!receipt) return null;
  const r = receipt, ref = r.referrer;
  const phone = r.shop.whatsapp || r.shop.phone;
  const refEnd = ref ? addMonths(ref.paid_until > todayISO() ? ref.paid_until : todayISO(), 1) : "";
  return (
    <Modal open onClose={onClose} title="Payment saved ✅" subtitle={`${r.shop.name} · paid until ${fmtDate(r.end)}`}
      footer={<><Button variant="outline" onClick={() => printRentReceipt(r)}><Printer className="size-4" /> Print</Button><Button variant="ghost" onClick={onClose}>Done</Button></>}>
      <div data-receipt className="whitespace-pre-line rounded-2xl bg-[#E7FFDB] p-4 text-sm text-navy-900 ring-1 ring-[#25D366]/30">{receiptText(r).replace(/\*/g, "")}</div>
      <div className="mt-4">
        {phone ? <a href={wa(phone, receiptText(r))} target="_blank" rel="noreferrer" className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#25D366] font-bold text-white hover:bg-[#1fb857]"><Send className="size-5" /> Send receipt on WhatsApp</a>
          : <p className="rounded-xl bg-gold-50 p-3 text-sm text-gold-700">No phone number for this shop. Add one in Manage to send receipts on WhatsApp.</p>}
        <p className="mt-1.5 text-center text-xs text-navy-400">Goes to {fmtPhone(phone)}. Free, no SMS cost.</p>
      </div>
      {ref && (
        <div data-referral-reward className="mt-5 rounded-2xl bg-gold-50 p-4 ring-1 ring-gold-200">
          <div className="flex items-start gap-3">
            <Gift className="mt-0.5 size-6 shrink-0 text-gold-600" />
            <div className="text-sm"><b>{ref.name} earned a free month</b> for bringing {r.shop.name}. Their till now runs to about <b>{fmtDate(refEnd)}</b>.</div>
          </div>
          <div className="mt-3"><WaButton small label={`Tell ${first(ref)}`} href={wa(ref.whatsapp || ref.phone, `Hello ${first(ref)}! 🎁 Thank you for bringing ${r.shop.name} to TaadiPOS. Your next month is FREE: ${ref.name} is now paid until ${fmtDate(refEnd)}. Bring another shop for another free month!`)} /></div>
        </div>
      )}
    </Modal>
  );
}

/* ------------------------------------------------------------------ 1. INCOME */

function BarChart({ data }: { data: { label: string; value: number; current?: boolean }[] }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div className="flex h-48 items-end gap-1.5 sm:gap-2" role="img" aria-label="Rent collected per month">
      {data.map((d) => (
        <div key={d.label} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1" title={`${d.label}: ${cedi(d.value)}`}>
          <span className="hidden text-[10px] font-semibold tabular text-navy-400 sm:block">{d.value ? (d.value >= 1000 ? `${(d.value / 1000).toFixed(1)}k` : Math.round(d.value)) : ""}</span>
          <div className={clsx("w-full rounded-t-md transition-all", d.current ? "bg-gold-400" : "bg-sea-500")} style={{ height: `${Math.max(d.value ? 3 : 0, (d.value / max) * 100)}%` }} />
          <span className={clsx("text-[10px] font-semibold", d.current ? "text-navy-900" : "text-navy-400")}>{d.label}</span>
        </div>
      ))}
    </div>
  );
}

export function IncomeTab({ shops, rent }: { shops: AdminShop[]; rent: AdminRent[] }) {
  const today = todayISO(), month = today.slice(0, 7);
  const m = useMemo(() => {
    const cash = rent.filter((r) => (r.kind ?? "rent") === "rent");
    const paying = shops.filter((s) => s.status === "active");
    const expected = paying.reduce((a, s) => a + s.monthly_fee, 0);
    const collected = cash.filter((r) => r.created_at.startsWith(month)).reduce((a, r) => a + r.amount, 0);
    const overdue = shops.filter((s) => shopState(s).state === "grace"), locked = shops.filter((s) => shopState(s).state === "locked" && shopState(s).days < 0);
    const owedGrace = overdue.reduce((a, s) => a + owedAmount(s), 0), owedLocked = locked.reduce((a, s) => a + owedAmount(s), 0);
    const extraDevices = paying.reduce((a, s) => a + (s.extra_devices ?? 0), 0);
    const freeMonths = rent.filter((r) => r.kind === "referral");
    const byId = new Map(shops.map((s) => [s.id, s]));
    const freeValue = freeMonths.reduce((a, r) => a + (byId.get(r.shop_id)?.monthly_fee ?? 0) * r.months, 0);
    const now = new Date();
    const months = Array.from({ length: 12 }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      return { key, label: d.toLocaleDateString("en-GB", { month: "short" }), value: cash.filter((r) => r.created_at.startsWith(key)).reduce((a, r) => a + r.amount, 0), current: key === month };
    });
    const last3 = months.slice(8, 11).reduce((a, x) => a + x.value, 0) / 3;
    const in30 = toISODate(new Date(Date.now() + 30 * 864e5));
    const coming = shops.filter((s) => s.status === "active" && s.paid_until >= today && s.paid_until <= in30).sort((a, b) => a.paid_until.localeCompare(b.paid_until));
    const plans = (Object.keys(PLANS) as PlanKey[]).map((k) => { const l = paying.filter((s) => s.plan === k); return { k, n: l.length, roll: l.reduce((a, s) => a + s.monthly_fee, 0) }; });
    return { expected, collected, overdue, locked, owedGrace, owedLocked, extraDevices, freeMonths, freeValue, months, last3, coming, plans, year: months.reduce((a, x) => a + x.value, 0) };
  }, [shops, rent, month, today]);
  const pct = m.expected ? Math.min(100, Math.round((m.collected / m.expected) * 100)) : 0;
  const shopName = new Map(shops.map((s) => [s.id, s]));

  const downloadPayments = () => {
    const rows = [...rent].sort((a, b) => a.created_at.localeCompare(b.created_at)).map((r) => {
      const s = shopName.get(r.shop_id);
      return { date: r.created_at.slice(0, 10), shop: s?.name ?? "", code: s?.code ?? "", area: s?.area ?? "", type: r.kind === "referral" ? "Free month (referral)" : "Cash rent", months: r.months, from: r.period_start, to: r.period_end, amount_ghs: r.amount.toFixed(2), received_by: r.received_by, note: r.note ?? "" };
    });
    saveCsv(`taadipos-rent-payments-${today}.csv`, toCsv(rows, ["date", "shop", "code", "area", "type", "months", "from", "to", "amount_ghs", "received_by", "note"]));
  };
  const downloadShops = () => {
    const rows = shops.map((s) => {
      const st = shopState(s);
      return { shop: s.name, code: s.code, area: s.area ?? "", owner: s.owner_name ?? "", phone: s.phone ?? "", plan: PLANS[s.plan]?.name ?? s.plan, monthly_fee_ghs: s.monthly_fee.toFixed(2), extra_devices: s.extra_devices ?? 0, paid_until: s.paid_until, status: stateBadge[st.state].label, days_left: st.days, owed_now_ghs: st.days < 0 ? owedAmount(s).toFixed(2) : "0.00", referred_by: (s.referred_by && shopName.get(s.referred_by)?.name) || "" };
    });
    saveCsv(`taadipos-shops-balances-${today}.csv`, toCsv(rows, ["shop", "code", "area", "owner", "phone", "plan", "monthly_fee_ghs", "extra_devices", "paid_until", "status", "days_left", "owed_now_ghs", "referred_by"]));
  };

  return (
    <div data-tab="income" className="mt-4 space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Expected this month" value={cedi(m.expected)} sub={`${shops.filter((s) => s.status === "active").length} paying shops`} icon={<Wallet className="size-5" />} tone="navy" />
        <Stat label="Collected this month" value={cedi(m.collected)} sub={`${pct}% of expected`} icon={<Banknote className="size-5" />} tone="gold" />
        <Stat label="Owed to you now" value={cedi(m.owedGrace + m.owedLocked)} sub={`${m.overdue.length} overdue · ${m.locked.length} locked`} icon={<TrendingDown className="size-5" />} tone="coral" />
        <Stat label="Extra devices" value={`${cedi(m.extraDevices * EXTRA_DEVICE_FEE)}/mo`} sub={`${m.extraDevices} device${m.extraDevices === 1 ? "" : "s"} × GH₵${EXTRA_DEVICE_FEE}`} icon={<Smartphone className="size-5" />} />
      </div>

      <div className="card p-5">
        <div className="flex items-center justify-between text-sm"><b>This month's collection</b><span className="tabular text-navy-500">{cedi(m.collected)} of {cedi(m.expected)}</span></div>
        <div className="mt-2 h-3 overflow-hidden rounded-full bg-navy-50"><div className="h-full rounded-full bg-gradient-to-r from-sea-500 to-sea-400" style={{ width: `${pct}%` }} /></div>
        <p className="mt-2 text-xs text-navy-400">{m.expected > m.collected ? `${cedi(m.expected - m.collected)} still to collect this month.` : "Fully collected. Well done!"}</p>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="card p-5 lg:col-span-2">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
            <b>Rent collected, last 12 months</b>
            <span className="text-xs text-navy-400">12 months: <b className="text-navy-700">{cedi(m.year)}</b> · 3-month average: <b className="text-navy-700">{cedi(m.last3)}</b></span>
          </div>
          <BarChart data={m.months} />
        </div>
        <div className="card p-5">
          <b>By plan</b>
          <ul className="mt-3 space-y-2 text-sm">
            {m.plans.map((p) => <li key={p.k} className="flex items-center justify-between rounded-xl bg-navy-50/60 px-3 py-2"><span><b>{PLANS[p.k].name}</b> <span className="text-navy-400">· {p.n} shop{p.n === 1 ? "" : "s"}</span></span><span className="font-bold tabular">{cedi(p.roll)}</span></li>)}
          </ul>
          <div className="mt-4 flex items-start gap-2 rounded-xl bg-gold-50 p-3 text-xs text-gold-700"><Gift className="size-4 shrink-0" /><span>{m.freeMonths.length} free month{m.freeMonths.length === 1 ? "" : "s"} given for referrals (worth {cedi(m.freeValue)}).</span></div>
          <div className="mt-4 grid gap-2">
            <Button variant="outline" size="sm" onClick={downloadPayments}><Download className="size-4" /> Rent payments (Excel)</Button>
            <Button variant="outline" size="sm" onClick={downloadShops}><Download className="size-4" /> Shops &amp; balances (Excel)</Button>
          </div>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4"><b className="flex items-center gap-2"><CalendarClock className="size-4 text-sea-600" /> Coming in, next 30 days</b><span className="font-bold tabular">{cedi(m.coming.reduce((a, s) => a + s.monthly_fee, 0))}</span></div>
        {m.coming.length === 0 ? <p className="px-5 pb-5 text-sm text-navy-400">No rent falls due in the next 30 days.</p> : (
          <ul className="divide-y divide-navy-50 border-t border-navy-50 text-sm">
            {m.coming.map((s) => <li key={s.id} className="flex items-center gap-3 px-5 py-2.5"><span className="w-24 shrink-0 text-navy-500">{fmtDate(s.paid_until)}</span><span className="min-w-0 flex-1 truncate font-semibold">{s.name} <span className="font-normal text-navy-400">· {s.area}</span></span><span className="font-bold tabular">{cedi(s.monthly_fee)}</span></li>)}
          </ul>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ 2. COLLECTION ROUND */

const SKIP_KEY = "taadi-admin-round-skip";
export function CollectTab({ shops, rent, onPay, onCount }: { shops: AdminShop[]; rent: AdminRent[]; onPay: (s: AdminShop) => void; onCount?: (n: number) => void }) {
  const [range, setRange] = useState<"today" | "week">("today");
  const today = todayISO();
  const [skip, setSkip] = useState<Record<string, string>>(() => { try { return JSON.parse(localStorage.getItem(SKIP_KEY) || "{}"); } catch { return {}; } });
  const setSkipFor = (id: string, on: boolean) => { const n = { ...skip }; if (on) n[id] = today; else delete n[id]; setSkip(n); localStorage.setItem(SKIP_KEY, JSON.stringify(n)); };

  const list = shops.filter((s) => { const d = shopState(s).days; return range === "today" ? d <= 0 : d <= 7; });
  useEffect(() => { onCount?.(shops.filter((s) => shopState(s).days <= 0).length); }, [shops, onCount]);
  const groups = useMemo(() => {
    const g = new Map<string, AdminShop[]>();
    for (const s of list) { const k = (s.area || "No area").trim(); g.set(k, [...(g.get(k) ?? []), s]); }
    return [...g.entries()].map(([area, l]) => ({ area, shops: l.sort((a, b) => Number(skip[a.id] === today) - Number(skip[b.id] === today) || a.paid_until.localeCompare(b.paid_until)), total: l.reduce((a, s) => a + owedAmount(s), 0) }))
      .sort((a, b) => b.shops.length - a.shops.length || b.total - a.total);
  }, [list, skip, today]);
  const total = list.reduce((a, s) => a + owedAmount(s), 0);
  const paidToday = rent.filter((r) => (r.kind ?? "rent") === "rent" && r.created_at.slice(0, 10) === today);
  const routeText = `TaadiPOS rent round, ${fmtDate(new Date())}\n` + groups.map((g) => `\n📍 ${g.area}\n` + g.shops.map((s) => `• ${s.name}, ${s.owner_name ?? ""} ${fmtPhone(s.phone)}: ${cedi(owedAmount(s))}`).join("\n")).join("\n") + `\n\nTotal: ${cedi(total)}`;

  return (
    <div data-tab="collect" className="mt-4">
      <div className="card flex flex-wrap items-center gap-4 p-5">
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold uppercase tracking-wider text-navy-400">{range === "today" ? "To collect today (due and overdue)" : "To collect this week"}</div>
          <div className="font-display text-3xl font-extrabold tabular">{cedi(total)}</div>
          <div className="text-sm text-navy-500">{list.length} shop{list.length === 1 ? "" : "s"} in {groups.length} area{groups.length === 1 ? "" : "s"} · collected today <b className="text-sea-700">{cedi(paidToday.reduce((a, r) => a + r.amount, 0))}</b> ({paidToday.length})</div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented value={range} onChange={setRange} options={[{ value: "today", label: "Today" }, { value: "week", label: "Next 7 days" }]} />
          {list.length > 0 && <a className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-navy-900 px-3 text-sm font-semibold text-white hover:bg-navy-800" target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent(routeText)}`} title="Send this list to yourself or a collector"><Send className="size-4" /> Send list</a>}
        </div>
      </div>

      {groups.length === 0 && <div className="card mt-4"><Empty icon={<CheckCircle2 className="size-7" />} title="Nothing to collect" text={range === "today" ? "No shop is due or overdue today. Check the next 7 days." : "No rent due in the next 7 days."} /></div>}

      {groups.map((g) => (
        <section key={g.area} className="mt-5">
          <div className="mb-2 flex items-center gap-2 px-1"><MapPin className="size-4 text-coral-500" /><h3 className="font-display text-lg font-bold">{g.area}</h3><span className="text-sm text-navy-400">· {g.shops.length} shop{g.shops.length === 1 ? "" : "s"} · {cedi(g.total)}</span></div>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {g.shops.map((s) => {
              const st = shopState(s), b = stateBadge[st.state], skipped = skip[s.id] === today, owed = owedAmount(s), mo = monthsOwed(s);
              return (
                <div key={s.id} data-round-shop={s.code} className={clsx("card p-4", skipped && "opacity-60")}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0"><div className="truncate font-bold">{s.name}</div><div className="text-xs text-navy-400">{s.owner_name} · {fmtPhone(s.phone)}</div></div>
                    <Badge tone={b.tone}>{b.label}</Badge>
                  </div>
                  <div className="mt-3 flex items-end justify-between gap-2">
                    <div><div className="font-display text-2xl font-extrabold tabular">{cedi(owed)}</div><div className="text-xs text-navy-500">{st.days < 0 ? `${-st.days} day${st.days === -1 ? "" : "s"} overdue${mo > 1 ? ` · ${mo} months` : ""}` : st.days === 0 ? "Due today" : `Due ${fmtDate(s.paid_until)}`}</div></div>
                    {skipped && <span className="text-xs font-semibold text-navy-400">Visited · not paid</span>}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <Button size="sm" onClick={() => onPay(s)}><Banknote className="size-4" /> Paid</Button>
                    {s.phone && <a href={`tel:${s.phone}`} className="grid size-8 place-items-center rounded-lg bg-navy-50 text-navy-600 hover:bg-navy-100" title="Call"><Phone className="size-4" /></a>}
                    <a href={wa(s.whatsapp || s.phone, `Hello ${first(s)}, this is TaadiPOS. I'm coming to ${s.name} to collect the rent of GH₵ ${owed}. Thank you!`)} target="_blank" rel="noreferrer" className="grid size-8 place-items-center rounded-lg bg-[#25D366]/10 text-[#128C7E] hover:bg-[#25D366]/20" title="WhatsApp: I'm on my way"><MessageCircle className="size-4" /></a>
                    <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${s.name} ${s.address ?? ""} ${s.area ?? ""} Takoradi`)}`} target="_blank" rel="noreferrer" className="grid size-8 place-items-center rounded-lg bg-navy-50 text-navy-600 hover:bg-navy-100" title="Find on map"><MapPin className="size-4" /></a>
                    <button onClick={() => setSkipFor(s.id, !skipped)} className="ml-auto inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-navy-500 hover:bg-navy-50">{skipped ? <><RotateCcw className="size-3.5" /> Undo</> : "Not today"}</button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ 3. UPGRADES  ·  6. REFERRALS */

interface Upgrade { shop: AdminShop; reasons: string[]; score: number; offer: string; next: PlanKey | null; device: boolean }
export function upgradeList(shops: AdminShop[], health: Map<string, HealthRow>, monthSales: Map<string, ShopSalesRow>): Upgrade[] {
  const now = new Date(), dom = now.getDate(), dim = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const out: Upgrade[] = [];
  for (const s of shops) {
    if (shopState(s).state === "locked") continue;
    const h = health.get(s.id), next = NEXT_PLAN[s.plan];
    const reasons: string[] = []; let score = 0, wantPlan = false, wantDevice = false;
    if (h?.denials_30d) { reasons.push(`Tried to add another device ${h.denials_30d} time${h.denials_30d === 1 ? "" : "s"} this month`); score += 3; wantDevice = true; }
    if (h && h.device_limit > 0 && h.devices_active >= h.device_limit) { reasons.push(`Using all ${h.devices_active} of ${h.device_limit} device${h.device_limit === 1 ? "" : "s"}`); score += 2; wantDevice = true; }
    if (h && h.staff_active >= h.staff_limit) { reasons.push(`All ${h.staff_limit} staff places used`); score += 2; wantPlan = true; }
    const rev = monthSales.get(s.id)?.revenue ?? 0, proj = (rev / Math.max(1, dom)) * dim;
    if ((s.plan === "starter" && proj >= 10000) || (s.plan === "standard" && proj >= 45000)) { reasons.push(`Selling about ${cedi(Math.round(proj / 100) * 100)} this month`); score += 2; wantPlan = true; }
    if (!reasons.length) continue;
    const useNext = !!next && (wantPlan || (wantDevice && s.plan === "starter"));
    const offer = useNext && next
      ? `${PLANS[next].name}: ${PLANS[next].tills} devices, ${PLANS[next].staff} staff for GH₵${PLANS[next].fee}/month (now GH₵${s.monthly_fee})`
      : `1 more device for GH₵${EXTRA_DEVICE_FEE}/month (new total GH₵${s.monthly_fee + EXTRA_DEVICE_FEE})`;
    out.push({ shop: s, reasons, score, offer, next: useNext ? next : null, device: !useNext });
  }
  return out.sort((a, b) => b.score - a.score);
}

export function GrowTab({ shops, rent, health, healthErr, monthSales, onManage }: { shops: AdminShop[]; rent: AdminRent[]; health: Map<string, HealthRow>; healthErr: string; monthSales: Map<string, ShopSalesRow>; onManage: (s: AdminShop) => void }) {
  const ups = useMemo(() => upgradeList(shops, health, monthSales), [shops, health, monthSales]);
  const byId = new Map(shops.map((s) => [s.id, s]));
  const referrers = useMemo(() => {
    const m = new Map<string, { shop: AdminShop; brought: AdminShop[] }>();
    for (const s of shops) if (s.referred_by && byId.get(s.referred_by)) { const r = m.get(s.referred_by) ?? { shop: byId.get(s.referred_by)!, brought: [] }; r.brought.push(s); m.set(s.referred_by, r); }
    return [...m.values()].sort((a, b) => b.brought.length - a.brought.length);
  }, [shops]); // eslint-disable-line react-hooks/exhaustive-deps
  const freeBy = (id: string) => rent.filter((r) => r.kind === "referral" && r.shop_id === id).length;

  return (
    <div data-tab="grow" className="mt-4 grid gap-4 lg:grid-cols-5">
      <div className="lg:col-span-3">
        <h3 className="mb-2 flex items-center gap-2 px-1 font-display text-lg font-bold"><ArrowUpCircle className="size-5 text-sea-600" /> Ready to upgrade <span className="text-sm font-normal text-navy-400">· {ups.length}</span></h3>
        {healthErr && <p className="mb-3 rounded-xl bg-gold-50 p-3 text-xs text-gold-700">Device &amp; staff numbers aren't available: {healthErr}</p>}
        {ups.length === 0 ? <div className="card"><Empty icon={<ArrowUpCircle className="size-7" />} title="No upgrades right now" text="Shops appear here when they use all their devices or staff places, or sell a lot on a small plan." /></div> : (
          <div className="space-y-3">
            {ups.map((u) => (
              <div key={u.shop.id} data-upgrade={u.shop.code} className="card p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0"><div className="truncate font-bold">{u.shop.name}</div><div className="text-xs text-navy-400">{PLANS[u.shop.plan].name} · {cedi(u.shop.monthly_fee)}/mo · {u.shop.area}</div></div>
                  <Badge tone={u.score >= 4 ? "coral" : "gold"}>{u.next ? `→ ${PLANS[u.next].name}` : "+1 device"}</Badge>
                </div>
                <ul className="mt-2 space-y-0.5 text-sm text-navy-600">{u.reasons.map((r) => <li key={r}>• {r}</li>)}</ul>
                <p className="mt-2 rounded-lg bg-sea-50 px-3 py-2 text-xs font-semibold text-sea-800">Offer: {u.offer}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <WaButton small label="Send offer" href={wa(u.shop.whatsapp || u.shop.phone, `Hello ${first(u.shop)}! 👋 ${u.shop.name} is growing well. ${u.reasons[0]}. TaadiPOS can give you more room: ${u.offer}. Shall I set it up for you today?`)} />
                  <Button size="sm" variant="ghost" onClick={() => onManage(u.shop)}><Settings2 className="size-4" /> Change plan / devices</Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="lg:col-span-2">
        <h3 className="mb-2 flex items-center gap-2 px-1 font-display text-lg font-bold"><Gift className="size-5 text-gold-500" /> Referrals</h3>
        <div className="card p-4 text-sm">
          <p className="text-navy-600">When you add a shop, pick <b>Referred by</b>. The first time the new shop pays rent, the shop that brought it gets <b>1 month free</b> automatically.</p>
          {referrers.length === 0 ? <p className="mt-3 rounded-xl bg-navy-50/60 p-3 text-xs text-navy-500">No referrals yet. Post the "Bring a shop" message in News to start.</p> : (
            <ul className="mt-3 divide-y divide-navy-50">
              {referrers.map((r) => (
                <li key={r.shop.id} data-referrer={r.shop.code} className="py-2.5">
                  <div className="flex items-center justify-between gap-2"><b className="truncate">{r.shop.name}</b><span className="shrink-0 text-xs font-semibold text-gold-600">🎁 {freeBy(r.shop.id)} free month{freeBy(r.shop.id) === 1 ? "" : "s"}</span></div>
                  <ul className="mt-1 space-y-0.5 text-xs text-navy-500">
                    {r.brought.map((b) => <li key={b.id} className="flex items-center gap-1.5">{b.referral_rewarded_at ? <CheckCircle2 className="size-3.5 text-sea-600" /> : <CalendarClock className="size-3.5 text-gold-500" />}{b.name}<span className="text-navy-400">· {b.referral_rewarded_at ? "rewarded" : "free month when they first pay"}</span></li>)}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ 4. SHOP HEALTH */

type AlertKind = "sales" | "devices" | "update" | "setup";
interface HealthAlert { shop: AdminShop; kind: AlertKind; level: 3 | 2 | 1; title: string; detail: string; msg: string }

export function healthAlerts(shops: AdminShop[], health: Map<string, HealthRow>, sales: Map<string, ShopSalesRow>, logins: Map<string, { must_change_password: boolean }>): HealthAlert[] {
  const now = Date.now();
  // A device is "old" when it missed a version that has been out for 2+ days (time to pick it up).
  // Known versions = this admin copy (the newest deploy) + whatever devices report.
  const versions = [APP_BUILD, ...[...health.values()].flatMap((h) => h.devices.map((d) => d.app_version))].filter((v): v is string => !!v && !Number.isNaN(buildTime(v)));
  const settled = versions.filter((v) => now - buildTime(v) > 2 * 864e5).sort().pop() ?? null;
  const out: HealthAlert[] = [];
  for (const s of shops) {
    if (shopState(s).state === "locked") continue;
    const age = (now - new Date(s.created_at).getTime()) / 864e5, h = health.get(s.id), name = first(s);
    if (sales.size) {
      const last = sales.get(s.id)?.last_sale_at ?? null, a = ago(last);
      if (!last && age >= 3) out.push({ shop: s, kind: "sales", level: 3, title: "Has never made a sale", detail: `Shop added ${Math.floor(age)} days ago. They may need help to start.`, msg: `Hello ${name}, this is TaadiPOS. I see ${s.name} hasn't made a sale on TaadiPOS yet. Can I pass by and help you set up your products? It takes about 30 minutes.` });
      else if (last && a.days >= 3) out.push({ shop: s, kind: "sales", level: a.days >= 7 ? 3 : 2, title: `No sales for ${Math.floor(a.days)} days`, detail: `Last sale ${a.text}. Closed, travelling, or selling without the app?`, msg: `Hello ${name}, this is TaadiPOS. I noticed no sales from ${s.name} for ${Math.floor(a.days)} days. Is everything OK? If the till has a problem I can come and fix it.` });
    }
    if (h) {
      const seen = Math.max(0, ...h.devices.map((d) => new Date(d.last_seen).getTime()));
      if (h.devices_active === 0 && age >= 2) out.push({ shop: s, kind: "setup", level: 2, title: "No device signed in", detail: "Nobody has opened TaadiPOS with this shop's login in the last 30 days.", msg: `Hello ${name}, this is TaadiPOS. Your shop login hasn't been used yet. Shall I come and set it up on your phone?` });
      else if (h.devices_active > 0 && seen && (now - seen) / 864e5 >= 2) { const d = Math.floor((now - seen) / 864e5); out.push({ shop: s, kind: "devices", level: d >= 4 ? 3 : 2, title: `No device online for ${d} days`, detail: "Sales made offline aren't reaching the cloud. No data bundle, or the phone is off?", msg: `Hello ${name}, this is TaadiPOS. Your till hasn't connected to the internet for ${d} days, so your sales aren't backed up. Please turn on data or Wi-Fi for 2 minutes so everything uploads.` }); }
      if (settled) {
        const old = h.devices.filter((d) => !d.app_version || d.app_version < settled);
        if (old.length) out.push({ shop: s, kind: "update", level: 1, title: `${old.length} device${old.length === 1 ? "" : "s"} on an old version`, detail: old.map((d) => `${d.label || "Device"} (${d.app_version ? d.app_version.slice(0, 10) : "very old"})`).join(", "), msg: `Hello ${name}, TaadiPOS has a new update for ${s.name}. To get it: open TaadiPOS with internet on, wait 1 minute, close the app completely, then open it again. Thank you!` });
      }
    }
    if (logins.get(s.id)?.must_change_password && age >= 2) out.push({ shop: s, kind: "setup", level: 1, title: "Owner hasn't set their own password", detail: "They're still on the one-time password you gave them.", msg: `Hello ${name}, this is TaadiPOS. Please sign in to ${s.name} and choose your own password, so only you can open your shop. Call me if you need help.` });
  }
  return out.sort((a, b) => b.level - a.level || a.shop.name.localeCompare(b.shop.name));
}

export function HealthTab({ alerts, shops, healthErr, onManage }: { alerts: HealthAlert[]; shops: AdminShop[]; healthErr: string; onManage: (s: AdminShop) => void }) {
  const [f, setF] = useState<"all" | AlertKind>("all");
  const list = alerts.filter((a) => f === "all" || a.kind === f || (f === "devices" && a.kind === "setup"));
  const okShops = shops.filter((s) => shopState(s).state !== "locked" && !alerts.some((a) => a.shop.id === s.id)).length;
  return (
    <div data-tab="health" className="mt-4">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented value={f} onChange={setF} options={[{ value: "all", label: `All (${alerts.length})` }, { value: "sales", label: "Sales" }, { value: "devices", label: "Devices" }, { value: "update", label: "Updates" }]} />
        <span className="text-sm text-navy-500"><CheckCircle2 className="mr-1 inline size-4 text-sea-600" />{okShops} shop{okShops === 1 ? "" : "s"} look fine</span>
      </div>
      {healthErr && <p className="mt-3 rounded-xl bg-gold-50 p-3 text-xs text-gold-700">Device checks aren't available: {healthErr}</p>}
      {list.length === 0 ? <div className="card mt-4"><Empty icon={<HeartPulse className="size-7" />} title="All healthy" text="No shop needs attention right now." /></div> : (
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          {list.map((a, i) => {
            const Icon = { sales: TrendingDown, devices: WifiOff, update: Sparkles, setup: Users }[a.kind];
            return (
              <div key={`${a.shop.id}-${a.kind}-${i}`} data-alert={a.kind} className={clsx("card flex gap-3 p-4", a.level === 3 && "ring-1 ring-coral-200")}>
                <span className={clsx("grid size-10 shrink-0 place-items-center rounded-xl", a.level === 3 ? "bg-coral-50 text-coral-600" : a.level === 2 ? "bg-gold-50 text-gold-600" : "bg-navy-50 text-navy-500")}><Icon className="size-5" /></span>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-navy-400">{a.shop.name} · {a.shop.area}</div>
                  <div className="font-bold">{a.title}</div>
                  <p className="text-sm text-navy-500">{a.detail}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <WaButton small href={wa(a.shop.whatsapp || a.shop.phone, a.msg)} />
                    {a.shop.phone && <a href={`tel:${a.shop.phone}`} className="inline-flex h-8 items-center gap-1 rounded-lg bg-navy-50 px-2.5 text-xs font-semibold text-navy-600 hover:bg-navy-100"><Phone className="size-3.5" /> Call</a>}
                    <Button size="sm" variant="ghost" onClick={() => onManage(a.shop)}><Settings2 className="size-4" /> Manage</Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ 5. ANNOUNCEMENTS */

const TEMPLATES: { label: string; a: Pick<NewAnnouncement, "title" | "body" | "tone"> }[] = [
  { label: "Bring a shop", a: { title: "Bring a shop, get a month free 🎁", body: "Tell another shop owner about TaadiPOS. When they pay their first rent, your next month is free.", tone: "new" } },
  { label: "New feature", a: { title: "New in TaadiPOS ✨", body: "", tone: "new" } },
  { label: "Rent reminder", a: { title: "Rent reminder", body: "TaadiPOS rent for this month is due. I'll pass by to collect. Thank you!", tone: "info" } },
  { label: "Update tonight", a: { title: "Short update tonight", body: "TaadiPOS updates tonight after 10pm. Keep selling as normal: sales are saved and upload by themselves.", tone: "warning" } },
  { label: "Holiday", a: { title: "Happy holidays from TaadiPOS 🎉", body: "Thank you for selling with us this year. Call or WhatsApp us any time.", tone: "info" } },
];
const toneStyle: Record<AnnTone, string> = { info: "bg-sea-50 text-sea-900 ring-sea-200", new: "bg-gold-50 text-navy-900 ring-gold-200", warning: "bg-coral-50 text-coral-800 ring-coral-200" };
const targetLabel = (a: Pick<Announcement, "target" | "shop_id">, shops: Map<string, AdminShop>) =>
  a.target === "all" ? "All shops" : a.target === "shop" ? (a.shop_id && shops.get(a.shop_id)?.name) || "One shop" : `${PLANS[a.target as PlanKey]?.name} shops`;

export function NewsTab({ api, shops }: { api: GrowthApi; shops: AdminShop[] }) {
  const toast = useToast();
  const blank: NewAnnouncement = { title: "", body: "", tone: "info", target: "all", shop_id: null, ends_at: null };
  const [f, setF] = useState<NewAnnouncement>(blank);
  const [days, setDays] = useState("7");
  const [list, setList] = useState<Announcement[] | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => { void api.announcements().then(setList).catch((e: Error) => { setList([]); toast(e.message, "error"); }); };
  useEffect(load, [api]); // eslint-disable-line react-hooks/exhaustive-deps
  const byId = new Map(shops.map((s) => [s.id, s]));
  const reach = f.target === "all" ? shops.length : f.target === "shop" ? (f.shop_id ? 1 : 0) : shops.filter((s) => s.plan === f.target).length;

  const post = async () => {
    if (!f.title.trim()) return toast("Write a title", "error");
    if (f.target === "shop" && !f.shop_id) return toast("Pick the shop", "error");
    setBusy(true);
    try {
      await api.postAnnouncement({ ...f, title: f.title.trim().slice(0, 80), body: f.body.trim().slice(0, 500), ends_at: days === "0" ? null : new Date(Date.now() + Number(days) * 864e5).toISOString() });
      toast(`Posted to ${reach} shop${reach === 1 ? "" : "s"}`); setF(blank); load();
    } catch (e) { toast((e as Error).message, "error"); } finally { setBusy(false); }
  };

  return (
    <div data-tab="news" className="mt-4 grid gap-4 lg:grid-cols-5">
      <div className="card p-5 lg:col-span-3">
        <b className="flex items-center gap-2"><Megaphone className="size-5 text-sea-600" /> New message to shops</b>
        <p className="mt-1 text-xs text-navy-500">Shows as a banner at the top of the shop's app (till and owner panel). Works offline once received.</p>
        <div className="mt-3 flex flex-wrap gap-1.5">{TEMPLATES.map((t) => <button key={t.label} onClick={() => setF({ ...f, ...t.a })} className="rounded-full bg-navy-50 px-3 py-1 text-xs font-semibold text-navy-600 hover:bg-navy-100">{t.label}</button>)}</div>
        <div className="mt-4 space-y-3">
          <Field label="Title" value={f.title} maxLength={80} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. New: expiry date alerts" />
          <label className="block"><span className="label">Message (optional)</span>
            <textarea className="input min-h-[84px]" maxLength={500} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} placeholder="Keep it short. Shops read it on a small phone." /></label>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block"><span className="label">Send to</span>
              <select className="input" value={f.target} onChange={(e) => setF({ ...f, target: e.target.value as AnnTarget })}>
                <option value="all">All shops</option><option value="starter">Starter shops</option><option value="standard">Standard shops</option><option value="supermarket">Supermarket shops</option><option value="shop">One shop…</option>
              </select></label>
            <label className="block"><span className="label">Style</span>
              <select className="input" value={f.tone} onChange={(e) => setF({ ...f, tone: e.target.value as AnnTone })}><option value="info">Normal</option><option value="new">Good news</option><option value="warning">Important</option></select></label>
            <label className="block"><span className="label">Show for</span>
              <select className="input" value={days} onChange={(e) => setDays(e.target.value)}><option value="1">1 day</option><option value="3">3 days</option><option value="7">1 week</option><option value="30">1 month</option><option value="0">Until I end it</option></select></label>
          </div>
          {f.target === "shop" && (
            <label className="block"><span className="label">Which shop?</span>
              <select className="input" value={f.shop_id ?? ""} onChange={(e) => setF({ ...f, shop_id: e.target.value || null })}><option value="">Pick a shop…</option>{shops.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.code}</option>)}</select></label>
          )}
        </div>
        {f.title && (
          <div className="mt-4"><span className="label">Preview</span>
            <div className={clsx("flex items-start gap-2 rounded-xl px-4 py-2 text-sm ring-1 ring-inset", toneStyle[f.tone])}><Megaphone className="mt-0.5 size-4 shrink-0" /><span><b>{f.title}</b>{f.body && <span className="ml-1.5 opacity-80">{f.body}</span>}</span></div>
          </div>
        )}
        <Button className="mt-4 w-full" loading={busy} onClick={post}><Send className="size-4" /> Post to {reach} shop{reach === 1 ? "" : "s"}</Button>
      </div>

      <div className="lg:col-span-2">
        <h3 className="mb-2 px-1 font-display text-lg font-bold">Messages</h3>
        <div className="card divide-y divide-navy-50">
          {list === null ? <p className="p-4 text-sm text-navy-400">Loading…</p> : list.length === 0 ? <Empty icon={<Megaphone className="size-7" />} title="No messages yet" /> : list.map((a) => {
            const live = isLive(a);
            return (
              <div key={a.id} data-ann={live ? "live" : "ended"} className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0"><div className={clsx("font-semibold", !live && "text-navy-400")}>{a.title}</div>{a.body && <p className="line-clamp-2 text-xs text-navy-500">{a.body}</p>}</div>
                  <Badge tone={live ? "green" : "slate"}>{live ? "Live" : "Ended"}</Badge>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2 text-[11px] text-navy-400">
                  <span>{targetLabel(a, byId)}</span><span>· {fmtDate(a.created_at)}</span>{a.ends_at && <span>· {live ? "ends" : "ended"} {fmtDate(a.ends_at)}</span>}
                  <span className="ml-auto flex gap-1">
                    {live && <button className="rounded px-1.5 py-0.5 font-semibold text-navy-600 hover:bg-navy-50" onClick={async () => { await api.endAnnouncement(a.id); load(); toast("Message ended"); }}>End now</button>}
                    <button className="rounded p-1 text-coral-600 hover:bg-coral-50" title="Delete" onClick={async () => { if (confirm("Delete this message?")) { await api.deleteAnnouncement(a.id); load(); } }}><Trash2 className="size-3.5" /></button>
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
