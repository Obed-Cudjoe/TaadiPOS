import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertTriangle, ArrowRight, CloudOff, LogOut, PlayCircle, RotateCcw, ScanBarcode, ShieldCheck, Store } from "lucide-react";
import { useSession } from "../lib/session";
import { Button, Logo } from "../components/ui";

/**
 * /demo — the sales-pitch demo shop ("Auntie Esi Provisions" with sample products).
 * Kept OFF the real shop login screen so cashiers can't start it by mistake.
 * Demo data lives only in this browser and is never uploaded.
 */
export default function DemoStart() {
  const { ready, mode, shop, startDemo, exitDemo } = useSession();
  const navigate = useNavigate();
  const [busy, setBusy] = useState<"" | "start" | "exit">("");

  const open = async (fresh: boolean) => {
    setBusy("start");
    if (fresh) await startDemo();
    navigate("/app");
  };

  return (
    <div className="bg-ocean relative flex min-h-dvh items-center justify-center overflow-hidden p-4">
      <div className="kente absolute inset-x-0 top-0 h-1.5 opacity-90" />
      <div className="relative w-full max-w-md animate-slide-up">
        <div className="mb-8 flex flex-col items-center text-center">
          <Logo light size={52} />
          <p className="mt-3 text-sm text-navy-200">Point of sale for busy shops in Takoradi</p>
        </div>

        <div className="rounded-3xl bg-white p-7 shadow-[var(--shadow-lift)]">
          {!ready ? (
            <p className="py-6 text-center text-sm text-navy-400">Loading…</p>
          ) : mode === "cloud" ? (
            // SAFETY: this device is a real shop till. Starting the demo would remove the shop from it.
            <>
              <span className="chip bg-coral-50 text-coral-600"><AlertTriangle className="size-3.5" /> Real shop device</span>
              <h1 className="mt-3 font-display text-2xl font-extrabold text-navy-900">The demo can't open here</h1>
              <p className="mt-2 text-sm text-navy-500">
                This device is signed in to <b>{shop?.name ?? "a shop"}</b>. Opening the demo would take the real shop off this device.
                Please try the demo on a different phone or browser.
              </p>
              <Link to="/app"><Button className="mt-6 w-full" size="lg"><Store className="size-5" /> Back to {shop?.name ?? "the till"}</Button></Link>
            </>
          ) : (
            <>
              <span className="chip bg-gold-50 text-gold-600"><PlayCircle className="size-3.5" /> Demo shop</span>
              <h1 className="mt-3 font-display text-2xl font-extrabold text-navy-900">Try TaadiPOS for free</h1>
              <p className="mt-1 text-sm text-navy-500">
                A sample provision shop, <b>Auntie Esi Provisions</b>, already full of products and two weeks of sales. Sell, print, and see the owner's reports.
              </p>
              <ul className="mt-5 space-y-2.5 text-sm text-navy-600">
                <li className="flex gap-2.5"><ScanBarcode className="size-5 shrink-0 text-sea-500" /> Tap or scan products, take cash or MoMo, print a receipt.</li>
                <li className="flex gap-2.5"><CloudOff className="size-5 shrink-0 text-sea-500" /> Works with data off. Everything stays on this device only.</li>
                <li className="flex gap-2.5"><ShieldCheck className="size-5 shrink-0 text-sea-500" /> Nothing is sent online. You can reset it at any time.</li>
              </ul>

              <div className="mt-5 rounded-2xl bg-navy-50 p-4 text-sm">
                <div className="mb-2 text-xs font-bold uppercase tracking-wider text-navy-400">PINs for the demo</div>
                <div className="grid grid-cols-3 gap-2 text-center">
                  {[["Owner", "1234"], ["Manager", "2222"], ["Cashier", "0000"]].map(([r, p]) => (
                    <div key={r} className="rounded-xl bg-white p-2 ring-1 ring-navy-100">
                      <div className="text-[11px] font-semibold text-navy-400">{r}</div>
                      <div className="font-mono text-lg font-extrabold tracking-widest text-navy-900">{p}</div>
                    </div>
                  ))}
                </div>
              </div>

              {mode === "demo" ? (
                <div className="mt-6 space-y-2">
                  <Button className="w-full" size="lg" variant="gold" loading={busy === "start"} onClick={() => open(false)}>
                    Continue the demo <ArrowRight className="size-5" />
                  </Button>
                  <div className="grid grid-cols-2 gap-2">
                    <Button variant="outline" disabled={!!busy} onClick={() => open(true)}><RotateCcw className="size-4" /> Start fresh</Button>
                    <Button variant="outline" loading={busy === "exit"} onClick={async () => { setBusy("exit"); await exitDemo(); setBusy(""); navigate("/app"); }}>
                      <LogOut className="size-4" /> Exit demo
                    </Button>
                  </div>
                </div>
              ) : (
                <Button className="mt-6 w-full" size="lg" variant="gold" loading={busy === "start"} onClick={() => open(true)}>
                  <PlayCircle className="size-5" /> Open the demo shop
                </Button>
              )}
            </>
          )}
        </div>
        <p className="mt-6 text-center text-sm text-navy-300">
          <Link to="/" className="hover:text-white">← Website</Link> · <a href="/#demo" className="hover:text-white">Book a visit to your shop</a>
        </p>
      </div>
    </div>
  );
}
