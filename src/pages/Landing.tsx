import { useState } from "react";
import { Link } from "react-router-dom";
import clsx from "clsx";
import { Apple, Coffee, Droplets, Milk, Package, ShoppingBag, ArrowRight, BatteryCharging, Bluetooth, BookUser, Check, ChevronDown, CloudOff, MessageCircle, Phone, Printer, ScanBarcode, ShieldCheck, Smartphone, Sparkles, TrendingUp, Users, Wallet, Zap } from "lucide-react";
import { CLOUD_CONFIGURED, EXTRA_DEVICE_FEE, OWNER_NAME, OWNER_PHONE, PLANS, type PlanKey } from "../lib/config";
import { supabase } from "../lib/supabase";
import { db } from "../db/db";
import { uuid } from "../lib/id";
import { Button, Logo } from "../components/ui";

const wa = (text: string) => `https://wa.me/${OWNER_PHONE}?text=${encodeURIComponent(text)}`;

export default function Landing() {
  return (
    <div className="min-h-dvh bg-white text-navy-900">
      <Nav />
      <Hero />
      <Trust />
      <Features />
      <Hardware />
      <Pricing />
      <HowItWorks />
      <Faq />
      <LeadForm />
      <Footer />
      <a href={wa("Hello, I want to know more about TaadiPOS for my shop.")} target="_blank" rel="noreferrer" aria-label="WhatsApp us"
        className="fixed bottom-5 right-5 z-40 grid size-14 place-items-center rounded-full bg-[#25D366] text-white shadow-[0_12px_30px_-8px_rgb(37_211_102/0.7)] transition hover:scale-105">
        <MessageCircle className="size-7" />
      </a>
    </div>
  );
}

function Nav() {
  return (
    <header className="absolute inset-x-0 top-0 z-30">
      <div className="mx-auto flex max-w-7xl items-center gap-6 px-5 py-5 lg:px-8">
        <Logo light />
        <nav className="ml-6 hidden gap-7 text-sm font-semibold text-navy-200 md:flex">
          <a href="#features" className="hover:text-white">Features</a>
          <a href="#hardware" className="hover:text-white">Printers & scanners</a>
          <a href="#pricing" className="hover:text-white">Pricing</a>
          <a href="#faq" className="hover:text-white">FAQ</a>
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <Link to="/app" className="hidden h-10 items-center rounded-xl px-4 text-sm font-semibold text-white hover:bg-white/10 sm:inline-flex">Shop login</Link>
          <a href="#demo" className="inline-flex h-10 items-center rounded-xl bg-gold-400 px-4 text-sm font-bold text-navy-950 hover:bg-gold-300">Free demo</a>
        </div>
      </div>
    </header>
  );
}

function Hero() {
  return (
    <section className="bg-ocean relative overflow-hidden pb-24 pt-32 text-white lg:pb-32 lg:pt-40">
      <div className="pointer-events-none absolute -right-40 -top-40 size-[34rem] rounded-full bg-sea-500/20 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-52 -left-20 size-[30rem] rounded-full bg-gold-400/10 blur-3xl" />
      <div className="relative mx-auto grid max-w-7xl items-center gap-14 px-5 lg:grid-cols-[1.05fr_1fr] lg:px-8">
        <div className="animate-slide-up">
          <span className="chip bg-white/10 text-sea-200 ring-1 ring-white/10"><Sparkles className="size-3.5 text-gold-300" /> Made in Takoradi, for Ghana's busy shops</span>
          <h1 className="mt-5 font-display text-4xl font-extrabold leading-[1.05] tracking-tight sm:text-5xl lg:text-6xl">
            Sell faster.<br />Know your money.<br /><span className="bg-gradient-to-r from-sea-300 via-sea-200 to-gold-300 bg-clip-text text-transparent">Even when ECG goes off.</span>
          </h1>
          <p className="mt-6 max-w-xl text-lg text-navy-200">
            TaadiPOS is the point-of-sale for provision shops, mini-marts, pharmacies, cosmetics and spare-parts shops. Scan, print receipts, take cash or MoMo, and track your stock, all from a phone, tablet or laptop.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <a href="#demo"><Button variant="gold" size="lg">Book a free demo <ArrowRight className="size-5" /></Button></a>
            <Link to="/demo"><Button size="lg" variant="outline" className="!border-white/20 !bg-white/5 !text-white hover:!bg-white/10">Try the demo</Button></Link>
          </div>
          <div className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-navy-200">
            {["14 days free", "No setup fee", "Pay monthly in cash", "We install it for you"].map((t) => <span key={t} className="flex items-center gap-1.5"><Check className="size-4 text-sea-300" /> {t}</span>)}
          </div>
        </div>
        <HeroMock />
      </div>
    </section>
  );
}

