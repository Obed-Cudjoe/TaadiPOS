import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { PrivacyTab } from "./PrivacyTab";
import { APP_BUILD } from "../../lib/version";
import { useLiveQuery } from "dexie-react-hooks";
import clsx from "clsx";
import { Bluetooth, CalendarClock, ShieldCheck, Cable, CheckCircle2, CloudUpload, Cpu, Info, LogOut, MonitorSmartphone, Printer, RefreshCw, ScanBarcode, Smartphone, Store, Trash2, UserPlus, Usb } from "lucide-react";
import { db, getDeviceId, getMeta, setMeta, type Role, type Staff } from "../../db/db";
import { logAudit, logDrawerOpen, saveStaff, updateShop } from "../../db/actions";
import { DEFAULT_DISCOUNT_MAX, PERM_LIST, permSummary } from "../../lib/perms";
import { useApproval } from "../../components/OwnerApproval";
import { syncNow, useSyncState } from "../../db/sync";
import { useSession } from "../../lib/session";
import { cedi, fmtDate, fmtDateTime, initials } from "../../lib/format";
import { EXTRA_DEVICE_FEE, OWNER_NAME, OWNER_PHONE, PLANS } from "../../lib/config";
import { autoLabel, checkDevice, removeDevice, useDeviceStatus, type DeviceRow } from "../../lib/devices";
import { supabase } from "../../lib/supabase";
import { connectPrinter, connectedName, defaultPrinterSettings, disconnectPrinter, getPrinterSettings, onPrinterChange, openCashDrawer, printTestPage, savePrinterSettings, support, type PrinterKind, type PrinterSettings } from "../../hardware/printer";
import { useBarcodeScanner } from "../../hardware/scanner";
import { getAskQty, saveAskQty, type AskQty } from "../../components/QtyPrompt";
import { Badge, Button, Field, Modal, PageHeader, Toggle, useToast } from "../../components/ui";

type Tab = "shop" | "printer" | "plan" | "devices" | "privacy" | "device";

export default function Settings() {
  const [params] = useSearchParams();
  const [tab, setTab] = useState<Tab>(() => (params.get("tab") as Tab) || "shop");
  useEffect(() => { const t = params.get("tab") as Tab | null; if (t) setTab(t); }, [params]);
  const tabs: { k: Tab; label: string; icon: typeof Store }[] = [
    { k: "shop", label: "Shop & receipt", icon: Store },
    { k: "printer", label: "Printer & scanner", icon: Printer },
    { k: "plan", label: "Subscription", icon: CalendarClock },
    { k: "devices", label: "Devices", icon: MonitorSmartphone },
    { k: "privacy", label: "Privacy & security", icon: ShieldCheck },
    { k: "device", label: "This device", icon: Cpu },
  ];
  return (
    <div className="mx-auto max-w-6xl p-4 lg:p-8">
      <PageHeader title="Settings" />
      <div className="grid gap-6 lg:grid-cols-[230px_1fr]">
        <nav className="scrollbar-thin flex gap-1 overflow-x-auto lg:flex-col">
          {tabs.map((t) => (
            <button key={t.k} onClick={() => setTab(t.k)} className={clsx("flex shrink-0 items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition", tab === t.k ? "bg-white text-navy-900 shadow-[var(--shadow-soft)] ring-1 ring-navy-100" : "text-navy-500 hover:bg-white/60")}>
              <t.icon className={clsx("size-4", tab === t.k && "text-sea-500")} /> {t.label}
            </button>
          ))}
        </nav>
        <div className="min-w-0">
          {tab === "shop" && <ShopTab />}
          {tab === "printer" && <PrinterTab />}
          {tab === "plan" && <PlanTab />}
          {tab === "devices" && <DevicesTab />}
          {tab === "privacy" && <PrivacyTab />}
          {tab === "device" && <DeviceTab />}
        </div>
      </div>
    </div>
  );
}

