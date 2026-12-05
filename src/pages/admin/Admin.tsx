import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import clsx from "clsx";
import { AlertTriangle, ArrowUpCircle, Banknote, Building2, FileSignature, Gift, HeartPulse, Megaphone, Route, Settings2, ShieldAlert, TrendingUp, CalendarClock, KeyRound, LogOut, MessageCircle, PauseCircle, PlayCircle, Plus, Printer, Search, ShieldCheck, Store, Users, Wallet, PieChart } from "lucide-react";
import { CLOUD_CONFIGURED, EXTRA_DEVICE_FEE, PLANS, SUPABASE_ANON_KEY, SUPABASE_URL, type PlanKey } from "../../lib/config";
import { db, type AdminRent, type AdminShop, type Lead } from "../../db/db";
import { seedAdminDemo } from "../../db/seed";
import { addDays, cedi, fmtDate, fmtPhone, toISODate, todayISO } from "../../lib/format";
import { uuid } from "../../lib/id";
import { UpdateBanner } from "../../components/AppShell";
import { Badge, Button, Empty, Field, Logo, Modal, Segmented, Stat, ToastProvider, useToast } from "../../components/ui";
import { SalesTab, ago, demoSalesApi, periodRange, type SalesApi, type ShopSalesRow } from "./AdminSales";
import { DeleteShopSection, HandoverModal, ResetPasswordModal, printAgreement, type Handover } from "./AdminOwnerAccess";
import { SecondStepForm, TwoStepModal, needsSecondStep } from "./AdminSecurity";
import { CollectTab, GrowTab, HealthTab, IncomeTab, NewsTab, ReceiptShareModal, addMonths, cloudGrowthApi, demoGrowthApi, healthAlerts, printRentReceipt, shopState, stateBadge, upgradeList, type GrowthApi, type HealthRow, type RentReceipt } from "./AdminGrowth";

/** Separate auth storage so your admin login never mixes with a shop till on the same browser. */
const adminSb: SupabaseClient | null = CLOUD_CONFIGURED
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { storageKey: "taadipos-admin-auth", persistSession: true } })
  : null;

type Source = "cloud" | "demo";
interface Api extends SalesApi, GrowthApi {
  shops(): Promise<AdminShop[]>;
  rent(): Promise<AdminRent[]>;
  leads(): Promise<Lead[]>;
  recordRent(shop: AdminShop, amount: number, months: number, by: string, note: string): Promise<void>;
  setStatus(shop: AdminShop, status: AdminShop["status"]): Promise<void>;
  updateShop(shop: AdminShop, patch: Partial<AdminShop>): Promise<void>;
  createShop(input: NewShopInput): Promise<Creds>;
  resetPassword(shop: AdminShop): Promise<Creds>;
  deleteShop(shop: AdminShop, confirmCode: string): Promise<void>;
  loginStatus(): Promise<Map<string, LoginStatus>>;
  setLead(id: string, status: Lead["status"]): Promise<void>;
  devices(shop: AdminShop): Promise<AdminDevice[]>;
  removeDevice(shop: AdminShop, installId: string): Promise<void>;
}
interface NewShopInput { name: string; code: string; area: string; owner_name: string; phone: string; plan: PlanKey; monthly_fee: number; trial_days: number; email: string; referred_by: string | null }
interface Creds { email: string; temp_password: string }
interface AdminDevice { install_id: string; code: string | null; label: string; first_seen: string; last_seen: string; removed_at: string | null; removed_by: string | null }
interface LoginStatus { email: string; must_change_password: boolean; last_sign_in_at: string | null }

/** Demo only: a fake temporary password in the same style the server makes. */
const demoTemp = () => `Mango-${1000 + Math.floor(Math.random() * 9000)}-Kente`;

const demoApi: Api = {
  ...demoSalesApi(() => db.adminShops.toArray()),
  ...demoGrowthApi(() => db.adminShops.toArray()),
  shops: () => db.adminShops.orderBy("name").toArray(),
  rent: () => db.adminRent.orderBy("created_at").reverse().toArray(),
  leads: () => db.leads.orderBy("created_at").reverse().toArray(),
  async recordRent(shop, amount, months, by, note) {
    const start = shop.paid_until > todayISO() ? shop.paid_until : todayISO();
    const end = addMonths(start, months);
    await db.adminRent.add({ id: uuid(), shop_id: shop.id, amount, months, period_start: start, period_end: end, received_by: by, note, created_at: new Date().toISOString(), kind: "rent" });
    await db.adminShops.update(shop.id, { paid_until: end, status: "active" });
    // Same rule as the server (migration 0009): first rent of a referred shop → 1 free month for the referrer
    const me = await db.adminShops.get(shop.id), ref = me?.referred_by && !me.referral_rewarded_at ? await db.adminShops.get(me.referred_by) : undefined;
    if (me && ref) {
      const rs = ref.paid_until > todayISO() ? ref.paid_until : todayISO(), re = addMonths(rs, 1);
      await db.adminShops.update(me.id, { referral_rewarded_at: new Date().toISOString() });
      await db.adminRent.add({ id: uuid(), shop_id: ref.id, amount: 0, months: 1, period_start: rs, period_end: re, received_by: "Referral", note: `Free month for bringing ${me.name} to TaadiPOS`, created_at: new Date().toISOString(), kind: "referral" });
      await db.adminShops.update(ref.id, { paid_until: re });
    }
  },
  async setStatus(shop, status) { await db.adminShops.update(shop.id, { status }); },
  async updateShop(shop, patch) { await db.adminShops.update(shop.id, patch); },
  async createShop(i) {
    await db.adminShops.add({ id: uuid(), name: i.name, code: i.code, area: i.area, owner_name: i.owner_name, phone: i.phone, plan: i.plan, monthly_fee: i.monthly_fee,
      paid_until: toISODate(addDays(new Date(), i.trial_days)), grace_days: 3, status: "active", receipt_width: 58, created_at: new Date().toISOString(), referred_by: i.referred_by });
    return { email: i.email || `${i.code.toLowerCase()}@taadipos.com`, temp_password: demoTemp() };
  },
  async resetPassword(shop) { return { email: `${shop.code.toLowerCase()}@taadipos.com`, temp_password: demoTemp() }; },
  async deleteShop(shop, code) {
    if (code !== shop.code) throw new Error(`Type the shop code ${shop.code} to confirm`);
    await db.adminShops.delete(shop.id);
    await db.adminRent.where("shop_id").equals(shop.id).delete();
  },
  async loginStatus() { return new Map(); },
  async setLead(id, status) { await db.leads.update(id, { status }); },
  async devices() {
    const t = Date.now();
    return [
      { install_id: "demo-1", code: "K7", label: "Front counter · Chrome", first_seen: new Date(t - 40 * 864e5).toISOString(), last_seen: new Date(t - 600e3).toISOString(), removed_at: null, removed_by: null },
      { install_id: "demo-2", code: "P3", label: "Android phone · Chrome", first_seen: new Date(t - 12 * 864e5).toISOString(), last_seen: new Date(t - 3 * 3600e3).toISOString(), removed_at: null, removed_by: null },
    ];
  },
  async removeDevice() { /* demo */ },
};