function HeroMock() {
  const items = [["Milo 400g Tin", 1, 52], ["Gino Tomato Paste", 3, 4.5], ["Frytol Oil 1L", 1, 38], ["Voltic Water 1.5L", 2, 6]] as const;
  const total = items.reduce((a, [, q, p]) => a + q * p, 0);
  return (
    <div className="relative mx-auto w-full max-w-md lg:max-w-none">
      <div className="relative rounded-[28px] bg-white/5 p-3 ring-1 ring-white/10 backdrop-blur">
        <div className="overflow-hidden rounded-[20px] bg-[#F3F6F9] text-navy-900">
          <div className="flex items-center justify-between bg-white px-4 py-3">
            <Logo size={26} />
            <span className="chip bg-emerald-50 text-emerald-700"><span className="size-1.5 rounded-full bg-emerald-500" /> Synced</span>
          </div>
          <div className="grid grid-cols-[1fr_1.1fr] gap-3 p-3">
            <div className="grid grid-cols-2 gap-2">
              {([[Milk, "#F5B700"], [Droplets, "#14a394"], [Apple, "#FF6B4A"], [Coffee, "#3b82f6"], [ShoppingBag, "#a855f7"], [Package, "#0B1F33"]] as const).map(([Ic, c], i) => (
                <div key={i} className="aspect-square rounded-xl bg-white p-2 shadow-sm">
                  <div className="grid h-2/3 place-items-center rounded-lg" style={{ background: `${c}18`, color: c }}><Ic className="size-6" /></div>
                  <div className="mt-1 h-1.5 w-3/4 rounded bg-navy-100" />
                </div>
              ))}
            </div>
            <div className="flex flex-col rounded-xl bg-white p-3 shadow-sm">
              <div className="text-xs font-bold uppercase tracking-wider text-navy-400">Current sale</div>
              <ul className="mt-2 flex-1 space-y-2 text-[13px]">
                {items.map(([n, q, p]) => <li key={n} className="flex justify-between"><span className="truncate"><b>{q}×</b> {n}</span><span className="tabular">{(q * p).toFixed(2)}</span></li>)}
              </ul>
              <div className="mt-3 flex justify-between border-t border-dashed border-navy-200 pt-2 font-display text-lg font-extrabold"><span>Total</span><span>₵{total.toFixed(2)}</span></div>
              <div className="mt-2 rounded-lg bg-sea-500 py-2 text-center text-sm font-bold text-white">Charge ₵{total.toFixed(2)}</div>
            </div>
          </div>
        </div>
      </div>
      <div className="absolute -left-6 bottom-10 hidden animate-pop rounded-2xl bg-white p-3 text-navy-900 shadow-[var(--shadow-lift)] sm:block">
        <div className="flex items-center gap-2"><span className="grid size-9 place-items-center rounded-xl bg-gold-50 text-gold-600"><Wallet className="size-5" /></span><div><div className="text-[11px] font-semibold text-navy-400">Today's sales</div><div className="font-display font-extrabold">GH₵ 3,482.50</div></div></div>
      </div>
      <div className="absolute -right-4 -top-5 hidden animate-pop rounded-2xl bg-white p-3 text-navy-900 shadow-[var(--shadow-lift)] sm:block">
        <div className="flex items-center gap-2"><span className="grid size-9 place-items-center rounded-xl bg-coral-50 text-coral-600"><CloudOff className="size-5" /></span><div><div className="text-[11px] font-semibold text-navy-400">No internet?</div><div className="text-sm font-bold">Still selling ✓</div></div></div>
      </div>
    </div>
  );
}