function ShopTab() {
  const { shop, can } = useSession();
  const toast = useToast();
  const [f, setF] = useState(() => ({ name: shop?.name ?? "", phone: shop?.phone ?? "", whatsapp: shop?.whatsapp ?? "", address: shop?.address ?? "", receipt_header: shop?.receipt_header ?? "", receipt_footer: shop?.receipt_footer ?? "", receipt_width: shop?.receipt_width ?? 58, momo_ref_required: !!shop?.momo_ref_required }));
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <div className="card p-6">
      <h2 className="text-lg font-bold">Shop details</h2>
      <p className="text-sm text-navy-400">Shown at the top and bottom of every receipt.</p>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <Field label="Shop name" value={f.name} onChange={set("name")} />
        <Field label="Phone / MoMo number" value={f.phone} onChange={set("phone")} />
        <Field className="sm:col-span-2" label="Owner's WhatsApp (for the end-of-day summary)" inputMode="tel" value={f.whatsapp} onChange={set("whatsapp")} placeholder="e.g. 0241234567"
          hint="Cashiers can send you their day's summary on WhatsApp from My shift. Not printed on receipts." />
        <Field className="sm:col-span-2" label="Address" value={f.address} onChange={set("address")} placeholder="e.g. Shop 14, Market Circle, Takoradi" />
        <Field className="sm:col-span-2" label="Receipt header line" value={f.receipt_header} onChange={set("receipt_header")} placeholder="e.g. Opposite Takoradi Mall" />
        <Field className="sm:col-span-2" label="Receipt footer message" value={f.receipt_footer} onChange={set("receipt_footer")} />
        <div className="sm:col-span-2">
          <span className="label">Receipt paper width</span>
          <div className="grid grid-cols-2 gap-3">
            {([58, 80] as const).map((w) => (
              <button key={w} onClick={() => setF((x) => ({ ...x, receipt_width: w }))} className={clsx("rounded-2xl border-2 p-4 text-left transition", f.receipt_width === w ? "border-sea-400 bg-sea-50/50" : "border-navy-100 hover:border-navy-200")}>
                <div className="font-display text-xl font-extrabold">{w}mm</div>
                <div className="text-xs text-navy-400">{w === 58 ? "Small portable / Bluetooth printers (most common)" : "Big desktop counter printers with cutter"}</div>
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-5 rounded-2xl bg-gold-50/60 p-4 ring-1 ring-gold-100">
        <span className="label">MoMo payments: transaction ID</span>
        <p className="-mt-1 mb-3 text-xs text-navy-500">The ID in the MoMo SMS (e.g. 52345678901). With it you can match every MoMo sale to your MoMo statement.</p>
        <div className="grid grid-cols-2 gap-2">
          {([[false, "Optional", "Cashier may type it"], [true, "Required", "Can't finish a MoMo sale without it"]] as const).map(([v, t, d]) => (
            <button key={t} onClick={() => setF((x) => ({ ...x, momo_ref_required: v }))} className={clsx("rounded-xl border-2 p-3 text-left transition", f.momo_ref_required === v ? "border-sea-400 bg-white" : "border-transparent bg-white/60 hover:border-navy-200")}>
              <div className="font-bold text-navy-900">{t}</div><div className="text-xs text-navy-400">{d}</div>
            </button>
          ))}
        </div>
      </div>
      <div className="mt-6 flex justify-end">
        <Button disabled={!can("owner")} onClick={async () => { await updateShop({ ...f, whatsapp: f.whatsapp.replace(/[^\d+]/g, "").slice(0, 20) || null }); toast("Shop details saved"); }}>Save changes</Button>
      </div>
      {!can("owner") && <p className="mt-2 text-right text-xs text-navy-400">Only the owner can change shop details.</p>}
    </div>
  );
}

export function PrinterTab() {
  const { shop, staff } = useSession();
  const { gate, approval } = useApproval();
  const toast = useToast();
  const [s, setS] = useState<PrinterSettings>(defaultPrinterSettings);
  const [connected, setConnected] = useState(connectedName());
  const [busy, setBusy] = useState(false);
  const [lastScan, setLastScan] = useState<string | null>(null);
  const [askQty, setAskQty] = useState<AskQty>("scan");
  useEffect(() => { void getPrinterSettings().then(setS); void getAskQty().then(setAskQty); return onPrinterChange(setConnected); }, []);
  useBarcodeScanner((c) => setLastScan(c));
  const update = async (patch: Partial<PrinterSettings>) => { const n = { ...s, ...patch }; setS(n); await savePrinterSettings(n); };

  const kinds: { k: PrinterKind; title: string; icon: typeof Usb; desc: string; ok: boolean }[] = [
    { k: "system", title: "Windows / browser print", icon: Printer, desc: "Printer driver installed on a Windows PC or laptop. Most reliable on Windows.", ok: true },
    { k: "bluetooth", title: "Bluetooth (direct)", icon: Bluetooth, desc: "Portable 58mm printers on Android tablets/phones using Chrome.", ok: support.bluetooth },
    { k: "usb", title: "USB cable (direct)", icon: Usb, desc: "USB printer on an Android tablet via OTG cable, or Chromebook.", ok: support.usb },
    { k: "serial", title: "COM / Serial port", icon: Cable, desc: "Printers that appear as a COM port on Windows (incl. paired Bluetooth).", ok: support.serial },
    { k: "rawbt", title: "RawBT app (Android)", icon: Smartphone, desc: "For older Bluetooth printers. Install the free RawBT app from Play Store.", ok: support.android },
  ];

  return (
    <div className="space-y-5">
      <div className="card p-6">
        <h2 className="text-lg font-bold">Receipt printer</h2>
        <p className="text-sm text-navy-400">Works with cheap ESC/POS thermal printers from AliExpress (Xprinter, Goojprt, MTP-II, PT-210, POS-5890…).</p>
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {kinds.map((k) => (
            <button key={k.k} disabled={!k.ok} onClick={() => update({ kind: k.k })}
              className={clsx("flex gap-3 rounded-2xl border-2 p-4 text-left transition disabled:opacity-40", s.kind === k.k ? "border-sea-400 bg-sea-50/50" : "border-navy-100 hover:border-navy-200")}>
              <span className={clsx("grid size-10 shrink-0 place-items-center rounded-xl", s.kind === k.k ? "bg-sea-500 text-white" : "bg-navy-50 text-navy-500")}><k.icon className="size-5" /></span>
              <span>
                <span className="flex items-center gap-2 font-bold text-navy-800">{k.title}{!k.ok && <Badge>Not on this device</Badge>}</span>
                <span className="mt-0.5 block text-xs text-navy-400">{k.desc}</span>
              </span>
            </button>
          ))}
        </div>

        {(s.kind === "bluetooth" || s.kind === "usb" || s.kind === "serial") && (
          <div className="mt-5 flex flex-wrap items-center gap-3 rounded-2xl bg-navy-50 p-4">
            {connected ? <><CheckCircle2 className="size-5 text-emerald-500" /><span className="font-semibold">Connected: {connected}</span></> : <span className="text-sm text-navy-500">Not connected. Turn the printer on, then tap Connect.</span>}
            <div className="ml-auto flex gap-2">
              {connected && <Button variant="ghost" size="sm" onClick={() => void disconnectPrinter()}>Disconnect</Button>}
              <Button size="sm" loading={busy} onClick={async () => { setBusy(true); try { await connectPrinter(s.kind); toast("Printer connected"); } catch (e) { toast((e as Error).message, "error"); } finally { setBusy(false); } }}>
                {connected ? "Reconnect" : "Connect printer"}
              </Button>
            </div>
          </div>
        )}
        {s.kind === "system" && <p className="mt-4 flex gap-2 rounded-2xl bg-sea-50 p-4 text-sm text-sea-800"><Info className="size-4 shrink-0" /> Install the printer's Windows driver (from the CD/AliExpress page), set paper size to {shop?.receipt_width}mm, and make it the default printer. In the print window untick "Headers and footers".</p>}

        <div className="mt-5 divide-y divide-navy-50">
          <Toggle checked={s.autoPrint} onChange={(v) => update({ autoPrint: v })} label="Print receipt automatically after each sale" hint="Saves a tap for busy shops." />
          <Toggle checked={s.openDrawer} onChange={(v) => update({ openDrawer: v })} label="Open cash drawer on cash sales" hint="For drawers plugged into the printer's RJ11 port (direct connection only)." />
          <label className="flex items-center justify-between py-2">
            <span className="text-sm font-semibold">Copies per receipt</span>
            <select className="input w-24" value={s.copies} onChange={(e) => update({ copies: Number(e.target.value) })}>{[1, 2, 3].map((n) => <option key={n}>{n}</option>)}</select>
          </label>
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          <Button onClick={() => shop && printTestPage(shop).catch((e) => toast(e.message, "error"))}><Printer className="size-4" /> Print test page</Button>
          {s.kind !== "system" && s.kind !== "rawbt" && <Button variant="outline" onClick={async () => {
            if (!shop || !staff) return;
            const ok = await gate("drawer", "Open the cash drawer without a sale");
            if (!ok) return;
            try { await openCashDrawer(); await logDrawerOpen(shop.id, { id: staff.id, name: staff.name }, ok.by, "Settings → Open drawer"); }
            catch (e) { toast((e as Error).message, "error"); }
          }}>Open drawer</Button>}
        </div>
        {approval}
      </div>

      <div className="card p-6">
        <h2 className="flex items-center gap-2 text-lg font-bold"><ScanBarcode className="size-5 text-sea-500" /> Barcode scanner</h2>
        <p className="text-sm text-navy-400">USB, wireless (2.4G dongle) and Bluetooth scanners work with no setup. They type like a keyboard. Make sure the scanner adds "Enter" after each code (factory default).</p>
        <div className={clsx("mt-4 rounded-2xl border-2 border-dashed p-6 text-center transition", lastScan ? "border-emerald-300 bg-emerald-50" : "border-navy-200")}>
          {lastScan ? <><CheckCircle2 className="mx-auto size-8 text-emerald-500" /><p className="mt-2 font-semibold text-emerald-700">Scanner works!</p><p className="font-mono text-lg">{lastScan}</p></>
            : <><ScanBarcode className="mx-auto size-8 text-navy-300" /><p className="mt-2 font-semibold text-navy-600">Scan any barcode now to test</p><p className="text-xs text-navy-400">Don't click inside a text box first.</p></>}
        </div>
        <div className="mt-5">
          <label className="label">Ask "How many?" on the till</label>
          <div className="grid gap-2 sm:grid-cols-3">
            {([
              ["scan", "After each scan", "Recommended. Scan, tap the number. Just one? Scan the next item."],
              ["always", "After scan and tap", "Also when you tap a product on the screen."],
              ["off", "Never", "Every scan adds 1. Change numbers in the cart."],
            ] as [AskQty, string, string][]).map(([v, t, d]) => (
              <button key={v} onClick={() => { setAskQty(v); void saveAskQty(v); toast("Saved for this device."); }}
                className={clsx("rounded-2xl border-2 p-3 text-left transition", askQty === v ? "border-sea-400 bg-sea-50" : "border-navy-100 hover:border-navy-200")}>
                <div className="font-bold text-navy-800">{t}</div>
                <div className="text-xs text-navy-400">{d}</div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function StaffTab() {
  const { shop, staff: me, can } = useSession();
  const toast = useToast();
  const all = useLiveQuery(() => db.staff.orderBy("name").toArray(), []) ?? [];
  const [edit, setEdit] = useState<Partial<Staff> | null>(null);
  const [pin, setPin] = useState("");
  return (
    <div className="card p-6">
      <div className="flex items-center justify-between">
        <div><h2 className="text-lg font-bold">Staff & PINs</h2><p className="text-sm text-navy-400">Each person has a 4-digit PIN so you know who sold what.</p></div>
        <Button disabled={!can("owner")} onClick={() => { setEdit({ role: "cashier", name: "" }); setPin(""); }}><UserPlus className="size-4" /> Add staff</Button>
      </div>
      <ul className="mt-5 divide-y divide-navy-50">
        {all.map((s) => (
          <li key={s.id} className={clsx("flex items-center gap-3 py-3", !s.active && "opacity-50")}>
            <span className="grid size-10 place-items-center rounded-xl bg-navy-900 text-xs font-bold text-white">{initials(s.name)}</span>
            <div className="flex-1"><div className="font-semibold">{s.name} {s.id === me?.id && <span className="text-xs text-navy-400">(you)</span>}</div><div className="text-xs text-navy-400"><span className="capitalize">{s.role}</span>{!s.active && " · disabled"}{s.role === "manager" && <> · may: {permSummary(s.perms)}</>}</div></div>
            <Badge tone={s.role === "owner" ? "navy" : s.role === "manager" ? "gold" : "sea"}>{s.role}</Badge>
            <Button size="sm" variant="ghost" disabled={!can("owner")} onClick={() => { setEdit(s); setPin(""); }}>Edit</Button>
          </li>
        ))}
      </ul>
      <div className="mt-5 rounded-2xl bg-navy-50 p-4 text-xs text-navy-500">
        <b>Cashier</b>: sell (cash or MoMo), see own shift. <b>Manager</b>: + products, receive stock, sales, reports — but cancelling sales, cutting prices, discounts, lowering stock, changing prices, seeing profit and opening the drawer need <b>your PIN</b> unless you switch them on for that manager. <b>Owner</b>: everything + staff and shop settings. Every sensitive action goes in the activity log, which nobody can delete.
      </div>
      <Modal open={!!edit} onClose={() => setEdit(null)} size={edit?.role === "manager" ? "md" : "sm"} title={edit?.id ? `Edit ${edit.name}` : "Add staff"}
        footer={<Button onClick={async () => {
          try {
            if (pin && pin.length !== 4) throw new Error("PIN must be 4 digits");
            await saveStaff({ id: edit!.id, shop_id: shop!.id, name: edit!.name ?? "", role: (edit!.role ?? "cashier") as Role, pin: pin || undefined, active: edit!.active ?? true, perms: edit!.perms ?? {} }, me ? { id: me.id, name: me.name } : undefined);
            toast("Staff saved"); setEdit(null);
          } catch (e) { toast((e as Error).message, "error"); }
        }}>Save</Button>}>
        {edit && (
          <div className="space-y-4">
            <Field label="Name" value={edit.name ?? ""} onChange={(e) => setEdit({ ...edit, name: e.target.value })} autoFocus />
            <label className="block"><span className="label">Role</span>
              <select className="input" value={edit.role} onChange={(e) => setEdit({ ...edit, role: e.target.value as Role })}>
                <option value="cashier">Cashier</option><option value="manager">Manager</option><option value="owner">Owner</option>
              </select>
            </label>
            <Field label={edit.id ? "New PIN (leave empty to keep)" : "4-digit PIN"} inputMode="numeric" maxLength={4} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} />
            {edit.id && edit.id !== me?.id && <Toggle checked={edit.active ?? true} onChange={(v) => setEdit({ ...edit, active: v })} label="Active" hint="Turn off when someone leaves the shop." />}
            {edit.role === "manager" && (
              <div className="rounded-2xl bg-navy-50/70 p-4 ring-1 ring-navy-100">
                <p className="flex items-center gap-1.5 text-sm font-bold text-navy-800"><ShieldCheck className="size-4 text-gold-600" /> What can this manager do alone?</p>
                <p className="mt-0.5 text-xs text-navy-500">Anything left OFF needs your PIN on the spot ("Ask owner"). Everything is still written in the activity log.</p>
                <div className="mt-2 divide-y divide-navy-100">
                  {PERM_LIST.map((x) => (
                    <div key={x.key}>
                      <Toggle checked={!!edit.perms?.[x.key]} onChange={(v) => setEdit({ ...edit, perms: { ...edit.perms, [x.key]: v, ...(x.key === "discount" && v && edit.perms?.discount_max == null ? { discount_max: DEFAULT_DISCOUNT_MAX } : {}) } })} label={x.label} hint={x.hint} />
                      {x.key === "discount" && edit.perms?.discount && (
                        <label className="flex items-center justify-between pb-2 pl-1 text-sm">
                          <span className="text-navy-600">Biggest discount alone</span>
                          <select aria-label="Biggest discount" className="input w-28" value={edit.perms?.discount_max ?? DEFAULT_DISCOUNT_MAX} onChange={(e) => setEdit({ ...edit, perms: { ...edit.perms, discount_max: Number(e.target.value) } })}>
                            {[5, 10, 15, 20, 30, 50].map((n) => <option key={n} value={n}>{n}%</option>)}
                          </select>
                        </label>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

function PlanTab() {
  const { shop, rent, mode } = useSession();
  const [history, setHistory] = useState<{ amount: number; months: number; period_end: string; created_at: string }[]>([]);
  useEffect(() => {
    if (mode === "cloud" && supabase) void supabase.from("rent_payments").select("amount,months,period_end,created_at").order("created_at", { ascending: false }).limit(12).then(({ data }) => setHistory((data as typeof history) ?? []));
  }, [mode]);
  if (!shop || !rent) return null;
  const plan = PLANS[shop.plan];
  return (
    <div className="space-y-5">
      <div className="bg-ocean overflow-hidden rounded-3xl p-6 text-white shadow-[var(--shadow-lift)]">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <span className="chip bg-white/10 text-sea-200">{plan.name} plan</span>
            <div className="mt-3 font-display text-4xl font-extrabold">{cedi(shop.monthly_fee)}<span className="text-base font-semibold text-navy-300"> / month</span></div>
            <p className="mt-1 text-sm text-navy-200">Paid in cash to {OWNER_NAME}. {plan.blurb}.</p>
            <p className="mt-1 text-xs text-navy-300">{plan.tills} device{plan.tills === 1 ? "" : "s"}{shop.extra_devices ? ` + ${shop.extra_devices} extra` : ""} · {plan.staff} staff PINs · extra device GH₵{EXTRA_DEVICE_FEE}/month each</p>
          </div>
          <div className="rounded-2xl bg-white/10 p-4 text-right ring-1 ring-white/10">
            <div className="text-xs font-semibold uppercase tracking-wider text-navy-300">Paid until</div>
            <div className="font-display text-2xl font-extrabold">{fmtDate(shop.paid_until)}</div>
            <div className={clsx("text-sm font-semibold", rent.daysLeft < 0 ? "text-coral-400" : rent.daysLeft <= 5 ? "text-gold-300" : "text-sea-300")}>
              {rent.daysLeft >= 0 ? `${rent.daysLeft} day(s) left` : `${-rent.daysLeft} day(s) overdue`}
            </div>
          </div>
        </div>
        <div className="mt-5 h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-sea-400 to-gold-400" style={{ width: `${Math.max(3, Math.min(100, (rent.daysLeft / 30) * 100))}%` }} /></div>
      </div>
      <div className="card p-6">
        <h3 className="font-bold">How to pay</h3>
        <ol className="mt-3 list-inside list-decimal space-y-1.5 text-sm text-navy-600">
          <li>We visit your shop every month (or call us to come).</li>
          <li>Pay {cedi(shop.monthly_fee)} in cash and collect your rent receipt.</li>
          <li>Your till is extended immediately. Tap "Sync" if it still shows due.</li>
        </ol>
        <a href={`https://wa.me/${OWNER_PHONE}?text=${encodeURIComponent(`Hello, I want to pay TaadiPOS rent for ${shop.name} (${shop.code}).`)}`} target="_blank" rel="noreferrer" className="mt-4 inline-flex h-11 items-center gap-2 rounded-xl bg-[#25D366] px-4 font-semibold text-white">WhatsApp us to collect rent</a>
        {history.length > 0 && (
          <ul className="mt-5 divide-y divide-navy-50 text-sm">
            {history.map((h, i) => <li key={i} className="flex justify-between py-2"><span>{fmtDate(h.created_at)} · {h.months} month(s) → until {fmtDate(h.period_end)}</span><b>{cedi(h.amount)}</b></li>)}
          </ul>
        )}
      </div>
    </div>
  );
}

function DevicesTab() {
  const { shop, mode, staff } = useSession();
  const status = useDeviceStatus();
  const toast = useToast();
  const [busy, setBusy] = useState("");
  const [name, setName] = useState("");
  const [removing, setRemoving] = useState<DeviceRow | null>(null);
  useEffect(() => { void getMeta<string>("deviceName", "").then(setName); if (mode === "cloud") void checkDevice(true); }, [mode]);
  if (!shop) return null;
  const plan = PLANS[shop.plan];
  const extra = shop.extra_devices ?? 0;
  const limit = plan.tills + extra;
  const list = status?.devices ?? [];
  const isOwner = staff?.role === "owner";
  const wa = `https://wa.me/${OWNER_PHONE}?text=${encodeURIComponent(`Hello, ${shop.name} (${shop.code}) wants one more TaadiPOS device (GH₵${EXTRA_DEVICE_FEE}/month).`)}`;
  return (
    <div className="space-y-5">
      <div className="card p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">Devices using this shop</h2>
            <p className="text-sm text-navy-400">Every phone, tablet or laptop signed in with the shop login uses one slot. The owner's own phone counts too.</p>
          </div>
          <div className="rounded-2xl bg-navy-950 px-4 py-2.5 text-center text-white">
            <div className="font-display text-2xl font-extrabold tabular">{mode === "cloud" ? list.length : "–"} <span className="text-base text-navy-300">of {limit}</span></div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-gold-300">in use</div>
          </div>
        </div>
        <p className="mt-3 text-sm text-navy-600"><b>{plan.name}</b> plan: {plan.tills} device{plan.tills === 1 ? "" : "s"}{extra ? <> + {extra} extra (GH₵{EXTRA_DEVICE_FEE * extra}/month)</> : null}.</p>
        {mode !== "cloud" ? (
          <p className="mt-4 rounded-xl bg-navy-50 p-3 text-sm text-navy-500">In the demo, devices aren't counted. In a real shop, each phone or laptop that signs in takes a slot.</p>
        ) : (
          <ul className="mt-4 divide-y divide-navy-50 rounded-2xl ring-1 ring-navy-100">
            {list.map((d) => (
              <li key={d.install_id} className="flex items-center gap-3 p-3">
                <span className={clsx("grid size-10 shrink-0 place-items-center rounded-xl", d.me ? "bg-sea-50 text-sea-600" : "bg-navy-50 text-navy-500")}><MonitorSmartphone className="size-5" /></span>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold text-navy-800">{d.label || "Device"}{d.me && <Badge tone="sea" className="ml-2">This device</Badge>}</div>
                  <div className="text-xs text-navy-400">{d.code ? `Till ${d.code} · ` : ""}since {fmtDate(d.first_seen)} · last used {fmtDateTime(d.last_seen)}</div>
                </div>
                {!d.me && isOwner && (status?.removals_left ?? 0) > 0 && <Button size="sm" variant="ghost" className="!text-coral-600" onClick={() => setRemoving(d)}>Remove</Button>}
              </li>
            ))}
            {list.length === 0 && <li className="p-4 text-sm text-navy-400">{navigator.onLine ? "Loading…" : "Connect to the internet to see the list."}</li>}
          </ul>
        )}
        {mode === "cloud" && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-navy-400">
            <span>{isOwner ? `You can remove ${status?.removals_left ?? 3} more device(s) this month. ` : "Only the owner can remove devices. "}A device not used for 30 days frees its slot by itself.</span>
            <Button size="sm" variant="outline" loading={busy === "r"} onClick={async () => { setBusy("r"); await checkDevice(true); setBusy(""); }}><RefreshCw className="size-3.5" /> Refresh</Button>
          </div>
        )}
      </div>
      <div className="card p-6">
        <h3 className="font-bold">Name this device</h3>
        <p className="text-sm text-navy-400">So you can tell your devices apart in the list, e.g. "Front counter" or "Auntie Esi's phone".</p>
        <div className="mt-3 flex gap-2">
          <input className="input" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder={autoLabel()} />
          <Button onClick={async () => { await setMeta("deviceName", name.trim()); await checkDevice(true); toast("Saved"); }}>Save</Button>
        </div>
      </div>
      <div className="card flex flex-wrap items-center justify-between gap-4 p-6">
        <div>
          <h3 className="font-bold">Need another device?</h3>
          <p className="text-sm text-navy-400">Add one for GH₵{EXTRA_DEVICE_FEE}/month, or move to a bigger plan ({(Object.keys(PLANS) as (keyof typeof PLANS)[]).map((k) => `${PLANS[k].name} ${PLANS[k].tills}`).join(" · ")}).</p>
        </div>
        <a href={wa} target="_blank" rel="noreferrer" className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#25D366] px-4 font-semibold text-white">WhatsApp TaadiPOS</a>
      </div>
      <Modal open={!!removing} onClose={() => setRemoving(null)} size="sm" title={`Remove ${removing?.label || "device"}?`}
        footer={<><Button variant="ghost" onClick={() => setRemoving(null)}>Cancel</Button><Button variant="danger" loading={busy === "x"} onClick={async () => {
          if (!removing || !staff) return;
          setBusy("x");
          try {
            await removeDevice(removing.install_id);
            await logAudit({ shop_id: shop.id, actor: { id: staff.id, name: staff.name }, action: "device_removed", summary: `Removed device ${removing.label || ""}${removing.code ? ` (till ${removing.code})` : ""}`, details: { label: removing.label, code: removing.code } });
            toast("Device removed. It stops working the next time it connects.");
            setRemoving(null);
          } catch (e) { toast((e as Error).message, "error"); } finally { setBusy(""); }
        }}>Remove device</Button></>}>
        <p className="text-sm text-navy-600">It stops working the next time it connects to the internet. Sales already on it still upload. Use this for a lost phone or an old laptop.</p>
      </Modal>
    </div>
  );
}

function DeviceTab() {
  const { mode, email, signOut, startDemo, shop } = useSession();
  const sync = useSyncState();
  const toast = useToast();
  const [dev, setDev] = useState("");
  const outbox = useLiveQuery(() => db.outbox.toArray(), []) ?? [];
  useEffect(() => void getDeviceId().then(setDev), []);
  return (
    <div className="card p-6">
      <h2 className="text-lg font-bold">This device</h2>
      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
        <Info2 k="Mode" v={mode === "cloud" ? "Cloud (Supabase sync)" : "Demo (this device only)"} />
        <Info2 k="Signed in as" v={email ?? "—"} />
        <Info2 k="Shop code" v={shop?.code ?? "—"} />
        <Info2 k="Till / device ID" v={dev} />
        <Info2 k="Last synced" v={sync.lastSync ? fmtDateTime(sync.lastSync) : "—"} />
        <Info2 k="Waiting to upload" v={`${sync.pending} change(s)`} />
        <Info2 k="App version" v={APP_BUILD} />
      </dl>
      {outbox.some((o) => o.attempts > 0) && (
        <div className="mt-4 rounded-xl bg-coral-50 p-3 text-xs text-coral-700">
          {outbox.filter((o) => o.attempts > 0).slice(0, 3).map((o) => <div key={o.seq}><b>{o.type}</b>: {o.last_error}</div>)}
        </div>
      )}
      <div className="mt-5 flex flex-wrap gap-2">
        {mode === "cloud" && <Button variant="outline" loading={sync.syncing} onClick={() => void syncNow({ full: true })}><RefreshCw className="size-4" /> Sync now</Button>}
        {mode === "demo" && <Button variant="outline" onClick={async () => { if (confirm("Reset demo data?")) { await startDemo(); toast("Demo data reset"); } }}><Trash2 className="size-4" /> Reset demo data</Button>}
        <Button variant="ghost" className="!text-coral-600" onClick={() => void signOut()}><LogOut className="size-4" /> Sign out this device</Button>
      </div>
      <div className="mt-6 flex gap-3 rounded-2xl bg-sea-50 p-4 text-sm text-sea-800">
        <CloudUpload className="size-5 shrink-0" />
        <p><b>Works without internet.</b> Sales are saved on this device first and upload automatically when data/Wi-Fi returns. Don't clear the browser data while items are waiting to upload.</p>
      </div>
      <div className="mt-3 flex gap-3 rounded-2xl bg-navy-50 p-4 text-sm text-navy-600">
        <Cpu className="size-5 shrink-0" />
        <p><b>Install as an app:</b> in Chrome tap ⋮ → "Install app" / "Add to Home screen". TaadiPOS then opens full-screen like a normal app.</p>
      </div>
    </div>
  );
}
const Info2 = ({ k, v }: { k: string; v: string }) => (
  <div className="rounded-xl bg-navy-50/60 p-3"><dt className="text-xs font-semibold text-navy-400">{k}</dt><dd className="mt-0.5 font-semibold text-navy-800">{v}</dd></div>
);