const cloudApi = (sb: SupabaseClient): Api => {
  const ok = <T,>(r: { data: T; error: { message: string } | null }) => { if (r.error) throw new Error(r.error.message); return r.data; };
  /** Calls our Cloudflare Worker with the admin's own login token. */
  const post = async <T = unknown,>(url: string, body: unknown): Promise<T> => {
    const { data } = await sb.auth.getSession();
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${data.session?.access_token}` }, body: JSON.stringify(body) });
    const j = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) throw new Error(j.error || `Server error ${res.status}. Is the Cloudflare Worker deployed?`);
    return j;
  };
  return {
    ...cloudGrowthApi(sb),
    shops: async () => (ok(await sb.from("shops").select("*").order("name")) as AdminShop[]).map((s) => ({ ...s, monthly_fee: Number(s.monthly_fee) })),
    rent: async () => (ok(await sb.from("rent_payments").select("*").order("created_at", { ascending: false }).limit(3000)) as AdminRent[]).map((r) => ({ ...r, amount: Number(r.amount) })),
    leads: async () => ok(await sb.from("leads").select("*").order("created_at", { ascending: false }).limit(200)) as Lead[],
    async recordRent(shop, amount, months, by, note) { ok(await sb.rpc("admin_record_rent", { p_shop: shop.id, p_amount: amount, p_months: months, p_received_by: by, p_note: note })); },
    async setStatus(shop, status) { ok(await sb.from("shops").update({ status }).eq("id", shop.id)); },
    async updateShop(shop, patch) { ok(await sb.from("shops").update(patch).eq("id", shop.id)); },
    async createShop(input) { return post<Creds>("/api/admin/create-shop", input); },
    async resetPassword(shop) { return post<Creds>("/api/admin/reset-password", { shop_id: shop.id }); },
    async deleteShop(shop, confirm_code) { await post("/api/admin/delete-shop", { shop_id: shop.id, confirm_code }); },
    async loginStatus() {
      const { data, error } = await sb.rpc("admin_login_status");
      if (error) return new Map();
      return new Map(((data ?? []) as (LoginStatus & { shop_id: string })[]).map((r) => [r.shop_id, r]));
    },
    async setLead(id, status) { ok(await sb.from("leads").update({ status }).eq("id", id)); },
    async devices(shop) {
      const { data, error } = await sb.from("shop_devices").select("install_id,code,label,first_seen,last_seen,removed_at,removed_by").eq("shop_id", shop.id).order("last_seen", { ascending: false }).limit(50);
      if (error) return [];
      return data as AdminDevice[];
    },
    async removeDevice(shop, installId) { ok(await sb.rpc("admin_remove_device", { p_shop: shop.id, p_install: installId })); },
    async salesOverview(from, to) {
      const { data, error } = await sb.rpc("admin_sales_overview", { p_from: from, p_to: to });
      if (error) throw new Error(error.message);
      return ((data ?? []) as ShopSalesRow[]).map((r) => ({ ...r, sales_count: Number(r.sales_count), revenue: Number(r.revenue), cash: Number(r.cash), momo: Number(r.momo), voided_count: Number(r.voided_count), voided_total: Number(r.voided_total), profit: Number(r.profit), items_sold: Number(r.items_sold) }));
    },
    async shopSales(shopId, from, to) {
      const { data, error } = await sb.rpc("admin_shop_sales", { p_shop: shopId, p_from: from, p_to: to });
      if (error) throw new Error(error.message);
      return data;
    },
  };
};

let _cloud: Api | null = null;
const cloudApiMemo = () => (_cloud ??= cloudApi(adminSb!));

export default function AdminPage() {
  return <ToastProvider><Admin /></ToastProvider>;
}

function Admin() {
  const [source, setSource] = useState<Source | null>(null);
  const [checking, setChecking] = useState(true);
  useEffect(() => {
    (async () => {
      if (adminSb) {
        const { data } = await adminSb.auth.getSession();
        if (data.session) {
          if (!(await needsSecondStep(adminSb))) {
            const { data: a } = await adminSb.from("platform_admins").select("user_id").eq("user_id", data.session.user.id).maybeSingle();
            if (a) setSource("cloud");
          }
        }
      }
      setChecking(false);
    })();
  }, []);
  if (checking) return <div className="bg-ocean grid min-h-dvh place-items-center"><Logo light /></div>;
  if (!source) return <AdminLogin onCloud={() => setSource("cloud")} onDemo={async () => { await seedAdminDemo(); setSource("demo"); }} />;
  return <Dashboard source={source} api={source === "cloud" ? cloudApiMemo() : demoApi} onExit={async () => { if (source === "cloud") await adminSb!.auth.signOut(); setSource(null); }} />;
}

/** Slow down password guessing on this device (Supabase also limits sign-ins on the server). */
const LK = "taadipos-admin-fails";
const loginWait = () => { const f = JSON.parse(localStorage.getItem(LK) || '{"n":0,"t":0}') as { n: number; t: number }; if (f.n < 5) return 0; const until = f.t + Math.min(15 * 60, 30 * 2 ** (f.n - 5)) * 1000; return Math.max(0, Math.ceil((until - Date.now()) / 1000)); };
const loginFailed = () => { const f = JSON.parse(localStorage.getItem(LK) || '{"n":0,"t":0}') as { n: number; t: number }; localStorage.setItem(LK, JSON.stringify({ n: f.n + 1, t: Date.now() })); };
const loginOk = () => localStorage.removeItem(LK);

function AdminLogin({ onCloud, onDemo }: { onCloud: () => void; onDemo: () => void }) {
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [step2, setStep2] = useState(false);
  // On a fresh visit with a half-finished login (password OK, code not yet entered), resume at the code step
  useEffect(() => { if (adminSb) void adminSb.auth.getSession().then(async ({ data }) => { if (data.session && (await needsSecondStep(adminSb))) setStep2(true); }); }, []);
  return (
    <div className="bg-ocean flex min-h-dvh items-center justify-center p-4">
      <div className="w-full max-w-md animate-slide-up">
        <div className="mb-6 flex justify-center"><Logo light size={48} /></div>
        <div className="rounded-3xl bg-white p-7 shadow-[var(--shadow-lift)]">
          <span className="chip bg-navy-900 text-white"><ShieldCheck className="size-3.5" /> Owner admin</span>
          <h1 className="mt-3 font-display text-2xl font-extrabold">Rental control panel</h1>
          <p className="mt-1 text-sm text-navy-400">Manage shops, record cash rent, lock unpaid tills.</p>
          {CLOUD_CONFIGURED && step2 ? (
            <SecondStepForm sb={adminSb!} onDone={onCloud} onCancel={async () => { await adminSb!.auth.signOut(); setStep2(false); setPw(""); }} />
          ) : CLOUD_CONFIGURED ? (
            <form className="mt-5 space-y-3" onSubmit={async (e) => {
              e.preventDefault(); setErr("");
              const wait = loginWait();
              if (wait > 0) { setErr(`Too many wrong tries. Wait ${wait} seconds.`); return; }
              setBusy(true);
              const { data, error } = await adminSb!.auth.signInWithPassword({ email: email.trim(), password: pw });
              if (error) { loginFailed(); setErr(/invalid/i.test(error.message) ? "Wrong email or password" : error.message); setBusy(false); return; }
              loginOk();
              const { data: a } = await adminSb!.from("platform_admins").select("user_id").eq("user_id", data.user.id).maybeSingle();
              if (!a) { await adminSb!.auth.signOut(); setErr("This account is not a platform admin. See README step 4."); setBusy(false); return; }
              setBusy(false);
              if (await needsSecondStep(adminSb!)) { setStep2(true); return; }
              onCloud();
            }}>
              <Field label="Admin email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
              <Field label="Password" type="password" value={pw} onChange={(e) => setPw(e.target.value)} required error={err} />
              <Button className="w-full" size="lg" loading={busy}>Sign in</Button>
            </form>
          ) : <p className="mt-5 rounded-2xl bg-gold-50 p-4 text-sm text-gold-600 ring-1 ring-gold-200">Supabase not connected yet, so admin sign-in is off. Preview it with demo shops below.</p>}
          <Button variant="gold" className="mt-3 w-full" size="lg" onClick={onDemo}><PlayCircle className="size-5" /> Preview with demo shops</Button>
        </div>
        <p className="mt-5 text-center text-sm text-navy-300"><Link to="/" className="hover:text-white">← Website</Link> · <Link to="/app" className="hover:text-white">Open POS</Link></p>
      </div>
    </div>
  );
}

type Tab = "shops" | "collect" | "income" | "sales" | "health" | "grow" | "news" | "payments" | "leads";

function Dashboard({ source, api, onExit }: { source: Source; api: Api; onExit: () => void }) {
  const toast = useToast();
  const [shops, setShops] = useState<AdminShop[]>([]);
  const [rent, setRent] = useState<AdminRent[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [tab, setTab] = useState<Tab>("shops");
  const [health, setHealth] = useState<Map<string, HealthRow>>(new Map());
  const [healthErr, setHealthErr] = useState("");
  const [receipt, setReceipt] = useState<RentReceipt | null>(null);
  const [mfaOpen, setMfaOpen] = useState(false);
  const [mfaOn, setMfaOn] = useState<boolean | null>(null);
  const [today, setToday] = useState<Map<string, ShopSalesRow>>(new Map());
  const [monthSales, setMonthSales] = useState<Map<string, ShopSalesRow>>(new Map());
  const [q, setQ] = useState("");
  const [pay, setPay] = useState<AdminShop | null>(null);
  const [edit, setEdit] = useState<AdminShop | null>(null);
  const [create, setCreate] = useState(false);
  const [handover, setHandover] = useState<Handover | null>(null);
  const [resetFor, setResetFor] = useState<AdminShop | null>(null);
  const [logins, setLogins] = useState<Map<string, LoginStatus>>(new Map());
  const [pwOpen, setPwOpen] = useState(false);

  const load = useCallback(async () => {
    try { const [a, b, c, d] = await Promise.all([api.shops(), api.rent(), api.leads(), api.loginStatus()]); setShops(a); setRent(b); setLeads(c); setLogins(d); }
    catch (e) { toast((e as Error).message, "error"); }
    try { setHealth(new Map((await api.health()).map((h) => [h.shop_id, h]))); setHealthErr(""); }
    catch (e) { setHealthErr(/admin_shop_health|schema cache|does not exist/i.test((e as Error).message) ? "run migration 0009 in Supabase" : (e as Error).message); }
  }, [api, toast]);
  useEffect(() => { void load(); }, [load]);
  const loadSales = useCallback(async () => {
    const t = periodRange("today"), m = periodRange("month");
    try {
      const [a, b] = await Promise.all([api.salesOverview(t.from.toISOString(), t.to.toISOString()), api.salesOverview(m.from.toISOString(), m.to.toISOString())]);
      setToday(new Map(a.map((r) => [r.shop_id, r]))); setMonthSales(new Map(b.map((r) => [r.shop_id, r])));
    } catch { /* shown in the Sales tab */ }
  }, [api]);
  useEffect(() => { void loadSales(); const i = setInterval(loadSales, 120_000); return () => clearInterval(i); }, [loadSales]);
  useEffect(() => { if (source === "cloud") void adminSb!.auth.mfa.listFactors().then(({ data }) => setMfaOn(!!data?.totp?.some((f) => f.status === "verified"))); }, [source, mfaOpen]);
  const todayTotal = [...today.values()].reduce((a, r) => a + r.revenue, 0);
  const todayCount = [...today.values()].reduce((a, r) => a + r.sales_count, 0);

  const month = new Date().toISOString().slice(0, 7);
  const kpi = useMemo(() => {
    const states = shops.map(shopState);
    return {
      active: states.filter((s) => s.state !== "locked").length,
      roll: shops.filter((s) => shopState(s).state !== "locked").reduce((a, s) => a + s.monthly_fee, 0),
      collected: rent.filter((r) => r.created_at.startsWith(month)).reduce((a, r) => a + r.amount, 0),
      overdue: states.filter((s) => s.state === "grace" || s.state === "locked").length,
      due: states.filter((s) => s.state === "due").length,
    };
  }, [shops, rent, month]);

  const shopName = new Map(shops.map((s) => [s.id, s.name]));
  const alerts = useMemo(() => healthAlerts(shops, health, monthSales, logins), [shops, health, monthSales, logins]);
  const upgrades = useMemo(() => upgradeList(shops, health, monthSales), [shops, health, monthSales]);
  const roundCount = shops.filter((s) => shopState(s).days <= 0).length;
  const brought = (id: string) => shops.filter((x) => x.referred_by === id).length;
  const tabLabel = (Icon: typeof Store, text: string, n?: number, hot?: boolean) => <span className="flex items-center gap-1.5 whitespace-nowrap"><Icon className="size-4" />{text}{n ? <span className={clsx("rounded-full px-1.5 text-[11px] font-bold", hot ? "bg-coral-500 text-white" : "bg-navy-200/70 text-navy-700")}>{n}</span> : null}</span>;
  const rows = shops.filter((s) => !q || `${s.name} ${s.area} ${s.owner_name} ${s.code} ${s.phone}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => a.paid_until.localeCompare(b.paid_until));

  return (
    <div className="min-h-dvh bg-[#F3F6F9]">
      <UpdateBanner />
      <header className="bg-ocean text-white">
        <div className="mx-auto flex max-w-7xl items-center gap-2 px-4 py-4 sm:gap-4 lg:px-8">
          <Logo light />
          <span className="chip hidden bg-white/10 text-sea-200 sm:inline-flex">Admin</span>
          {source === "demo" && <span className="chip hidden bg-gold-400/20 text-gold-200 sm:inline-flex">Demo data</span>}
          <div className="ml-auto flex shrink-0 gap-1 sm:gap-2">
            <Button variant="gold" size="sm" onClick={() => setCreate(true)} aria-label="New shop"><Plus className="size-4" /><span className="hidden sm:inline">New shop</span></Button>
            {source === "cloud" && <button onClick={() => setMfaOpen(true)} className={clsx("rounded-lg p-2 hover:bg-white/10", mfaOn === false ? "text-gold-300 hover:text-gold-200" : "text-navy-200 hover:text-white")} title="2-step login">{mfaOn === false ? <ShieldAlert className="size-5" /> : <ShieldCheck className="size-5" />}</button>}
            {source === "cloud" && <button onClick={() => setPwOpen(true)} className="rounded-lg p-2 text-navy-200 hover:bg-white/10 hover:text-white" title="Change password"><KeyRound className="size-5" /></button>}
            <button onClick={onExit} className="rounded-lg p-2 text-navy-200 hover:bg-white/10 hover:text-white" title="Sign out"><LogOut className="size-5" /></button>
          </div>
        </div>
        <div className="mx-auto max-w-7xl px-4 pb-6 pt-2 lg:px-8">
          <h1 className="font-display text-3xl font-extrabold">Akwaaba, boss {source === "demo" && <span className="chip align-middle text-xs bg-gold-400/20 text-gold-200 sm:hidden">Demo data</span>}</h1>
          <p className="text-sm text-navy-200">{kpi.overdue ? `${kpi.overdue} shop(s) need a visit to collect rent.` : "All shops are paid up."} {kpi.due ? `${kpi.due} due in the next 5 days.` : ""}</p>
        </div>
      </header>

      <main className="mx-auto -mt-2 max-w-7xl p-4 lg:p-8">
        {mfaOn === false && (
          <button onClick={() => setMfaOpen(true)} className="mb-4 flex w-full items-center gap-3 rounded-2xl bg-gold-50 px-4 py-3 text-left text-sm text-gold-700 ring-1 ring-gold-200 hover:ring-gold-400">
            <ShieldAlert className="size-5 shrink-0" />
            <span><b>Protect your admin panel:</b> turn on 2-step login so a stolen password can't open it. Takes 1 minute.</span>
            <span className="ml-auto font-bold">Turn on →</span>
          </button>
        )}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <button onClick={() => setTab("sales")} className="col-span-2 text-left lg:col-span-1"><Stat label="Shop sales today" value={cedi(todayTotal)} sub={`${todayCount} receipts · all shops`} icon={<TrendingUp className="size-5" />} /></button>
          <Stat label="Active shops" value={`${kpi.active} / ${shops.length}`} icon={<Store className="size-5" />} />
          <Stat label="Monthly rent roll" value={cedi(kpi.roll)} sub="If everyone pays" icon={<Wallet className="size-5" />} tone="navy" />
          <button onClick={() => setTab("income")} className="text-left"><Stat label="Collected this month" value={cedi(kpi.collected)} sub="See income →" icon={<Banknote className="size-5" />} tone="gold" /></button>
          <button onClick={() => setTab("collect")} className="text-left"><Stat label="Overdue / locked" value={kpi.overdue} sub="Start collection round →" icon={<AlertTriangle className="size-5" />} tone="coral" /></button>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <div className="-mx-4 w-[calc(100%+2rem)] overflow-x-auto px-4 pb-1 scrollbar-thin sm:mx-0 sm:w-auto sm:px-0">
            <Segmented value={tab} onChange={setTab} className="whitespace-nowrap" options={[
              { value: "shops", label: tabLabel(Building2, "Shops") },
              { value: "collect", label: tabLabel(Route, "Collect", roundCount, true) },
              { value: "income", label: tabLabel(PieChart, "Income") },
              { value: "sales", label: tabLabel(TrendingUp, "Sales") },
              { value: "health", label: tabLabel(HeartPulse, "Health", alerts.filter((x) => x.level >= 2).length, true) },
              { value: "grow", label: tabLabel(ArrowUpCircle, "Grow", upgrades.length) },
              { value: "news", label: tabLabel(Megaphone, "News") },
              { value: "payments", label: tabLabel(Banknote, "Rent payments") },
              { value: "leads", label: tabLabel(Users, "Leads", leads.filter((l) => l.status === "new").length) },
            ]} />
          </div>
          {tab === "shops" && (
            <div className="relative ml-auto w-full sm:w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-navy-300" />
              <input className="input pl-9" placeholder="Search shops…" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          )}
        </div>

        {tab === "shops" && (
          <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {rows.map((s) => {
              const st = shopState(s);
              const b = stateBadge[st.state];
              const wa = (s.phone ?? "").replace(/\D/g, "").replace(/^0/, "233");
              return (
                <div key={s.id} className={clsx("card flex flex-col p-5", st.state === "locked" && "bg-navy-50/50")}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate font-display text-lg font-bold">{s.name}</div>
                      <div className="text-xs text-navy-400">{s.code} · {s.area} · {s.owner_name}</div>
                    </div>
                    <Badge tone={b.tone}>{b.label}</Badge>
                  </div>
                  <div className="mt-4 grid grid-cols-2 gap-2 text-sm">
                    <div className="rounded-xl bg-navy-50/70 p-3"><div className="text-[11px] font-semibold uppercase text-navy-400">{PLANS[s.plan]?.name}</div><div className="font-bold">{cedi(s.monthly_fee)}/mo</div></div>
                    <div className="rounded-xl bg-navy-50/70 p-3"><div className="text-[11px] font-semibold uppercase text-navy-400">Paid until</div>
                      <div className={clsx("font-bold", st.days < 0 ? "text-coral-600" : st.days <= 5 ? "text-gold-600" : "")}>{fmtDate(s.paid_until)}</div></div>
                  </div>
                  {(() => {
                    const td = today.get(s.id), mo = monthSales.get(s.id), last = ago(td?.last_sale_at ?? mo?.last_sale_at ?? null);
                    return (
                      <button onClick={() => setTab("sales")} className="mt-2 grid grid-cols-3 gap-2 rounded-xl bg-sea-50/70 p-2.5 text-left text-sm ring-1 ring-sea-100 hover:ring-sea-300" title="See this shop's sales">
                        <div><div className="text-[10px] font-semibold uppercase text-sea-700">Today</div><div className="whitespace-nowrap text-[13px] font-bold tabular">{td ? cedi(td.revenue) : "…"}</div></div>
                        <div><div className="text-[10px] font-semibold uppercase text-sea-700">This month</div><div className="whitespace-nowrap text-[13px] font-bold tabular">{mo ? cedi(mo.revenue) : "…"}</div></div>
                        <div><div className="text-[10px] font-semibold uppercase text-sea-700">Last sale</div><div className={clsx("truncate text-xs font-semibold", last.days >= 3 ? "text-coral-600" : "text-navy-600")}>{td || mo ? last.text : "…"}</div></div>
                      </button>
                    );
                  })()}
                  {(s.referred_by || brought(s.id) > 0) && (
                    <p className="mt-2 flex flex-wrap items-center gap-x-2 text-xs text-navy-500"><Gift className="size-3.5 text-gold-500" />
                      {s.referred_by && <span>Referred by <b>{shopName.get(s.referred_by) ?? "a shop"}</b></span>}
                      {brought(s.id) > 0 && <span className="font-semibold text-gold-600">Brought {brought(s.id)} shop{brought(s.id) === 1 ? "" : "s"}</span>}
                    </p>
                  )}
                  {logins.get(s.id)?.must_change_password && (
                    <p className="mt-2 flex items-center gap-1.5 rounded-lg bg-gold-50 px-2.5 py-1.5 text-xs font-semibold text-gold-700 ring-1 ring-gold-200"><KeyRound className="size-3.5" /> Owner hasn't chosen their own password yet</p>
                  )}
                  <p className="mt-2 text-xs text-navy-400">{st.days >= 0 ? `${st.days} day(s) left` : `${-st.days} day(s) overdue${st.state === "grace" ? ` · locks in ${s.grace_days + st.days} day(s)` : ""}`} · {fmtPhone(s.phone)}</p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button size="sm" onClick={() => setPay(s)}><Banknote className="size-4" /> Record cash</Button>
                    {s.status === "active"
                      ? <Button size="sm" variant="outline" onClick={async () => { if (confirm(`Lock ${s.name}'s till now?`)) { await api.setStatus(s, "suspended"); void load(); toast("Till locked"); } }}><PauseCircle className="size-4" /> Lock</Button>
                      : <Button size="sm" variant="soft" onClick={async () => { await api.setStatus(s, "active"); void load(); toast("Till unlocked"); }}><PlayCircle className="size-4" /> Unlock</Button>}
                    <Button size="sm" variant="ghost" onClick={() => setEdit(s)}><Settings2 className="size-4" /> Manage</Button>
                    {wa && <a className="ml-auto grid size-9 place-items-center rounded-lg bg-[#25D366]/10 text-[#128C7E] hover:bg-[#25D366]/20" target="_blank" rel="noreferrer" title="WhatsApp reminder"
                      href={`https://wa.me/${wa}?text=${encodeURIComponent(`Hello ${s.owner_name ?? ""}, your TaadiPOS rent of GH₵ ${s.monthly_fee} for ${s.name} ${st.days < 0 ? "is overdue" : `is due on ${fmtDate(s.paid_until)}`}. I'll pass by to collect. Thank you!`)}`}><MessageCircle className="size-4" /></a>}
                  </div>
                </div>
              );
            })}
            {rows.length === 0 && <div className="card md:col-span-2 xl:col-span-3"><Empty icon={<Store className="size-7" />} title="No shops yet" text="Add your first rented shop." action={<Button onClick={() => setCreate(true)}><Plus className="size-4" /> New shop</Button>} /></div>}
          </div>
        )}

        {tab === "payments" && (
          <div className="card mt-4 overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="bg-navy-50/60 text-left text-xs font-bold uppercase tracking-wider text-navy-400"><tr><th className="px-4 py-3">Date</th><th className="px-4 py-3">Shop</th><th className="px-4 py-3">Period</th><th className="px-4 py-3">Received by</th><th className="px-4 py-3 text-right">Amount</th></tr></thead>
              <tbody className="divide-y divide-navy-50">
                {rent.map((r) => <tr key={r.id}><td className="px-4 py-3">{fmtDate(r.created_at)}</td><td className="px-4 py-3 font-semibold">{shopName.get(r.shop_id) ?? "—"}</td><td className="px-4 py-3 text-navy-500">{r.months} mo · {fmtDate(r.period_start)} → {fmtDate(r.period_end)}</td><td className="px-4 py-3 text-navy-500">{r.received_by}</td><td className="px-4 py-3 text-right font-bold tabular">{r.kind === "referral" ? <span className="text-gold-600">🎁 FREE</span> : cedi(r.amount)}</td></tr>)}
              </tbody>
            </table>
            {rent.length === 0 && <Empty icon={<Banknote className="size-7" />} title="No rent recorded yet" />}
          </div>
        )}

        {tab === "sales" && <SalesTab api={api} shops={shops} />}
        {tab === "income" && <IncomeTab shops={shops} rent={rent} />}
        {tab === "collect" && <CollectTab shops={shops} rent={rent} onPay={setPay} />}
        {tab === "health" && <HealthTab alerts={alerts} shops={shops} healthErr={healthErr} onManage={setEdit} />}
        {tab === "grow" && <GrowTab shops={shops} rent={rent} health={health} healthErr={healthErr} monthSales={monthSales} onManage={setEdit} />}
        {tab === "news" && <NewsTab api={api} shops={shops} />}

        {tab === "leads" && (
          <div className="card mt-4 divide-y divide-navy-50">
            {leads.map((l) => (
              <div key={l.id} className="flex flex-wrap items-center gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{l.name} <span className="font-normal text-navy-400">· {l.business} · {l.area}</span></div>
                  <div className="text-sm text-navy-500">{l.message}</div>
                  <div className="text-xs text-navy-400">{fmtDate(l.created_at)} · {fmtPhone(l.phone)}</div>
                </div>
                <a className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#25D366] px-3 text-sm font-semibold text-white" target="_blank" rel="noreferrer" href={`https://wa.me/${l.phone.replace(/\D/g, "").replace(/^0/, "233")}`}><MessageCircle className="size-4" /> Chat</a>
                <select className="input w-auto" value={l.status} onChange={async (e) => { await api.setLead(l.id, e.target.value as Lead["status"]); void load(); }}>
                  <option value="new">New</option><option value="contacted">Contacted</option><option value="won">Won 🎉</option><option value="lost">Lost</option>
                </select>
              </div>
            ))}
            {leads.length === 0 && <Empty icon={<Users className="size-7" />} title="No demo requests yet" text="Requests from the website's 'Book a free demo' form appear here." />}
          </div>
        )}
      </main>

      <PayModal shop={pay} onClose={() => setPay(null)} onSave={async (amount, months, by, note) => {
        const s = pay!, start = s.paid_until > todayISO() ? s.paid_until : todayISO();
        const referrer = s.referred_by && !s.referral_rewarded_at ? shops.find((x) => x.id === s.referred_by) ?? null : null;
        await api.recordRent(s, amount, months, by, note); toast("Rent recorded. Till extended."); void load();
        setReceipt({ shop: s, amount, months, start, end: addMonths(start, months), by, at: new Date().toISOString(), referrer });
      }} />
      <ReceiptShareModal receipt={receipt} onClose={() => setReceipt(null)} />
      <EditShop api={api} shops={shops} shop={edit} login={edit ? logins.get(edit.id) : undefined} onClose={() => setEdit(null)} onSave={async (patch) => { await api.updateShop(edit!, patch); toast("Shop updated"); void load(); }}
        onReset={() => { setResetFor(edit); setEdit(null); }}
        onDelete={async (code) => { const n = edit!.name; await api.deleteShop(edit!, code); setEdit(null); toast(`${n} deleted`); void load(); }} />
      <CreateShop open={create} source={source} shops={shops} onClose={() => setCreate(false)} onSave={async (i) => {
        const c = await api.createShop(i); toast("Shop created"); void load();
        setHandover({ shop: { name: i.name, code: i.code, owner_name: i.owner_name, phone: i.phone }, email: c.email, temp_password: c.temp_password, reason: "new" });
      }} />
      <ResetPasswordModal shop={resetFor} onClose={() => setResetFor(null)} onConfirm={async () => {
        const s = resetFor!; const c = await api.resetPassword(s); setResetFor(null); void load();
        setHandover({ shop: s, email: c.email, temp_password: c.temp_password, reason: "reset" });
      }} />
      <HandoverModal h={handover} onClose={() => setHandover(null)} />
      {source === "cloud" && <TwoStepModal sb={adminSb!} open={mfaOpen} onClose={() => setMfaOpen(false)} toast={toast} />}
      <ChangePassword open={pwOpen} onClose={() => setPwOpen(false)} onDone={() => { setPwOpen(false); toast("Password changed"); }} />
    </div>
  );
}

function PayModal({ shop, onClose, onSave }: { shop: AdminShop | null; onClose: () => void; onSave: (amount: number, months: number, by: string, note: string) => Promise<void> }) {
  const [months, setMonths] = useState(1);
  const [amount, setAmount] = useState("");
  const [by, setBy] = useState(() => localStorage.getItem("taadi-admin-name") || "Me");
  const [note, setNote] = useState("Cash");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (shop) { setMonths(1); setAmount(String(shop.monthly_fee)); } }, [shop]);
  if (!shop) return null;
  const start = shop.paid_until > todayISO() ? shop.paid_until : todayISO();
  const end = addMonths(start, months);
  const printReceipt = () => printRentReceipt({ shop, amount: Number(amount), months, start, end, by });
  return (
    <Modal open onClose={onClose} title="Record cash rent" subtitle={`${shop.name} · ${cedi(shop.monthly_fee)}/month`}
      footer={<><Button variant="outline" onClick={printReceipt}><Printer className="size-4" /> Print receipt</Button>
        <Button loading={busy} disabled={!(Number(amount) > 0)} onClick={async () => { setBusy(true); localStorage.setItem("taadi-admin-name", by); try { await onSave(Number(amount), months, by, note); onClose(); } finally { setBusy(false); } }}>Save payment</Button></>}>
      <span className="label">How many months?</span>
      <div className="grid grid-cols-5 gap-2">
        {[1, 2, 3, 6, 12].map((m) => (
          <button key={m} onClick={() => { setMonths(m); setAmount(String(shop.monthly_fee * m)); }} className={clsx("rounded-xl py-3 font-bold ring-1 transition", months === m ? "bg-sea-500 text-white ring-sea-500" : "ring-navy-200 hover:ring-sea-300")}>{m}</button>
        ))}
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <Field label="Cash received (GH₵)" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} />
        <Field label="Received by" value={by} onChange={(e) => setBy(e.target.value)} />
        <Field className="sm:col-span-2" label="Note" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <div className="mt-5 flex items-center gap-3 rounded-2xl bg-sea-50 p-4 text-sea-800">
        <CalendarClock className="size-6" />
        <div className="text-sm">Till will be paid until <b className="text-base">{fmtDate(end)}</b><br /><span className="text-xs">Counting from {fmtDate(start)}</span></div>
      </div>
    </Modal>
  );
}