function Trust() {
  return (
    <section className="kente border-b border-navy-100 bg-white pb-7 pt-9">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-x-10 gap-y-3 px-5 text-sm font-semibold text-navy-400">
        <span>Built for shops in</span>
        {["Market Circle", "Anaji", "Effia", "Kwesimintsim", "Sekondi", "Tanokrom", "Apremdo"].map((a) => <span key={a} className="text-navy-700">{a}</span>)}
      </div>
    </section>
  );
}

const FEATURES = [
  { icon: Zap, t: "Super-fast checkout", d: "Scan a barcode or tap a product. Big buttons, quick cash keys, automatic change. Serve the queue in seconds." },
  { icon: CloudOff, t: "Works offline", d: "No data? Light off? Keep selling. Everything saves on the device and uploads when the network comes back." },
  { icon: Smartphone, t: "Cash & MoMo", d: "Take cash or MTN MoMo, Telecel Cash and AT Money. At closing, see exactly what should be in the drawer and in the MoMo wallet." },
  { icon: TrendingUp, t: "Know your profit", d: "Daily sales, best sellers, profit and an end-of-day cash-up report you can print or check from home." },
  { icon: ShieldCheck, t: "Stop staff leakages", d: "Every worker has a PIN. See who sold what. Only managers can give discounts, change prices or cancel sales." },
  { icon: BookUser, t: "Stock that counts itself", d: "Stock goes down with every sale. Get a warning before Milo or Indomie finishes. Restock in two taps." },
];

