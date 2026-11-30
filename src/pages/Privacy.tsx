import { Link } from "react-router-dom";
import { Check, Download, KeyRound, Lock, MessageCircle, ShieldCheck, X } from "lucide-react";
import { Logo } from "../components/ui";
import { OWNER_NAME, OWNER_PHONE } from "../lib/config";
import { CAN, CANNOT, PROMISES } from "../lib/privacyText";

/** Public page: "Your data & privacy". Plain words for shop owners in Takoradi. */
export default function Privacy() {
  return (
    <div className="min-h-dvh bg-[#F4F2EC]">
      <header className="bg-ocean text-white">
        <div className="kente h-1.5 opacity-90" />
        <div className="mx-auto flex max-w-4xl items-center justify-between px-5 py-5">
          <Link to="/"><Logo light /></Link>
          <Link to="/app" className="rounded-full bg-white/10 px-4 py-2 text-sm font-semibold ring-1 ring-white/20 hover:bg-white/20">Shop login</Link>
        </div>
        <div className="mx-auto max-w-4xl px-5 pb-12 pt-4">
          <span className="chip bg-white/10 text-sea-200"><ShieldCheck className="size-3.5" /> Your data &amp; privacy</span>
          <h1 className="mt-3 font-display text-3xl font-extrabold sm:text-4xl">Your shop. Your data. Your passwords.</h1>
          <p className="mt-3 max-w-2xl text-navy-200">Renting TaadiPOS shouldn't mean trusting us with your business blindly. Here is exactly what we can and can't do, in plain words.</p>
        </div>
      </header>

      <main className="mx-auto -mt-6 max-w-4xl space-y-6 px-5 pb-16">
        <section className="grid gap-4 md:grid-cols-2">
          <div className="card p-6">
            <h2 className="flex items-center gap-2 font-display text-lg font-extrabold text-coral-600"><X className="size-5" /> TaadiPOS can NOT</h2>
            <ul className="mt-4 space-y-4">
              {CANNOT.map((x) => <li key={x.t}><b className="block text-navy-900">{x.t}</b><span className="text-sm text-navy-500">{x.d}</span></li>)}
            </ul>
          </div>
          <div className="card p-6">
            <h2 className="flex items-center gap-2 font-display text-lg font-extrabold text-sea-700"><Check className="size-5" /> TaadiPOS CAN</h2>
            <ul className="mt-4 space-y-4">
              {CAN.map((x) => <li key={x.t}><b className="block text-navy-900">{x.t}</b><span className="text-sm text-navy-500">{x.d}</span></li>)}
            </ul>
            <p className="mt-5 rounded-xl bg-navy-50 p-3 text-xs text-navy-500">Being honest: like any online system, the people who run the database could technically read stored records. That's why we keep the promises below in writing, in your rental agreement.</p>
          </div>
        </section>

        <section className="card p-6">
          <h2 className="font-display text-lg font-extrabold">Our promises</h2>
          <ul className="mt-3 space-y-2">
            {PROMISES.map((p) => <li key={p} className="flex gap-2 text-navy-700"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-sea-600" />{p}</li>)}
          </ul>
        </section>

        <section className="card p-6">
          <h2 className="font-display text-lg font-extrabold">How your login works</h2>
          <ol className="mt-4 grid gap-4 sm:grid-cols-3">
            <li className="rounded-2xl bg-navy-50/70 p-4"><KeyRound className="size-5 text-gold-600" /><b className="mt-2 block">1. One-time password</b><span className="text-sm text-navy-500">We give you your shop email and a temporary password. It works once.</span></li>
            <li className="rounded-2xl bg-navy-50/70 p-4"><Lock className="size-5 text-sea-600" /><b className="mt-2 block">2. You choose yours</b><span className="text-sm text-navy-500">At first sign-in you must choose your own password, then your own 4-digit PIN. Only you know them.</span></li>
            <li className="rounded-2xl bg-navy-50/70 p-4"><ShieldCheck className="size-5 text-coral-600" /><b className="mt-2 block">3. You stay in control</b><span className="text-sm text-navy-500">Change your password or sign out all other phones any time in Settings → Privacy &amp; security.</span></li>
          </ol>
          <p className="mt-4 text-sm text-navy-500">Your cashiers only get a PIN that <b>you</b> create. They can't see your password, your profit or your settings.</p>
        </section>

        <section className="card flex flex-wrap items-center gap-4 p-6">
          <Download className="size-8 text-sea-600" />
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-lg font-extrabold">Take your data with you</h2>
            <p className="text-sm text-navy-500">Owners can download all products and sales as Excel-ready files any time: Settings → Privacy &amp; security → Download my data.</p>
          </div>
        </section>

        <section className="card p-6 text-sm text-navy-600">
          <h2 className="font-display text-lg font-extrabold text-navy-900">Questions, or want your data deleted?</h2>
          <p className="mt-2">Talk to {OWNER_NAME} in Takoradi. We reply on WhatsApp.</p>
          <a href={`https://wa.me/${OWNER_PHONE}?text=${encodeURIComponent("Hello, I have a question about my TaadiPOS data.")}`} target="_blank" rel="noreferrer"
            className="mt-3 inline-flex h-11 items-center gap-2 rounded-xl bg-[#25D366] px-4 font-semibold text-white"><MessageCircle className="size-4" /> WhatsApp 0{OWNER_PHONE.replace(/^233/, "")}</a>
          <p className="mt-4 text-xs text-navy-400">Technical details: data travels over encrypted connections (HTTPS) and is stored encrypted at rest by our database provider, Supabase (EU servers). Each shop can only ever read its own records; this is enforced by the database itself. Last updated November 2026.</p>
        </section>
      </main>
    </div>
  );
}