function EditShop({ api, shops, shop, login, onClose, onSave, onReset, onDelete }: { api: Api; shops: AdminShop[]; shop: AdminShop | null; login?: LoginStatus; onClose: () => void; onSave: (p: Partial<AdminShop>) => Promise<void>; onReset: () => void; onDelete: (code: string) => Promise<void> }) {
  const [f, setF] = useState<Partial<AdminShop>>({});
  useEffect(() => { if (shop) setF({ name: shop.name, area: shop.area, owner_name: shop.owner_name, phone: shop.phone, plan: shop.plan, monthly_fee: shop.monthly_fee, grace_days: shop.grace_days, paid_until: shop.paid_until, extra_devices: shop.extra_devices ?? 0, referred_by: shop.referred_by ?? null }); }, [shop]);
  if (!shop) return null;
  const fee = (plan: PlanKey, extra: number) => PLANS[plan].fee + EXTRA_DEVICE_FEE * extra;
  return (
    <Modal open onClose={onClose} size="lg" title={shop.name} subtitle={`Code ${shop.code}${login ? ` · login ${login.email}` : ""}`} footer={<Button onClick={async () => { await onSave({ ...f, monthly_fee: Number(f.monthly_fee), grace_days: Number(f.grace_days), extra_devices: Number(f.extra_devices ?? 0) }); onClose(); }}>Save changes</Button>}>
      <div className="mb-5 grid gap-2 sm:grid-cols-2">
        <button onClick={onReset} className="flex items-start gap-3 rounded-2xl p-3 text-left ring-1 ring-navy-100 hover:bg-navy-50/60">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-gold-100 text-gold-700"><KeyRound className="size-4" /></span>
          <span><b className="block text-sm">Reset password</b><span className="text-xs text-navy-500">Owner forgot it? Give a one-time password. They choose a new one.</span></span>
        </button>
        <button onClick={() => printAgreement({ ...shop, ...f } as AdminShop)} className="flex items-start gap-3 rounded-2xl p-3 text-left ring-1 ring-navy-100 hover:bg-navy-50/60">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-sea-100 text-sea-700"><FileSignature className="size-4" /></span>
          <span><b className="block text-sm">Print rental agreement</b><span className="text-xs text-navy-500">A4, 2 copies to sign: rent, lock rules, data &amp; privacy promises.</span></span>
        </button>
      </div>
      {login && <p className="-mt-2 mb-4 text-xs text-navy-500">{login.must_change_password ? "⚠ The owner hasn't chosen their own password yet." : "✓ The owner has chosen their own password (you can't see it)."}{login.last_sign_in_at ? ` Last sign-in ${fmtDate(login.last_sign_in_at)}.` : " Never signed in."}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Shop name" value={f.name ?? ""} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <Field label="Area" value={f.area ?? ""} onChange={(e) => setF({ ...f, area: e.target.value })} />
        <Field label="Owner" value={f.owner_name ?? ""} onChange={(e) => setF({ ...f, owner_name: e.target.value })} />
        <Field label="Phone" value={f.phone ?? ""} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        <label className="block"><span className="label">Plan</span>
          <select className="input" value={f.plan} onChange={(e) => { const p = e.target.value as PlanKey; setF({ ...f, plan: p, monthly_fee: fee(p, Number(f.extra_devices ?? 0)) }); }}>
            {(Object.keys(PLANS) as PlanKey[]).map((k) => <option key={k} value={k}>{PLANS[k].name} · {PLANS[k].tills} device{PLANS[k].tills === 1 ? "" : "s"}</option>)}
          </select>
        </label>
        <Field label={`Extra devices (GH₵${EXTRA_DEVICE_FEE}/month each)`} inputMode="numeric" value={String(f.extra_devices ?? 0)}
          onChange={(e) => { const n = Math.min(50, Math.max(0, Number(e.target.value.replace(/\D/g, "") || 0))); setF({ ...f, extra_devices: n, monthly_fee: fee((f.plan ?? shop.plan) as PlanKey, n) }); }}
          hint={`Allowed: ${PLANS[(f.plan ?? shop.plan) as PlanKey].tills + Number(f.extra_devices ?? 0)} devices`} />
        <Field label="Monthly fee (GH₵)" inputMode="decimal" value={String(f.monthly_fee ?? "")} onChange={(e) => setF({ ...f, monthly_fee: Number(e.target.value) })} />
        <Field label="Grace days before lock" inputMode="numeric" value={String(f.grace_days ?? "")} onChange={(e) => setF({ ...f, grace_days: Number(e.target.value) })} />
        <Field label="Paid until (manual fix)" type="date" value={f.paid_until ?? ""} onChange={(e) => setF({ ...f, paid_until: e.target.value })} />
        <ReferredByPicker shops={shops} self={shop.id} value={f.referred_by ?? null} onChange={(v) => setF({ ...f, referred_by: v })}
          locked={!!shop.referral_rewarded_at} />
      </div>
      <ShopDevices api={api} shop={shop} limit={PLANS[(f.plan ?? shop.plan) as PlanKey].tills + Number(f.extra_devices ?? 0)} />
      <DeleteShopSection shop={shop} onDelete={onDelete} />
    </Modal>
  );
}

/** Which phones / laptops use this shop's login. Admin can remove any of them (no monthly limit). */
function ShopDevices({ api, shop, limit }: { api: Api; shop: AdminShop; limit: number }) {
  const toast = useToast();
  const [list, setList] = useState<AdminDevice[] | null>(null);
  const load = useCallback(() => { void api.devices(shop).then(setList); }, [api, shop]);
  useEffect(load, [load]);
  const active = (list ?? []).filter((d) => !d.removed_at && Date.now() - new Date(d.last_seen).getTime() < 30 * 864e5);
  return (
    <div className="mt-6 rounded-2xl p-4 ring-1 ring-navy-100">
      <div className="flex items-center justify-between gap-2">
        <b className="text-sm">Devices in use</b>
        <Badge tone={active.length > limit ? "coral" : active.length === limit ? "gold" : "green"}>{active.length} of {limit}</Badge>
      </div>
      {list === null ? <p className="mt-2 text-xs text-navy-400">Loading…</p> : active.length === 0 ? <p className="mt-2 text-xs text-navy-400">No device has signed in since this was switched on.</p> : (
        <ul className="mt-2 divide-y divide-navy-50 text-sm">
          {active.map((d) => (
            <li key={d.install_id} className="flex items-center gap-2 py-2">
              <div className="min-w-0 flex-1"><div className="truncate font-semibold">{d.label || "Device"}{d.code ? ` · till ${d.code}` : ""}</div><div className="text-xs text-navy-400">Last used {fmtDate(d.last_seen)} · since {fmtDate(d.first_seen)}</div></div>
              <Button size="sm" variant="ghost" className="!text-coral-600" onClick={async () => {
                if (!confirm(`Remove "${d.label || "this device"}" from ${shop.name}? It stops working the next time it connects.`)) return;
                try { await api.removeDevice(shop, d.install_id); toast("Device removed"); load(); } catch (e) { toast((e as Error).message, "error"); }
              }}>Remove</Button>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-[11px] text-navy-400">A device unused for 30 days frees its slot by itself. Shops can remove 3 devices a month themselves; you can remove any time.</p>
    </div>
  );
}

function ChangePassword({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const close = () => { setPw(""); setPw2(""); setErr(""); onClose(); };
  return (
    <Modal open={open} onClose={close} size="sm" title="Change your admin password" subtitle="Use at least 10 characters. Don't reuse your email password.">
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault(); setErr("");
        if (pw.length < 10) return setErr("Use at least 10 characters");
        if (pw !== pw2) return setErr("The two passwords don't match");
        setBusy(true);
        const { error } = await adminSb!.auth.updateUser({ password: pw });
        setBusy(false);
        if (error) return setErr(error.message);
        setPw(""); setPw2(""); onDone();
      }}>
        <Field label="New password" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} required />
        <Field label="Type it again" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} required error={err} />
        <Button className="w-full" size="lg" loading={busy}><KeyRound className="size-4" /> Save new password</Button>
      </form>
    </Modal>
  );
}

function CreateShop({ open, source, shops, onClose, onSave }: { open: boolean; source: Source; shops: AdminShop[]; onClose: () => void; onSave: (i: NewShopInput) => Promise<void> }) {
  const blank: NewShopInput = { name: "", code: "", area: "Takoradi", owner_name: "", phone: "", plan: "standard", monthly_fee: PLANS.standard.fee, trial_days: 14, email: "", referred_by: null };
  const [f, setF] = useState<NewShopInput>(blank);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: keyof NewShopInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal open={open} onClose={onClose} size="lg" title="Add a new shop" subtitle="Creates the shop and its login. You get a one-time password to give the owner."
      footer={<Button loading={busy} onClick={async () => {
        setErr("");
        if (!f.name || !f.code) return setErr("Shop name and code are required");
        if (source === "cloud" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) return setErr("Enter the login email for this shop");
        setBusy(true);
        try { await onSave({ ...f, code: f.code.toUpperCase(), monthly_fee: Number(f.monthly_fee), trial_days: Number(f.trial_days) }); setF(blank); onClose(); }
        catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
      }}>Create shop</Button>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Shop name" value={f.name} onChange={set("name")} placeholder="e.g. Blessed Hands Mini Mart" />
        <Field label="Shop code (short, unique)" value={f.code} onChange={set("code")} placeholder="ANJ02" />
        <label className="block"><span className="label">Area</span>
          <input className="input" list="areas" value={f.area} onChange={set("area")} />
          <datalist id="areas">{["Market Circle", "Takoradi Central", "Anaji", "Effia", "Kwesimintsim", "Sekondi", "Tanokrom", "Apremdo", "Airport Ridge", "New Takoradi", "Fijai", "Kojokrom", "Essikado", "Adiembra"].map((a) => <option key={a} value={a} />)}</datalist>
        </label>
        <Field label="Owner name" value={f.owner_name} onChange={set("owner_name")} />
        <Field label="Owner phone" value={f.phone} onChange={set("phone")} inputMode="tel" />
        <label className="block"><span className="label">Plan</span>
          <select className="input" value={f.plan} onChange={(e) => { const p = e.target.value as PlanKey; setF({ ...f, plan: p, monthly_fee: PLANS[p].fee }); }}>
            {(Object.keys(PLANS) as PlanKey[]).map((k) => <option key={k} value={k}>{PLANS[k].name} · GH₵{PLANS[k].fee}</option>)}
          </select>
        </label>
        <Field label="Monthly fee (GH₵)" value={String(f.monthly_fee)} onChange={set("monthly_fee")} inputMode="decimal" />
        <Field label="Free trial (days)" value={String(f.trial_days)} onChange={set("trial_days")} inputMode="numeric" />
        <ReferredByPicker shops={shops} value={f.referred_by} onChange={(v) => setF({ ...f, referred_by: v })} />
      </div>
      {source === "cloud" && (
        <>
          <h3 className="mb-3 mt-6 text-sm font-bold uppercase tracking-wider text-navy-400">Till login</h3>
          <Field label="Login email" type="email" value={f.email} onChange={set("email")} placeholder="blessedhands@taadipos.com" />
          <p className="mt-3 flex gap-2 rounded-xl bg-sea-50 p-3 text-sm text-sea-800"><ShieldCheck className="mt-0.5 size-4 shrink-0" />
            <span>No password or PIN to type. TaadiPOS makes a <b>one-time password</b> for you to hand over. At first sign-in the owner chooses their own password and their own PIN, which nobody else knows, not even you.</span></p>
        </>
      )}
      {err && <p className="mt-4 rounded-xl bg-coral-50 p-3 text-sm text-coral-700">{err}</p>}
    </Modal>
  );
}

/** Which shop brought this one? That shop gets 1 free month when this shop pays its first rent. */
function ReferredByPicker({ shops, self, value, onChange, locked }: { shops: AdminShop[]; self?: string; value: string | null; onChange: (v: string | null) => void; locked?: boolean }) {
  return (
    <label className="block sm:col-span-2"><span className="label flex items-center gap-1.5"><Gift className="size-3.5 text-gold-500" /> Referred by (optional)</span>
      <select data-referred-by className="input" value={value ?? ""} disabled={locked} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">Nobody / found us themselves</option>
        {shops.filter((s) => s.id !== self).map((s) => <option key={s.id} value={s.id}>{s.name} · {s.code}</option>)}
      </select>
      <span className="mt-1 block text-xs text-navy-400">{locked ? "The free month was already given, so this can't change." : "That shop gets 1 month free automatically when this shop pays its first rent."}</span>
    </label>
  );
}