function Features() {
  return (
    <section id="features" className="mx-auto max-w-7xl px-5 py-24 lg:px-8">
      <div className="mx-auto max-w-2xl text-center">
        <span className="chip bg-sea-50 text-sea-700">Everything a busy shop needs</span>
        <h2 className="mt-4 font-display text-3xl font-extrabold tracking-tight sm:text-4xl">No more exercise books and guesswork</h2>
        <p className="mt-4 text-lg text-navy-500">Simple enough for any shop attendant. Powerful enough for a supermarket.</p>
      </div>
      <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map((f) => (
          <div key={f.t} className="card group p-7 transition hover:-translate-y-1 hover:shadow-[var(--shadow-lift)]">
            <span className="grid size-12 place-items-center rounded-2xl bg-sea-50 text-sea-600 transition group-hover:bg-sea-500 group-hover:text-white"><f.icon className="size-6" /></span>
            <h3 className="mt-5 text-lg font-bold">{f.t}</h3>
            <p className="mt-2 text-navy-500">{f.d}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function Hardware() {
  return (
    <section id="hardware" className="bg-navy-950 py-24 text-white">
      <div className="mx-auto grid max-w-7xl items-center gap-14 px-5 lg:grid-cols-2 lg:px-8">
        <div>
          <span className="chip bg-gold-400/15 text-gold-300">Use cheap hardware</span>
          <h2 className="mt-4 font-display text-3xl font-extrabold tracking-tight sm:text-4xl">Works with printers & scanners from AliExpress or Kingsway</h2>
          <p className="mt-4 text-lg text-navy-300">No expensive "special" machines. TaadiPOS talks directly to the thermal printers and barcode guns already sold in Ghana.</p>
          <ul className="mt-8 space-y-4">
            {[
              { i: Bluetooth, t: "Portable Bluetooth printers (58mm)", d: "Goojprt, PT-210, MTP-II, Xprinter: print from an Android phone or tablet." },
              { i: Printer, t: "USB counter printers (58/80mm)", d: "Xprinter XP-58 / XP-80 with automatic paper cutter and cash drawer kick." },
              { i: ScanBarcode, t: "Any barcode scanner", d: "USB, wireless or Bluetooth. Plug in and scan, with no setup. No scanner? Use the phone camera." },
              { i: BatteryCharging, t: "Phones, tablets, laptops", d: "Runs in Chrome. Install it like an app. Uses very little data." },
            ].map((x) => (
              <li key={x.t} className="flex gap-4">
                <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-white/5 text-sea-300 ring-1 ring-white/10"><x.i className="size-5" /></span>
                <div><div className="font-bold">{x.t}</div><div className="text-sm text-navy-300">{x.d}</div></div>
              </li>
            ))}
          </ul>
        </div>
        <div className="relative mx-auto w-full max-w-sm">
          <div className="rotate-2 rounded-2xl bg-white p-6 font-mono text-[13px] leading-relaxed text-navy-900 shadow-2xl" style={{ maskImage: "linear-gradient(to bottom, black 92%, transparent)" }}>
            <div className="text-center font-bold">AUNTIE ESI PROVISIONS</div>
            <div className="text-center text-xs">Market Circle, Takoradi · 024 555 1234</div>
            <div className="my-2 border-t border-dashed border-navy-300" />
            <div>Receipt: T1-0042 &nbsp; 14:32</div><div>Cashier: Kojo</div>
            <div className="my-2 border-t border-dashed border-navy-300" />
            {[["Peak Milk Tin x2", "14.00"], ["Indomie Chicken x5", "20.00"], ["Royal Aroma Rice 5kg", "120.00"], ["Key Soap x3", "18.00"]].map(([a, b]) => <div key={a} className="flex justify-between"><span>{a}</span><span>{b}</span></div>)}
            <div className="my-2 border-t border-dashed border-navy-300" />
            <div className="flex justify-between text-base font-bold"><span>TOTAL GHS</span><span>172.00</span></div>
            <div className="flex justify-between"><span>Cash</span><span>200.00</span></div>
            <div className="flex justify-between"><span>Change</span><span>28.00</span></div>
            <div className="my-2 border-t border-dashed border-navy-300" />
            <div className="text-center">Thank you! Come again.</div>
            <div className="text-center text-xs text-navy-400">Powered by TaadiPOS</div>
          </div>
        </div>
      </div>
    </section>
  );
}

function Pricing() {
  const keys = Object.keys(PLANS) as PlanKey[];
  return (
    <section id="pricing" className="mx-auto max-w-7xl px-5 py-24 lg:px-8">
      <div className="mx-auto max-w-2xl text-center">
        <span className="chip bg-gold-50 text-gold-600">Simple monthly rent</span>
        <h2 className="mt-4 font-display text-3xl font-extrabold tracking-tight sm:text-4xl">Pay in cash. Cancel anytime.</h2>
        <p className="mt-4 text-lg text-navy-500">We come to your shop to set up and to collect each month. No bank card needed. First 14 days free.</p>
      </div>
      <div className="mt-14 grid gap-5 lg:grid-cols-3">
        {keys.map((k) => {
          const p = PLANS[k];
          const hot = k === "standard";
          return (
            <div key={k} className={clsx("relative flex flex-col rounded-3xl p-8", hot ? "bg-ocean text-white shadow-[var(--shadow-lift)] lg:-mt-4 lg:mb-[-1rem]" : "card")}>
              {hot && <span className="absolute -top-3 left-8 chip bg-gold-400 text-navy-950">Most popular</span>}
              <h3 className="text-lg font-bold">{p.name}</h3>
              <p className={clsx("text-sm", hot ? "text-navy-200" : "text-navy-400")}>{p.blurb}</p>
              <div className="mt-5 font-display text-5xl font-extrabold">₵{p.fee}<span className={clsx("text-base font-semibold", hot ? "text-navy-300" : "text-navy-400")}>/month</span></div>
              <ul className="mt-6 flex-1 space-y-3 text-sm">
                {[`${p.tills} device${p.tills > 1 ? "s" : ""} (phone, tablet or laptop)`, `Up to ${p.staff} staff PINs`, "Unlimited products & sales", "Offline mode + cloud backup", "Receipt printer & scanner support", "Cash + MoMo, crates & packs, expiry alerts", k === "starter" ? "WhatsApp support" : "Priority support & stock reports", ...(k === "supermarket" ? ["Multi-till sync & manager reports", "On-site staff training"] : [])].map((f) => (
                  <li key={f} className="flex gap-2"><Check className={clsx("size-5 shrink-0", hot ? "text-gold-300" : "text-sea-500")} /> {f}</li>
                ))}
              </ul>
              <p className={clsx("mt-6 text-xs", hot ? "text-navy-300" : "text-navy-400")}>Extra device: ₵{EXTRA_DEVICE_FEE}/month each.</p>
              <a href="#demo" className="mt-3"><Button className="w-full" size="lg" variant={hot ? "gold" : "dark"}>Start 14-day free trial</Button></a>
            </div>
          );
        })}
      </div>
      <p className="mt-8 text-center text-sm text-navy-400">Need a printer or scanner? We can supply a starter kit (58mm Bluetooth printer + scanner) at cost.</p>
    </section>
  );
}

function HowItWorks() {
  const steps = [
    { t: "Book a demo", d: "Call, WhatsApp or fill the form. We visit your shop in Takoradi/Sekondi." },
    { t: "We set it up", d: "We enter your products, connect your printer & scanner and train your staff. Free." },
    { t: "Sell & grow", d: "Start selling the same day. Pay the monthly rent in cash when we visit." },
  ];
  return (
    <section className="bg-[#F3F6F9] py-24">
      <div className="mx-auto max-w-7xl px-5 lg:px-8">
        <h2 className="text-center font-display text-3xl font-extrabold tracking-tight sm:text-4xl">Up and running in one day</h2>
        <div className="mt-14 grid gap-6 md:grid-cols-3">
          {steps.map((s, i) => (
            <div key={s.t} className="card p-7">
              <span className="font-display text-5xl font-extrabold text-sea-200">0{i + 1}</span>
              <h3 className="mt-3 text-lg font-bold">{s.t}</h3>
              <p className="mt-2 text-navy-500">{s.d}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

const FAQS = [
  ["What if there's no internet or light?", "TaadiPOS keeps working. Sales are saved on the phone/tablet/laptop and sync automatically once you have data again. A charged tablet and a Bluetooth printer can run all day on battery."],
  ["What devices do I need?", "Any Android phone/tablet (Chrome) or a Windows laptop. A thermal receipt printer and barcode scanner are optional but recommended for busy shops."],
  ["How do I pay?", "Monthly, in cash. We visit your shop to collect and give you a receipt. You can also pay several months at once."],
  ["What happens if I don't pay on time?", "You get reminders and a 3-day grace period. After that the till pauses until payment. Your data is never deleted."],
  ["Can I see my sales from home?", "Yes. Log in on your own phone to see today's sales, profit and stock from anywhere."],
  ["Is my data safe?", "Every shop's data is private and backed up in the cloud. Staff PINs and manager-only actions protect against theft."],
];

function Faq() {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <section id="faq" className="mx-auto max-w-3xl px-5 py-24">
      <h2 className="text-center font-display text-3xl font-extrabold tracking-tight sm:text-4xl">Questions shop owners ask</h2>
      <div className="mt-10 space-y-3">
        {FAQS.map(([q, a], i) => (
          <div key={q} className="card overflow-hidden">
            <button onClick={() => setOpen(open === i ? null : i)} className="flex w-full items-center justify-between gap-4 p-5 text-left font-bold">
              {q}<ChevronDown className={clsx("size-5 shrink-0 text-navy-400 transition", open === i && "rotate-180")} />
            </button>
            {open === i && <p className="px-5 pb-5 text-navy-500">{a}</p>}
          </div>
        ))}
      </div>
    </section>
  );
}

function LeadForm() {
  const [f, setF] = useState({ name: "", phone: "", business: "", area: "", message: "" });
  const [state, setState] = useState<"idle" | "sending" | "done" | "error">("idle");
  const [err, setErr] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (f.name.trim().length < 2 || f.phone.replace(/\D/g, "").length < 9) { setErr("Please enter your name and a valid phone number."); return; }
    setErr(""); setState("sending");
    try {
      if (CLOUD_CONFIGURED && supabase) {
        const { error } = await supabase.from("leads").insert({ ...f, phone: f.phone.trim() });
        if (error) throw error;
      } else {
        await db.leads.add({ id: uuid(), ...f, status: "new", created_at: new Date().toISOString() });
      }
      setState("done");
    } catch (e2) { setErr((e2 as Error).message); setState("error"); }
  };
  return (
    <section id="demo" className="bg-ocean py-24 text-white">
      <div className="mx-auto grid max-w-6xl gap-12 px-5 lg:grid-cols-2 lg:px-8">
        <div>
          <h2 className="font-display text-3xl font-extrabold tracking-tight sm:text-4xl">Book a free demo at your shop</h2>
          <p className="mt-4 text-lg text-navy-200">We'll come and show you TaadiPOS working with your own products. No pressure, no commitment.</p>
          <div className="mt-8 space-y-3">
            <a href={wa("Hello, I want a free TaadiPOS demo at my shop.")} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-2xl bg-white/5 p-4 ring-1 ring-white/10 hover:bg-white/10"><MessageCircle className="size-6 text-[#25D366]" /><div><div className="font-bold">WhatsApp</div><div className="text-sm text-navy-300">Fastest reply</div></div></a>
            <a href={`tel:+${OWNER_PHONE}`} className="flex items-center gap-3 rounded-2xl bg-white/5 p-4 ring-1 ring-white/10 hover:bg-white/10"><Phone className="size-6 text-sea-300" /><div><div className="font-bold">Call {OWNER_NAME}</div><div className="text-sm text-navy-300">+{OWNER_PHONE}</div></div></a>
            <div className="flex items-center gap-3 rounded-2xl bg-white/5 p-4 ring-1 ring-white/10"><Users className="size-6 text-gold-300" /><div><div className="font-bold">Serving Takoradi & Sekondi</div><div className="text-sm text-navy-300">Market Circle · Anaji · Effia · Kwesimintsim · Tanokrom and more</div></div></div>
          </div>
        </div>
        <div className="rounded-3xl bg-white p-7 text-navy-900 shadow-[var(--shadow-lift)]">
          {state === "done" ? (
            <div className="grid h-full place-items-center py-10 text-center">
              <div>
                <span className="mx-auto grid size-16 place-items-center rounded-full bg-sea-50 text-sea-600"><Check className="size-8" /></span>
                <h3 className="mt-4 font-display text-2xl font-extrabold">Medaase! 🙏</h3>
                <p className="mt-2 text-navy-500">We've received your request and will call you within 24 hours.</p>
              </div>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block"><span className="label">Your name *</span><input className="input" value={f.name} onChange={set("name")} autoComplete="name" /></label>
                <label className="block"><span className="label">Phone / WhatsApp *</span><input className="input" value={f.phone} onChange={set("phone")} inputMode="tel" autoComplete="tel" placeholder="024 000 0000" /></label>
                <label className="block"><span className="label">Type of shop</span>
                  <select className="input" value={f.business} onChange={set("business")}>
                    <option value="">Choose…</option>
                    {["Provision shop", "Mini-mart / Supermarket", "Pharmacy / Chemical shop", "Cosmetics & beauty", "Boutique / Fashion", "Spare parts / Hardware", "Phone accessories", "Restaurant / Drinking spot", "Other"].map((o) => <option key={o}>{o}</option>)}
                  </select>
                </label>
                <label className="block"><span className="label">Area</span><input className="input" value={f.area} onChange={set("area")} placeholder="e.g. Anaji" /></label>
              </div>
              <label className="block"><span className="label">Anything else?</span><textarea className="input min-h-24 py-3" value={f.message} onChange={set("message")} placeholder="e.g. I have 2 workers and about 300 products" /></label>
              {err && <p className="rounded-xl bg-coral-50 p-3 text-sm text-coral-700">{err}</p>}
              <Button className="w-full" size="lg" variant="gold" loading={state === "sending"}>Request my free demo <ArrowRight className="size-5" /></Button>
              <p className="text-center text-xs text-navy-400">We'll only use your number to arrange the demo.</p>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="bg-navy-950 py-12 text-navy-300">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-6 px-5 lg:px-8">
        <Logo light />
        <p className="text-sm">Point-of-sale for Ghana's busy shops. Proudly made in Takoradi 🇬🇭</p>
        <div className="ml-auto flex gap-5 text-sm">
          <Link to="/app" className="hover:text-white">Shop login</Link>
          <Link to="/privacy" className="hover:text-white">Your data &amp; privacy</Link>
          <Link to="/admin" className="hover:text-white">Admin</Link>
          <a href="#pricing" className="hover:text-white">Pricing</a>
        </div>
        <p className="w-full text-xs text-navy-500">© {new Date().getFullYear()} TaadiPOS. All rights reserved.</p>
      </div>
    </footer>
  );
}
