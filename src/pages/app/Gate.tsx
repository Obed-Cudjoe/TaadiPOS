import { useApplyUpdateWhenIdle } from "../../lib/pwa";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import clsx from "clsx";
import { Delete, Lock, LogOut, MessageCircle, RefreshCw, ShieldCheck, Store, WifiOff } from "lucide-react";
import { useSession } from "../../lib/session";
import { CLOUD_CONFIGURED, OWNER_NAME, OWNER_PHONE } from "../../lib/config";
import { Button, Field, Logo, useToast } from "../../components/ui";
import { fmtDate, initials, cedi } from "../../lib/format";
import { saveStaff } from "../../db/actions";
import { pinWaitSeconds } from "../../lib/pin";
import { syncNow } from "../../db/sync";

function Frame({ children, wide }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="bg-ocean relative flex min-h-dvh items-center justify-center overflow-hidden p-4">
      <div className="kente absolute inset-x-0 top-0 h-1.5 opacity-90" />
      <div className={clsx("relative w-full animate-slide-up", wide ? "max-w-3xl" : "max-w-md")}>{children}</div>
    </div>
  );
}

// ------------------------------------------------------------------ Shop login
export function LoginScreen() {
  useApplyUpdateWhenIdle();
  const { signIn } = useSession();
  const toast = useToast();
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState<"" | "login">("");
  const [err, setErr] = useState("");

  const login = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(""); setBusy("login");
    try { await signIn(email, pw); toast("Welcome! Your shop data is downloaded."); }
    catch (x) { setErr((x as Error).message); }
    finally { setBusy(""); }
  };

  return (
    <Frame>
      <div className="mb-8 flex flex-col items-center text-center">
        <Logo light size={52} />
        <p className="mt-3 text-sm text-navy-200">Point of sale for busy shops in Takoradi</p>
      </div>
      <div className="rounded-3xl bg-white p-7 shadow-[var(--shadow-lift)]">
        <h1 className="font-display text-2xl font-extrabold text-navy-900">Open your till</h1>
        <p className="mt-1 text-sm text-navy-400">Sign in once on this device with the shop login we gave you.</p>
        {CLOUD_CONFIGURED ? (
          <form onSubmit={login} className="mt-6 space-y-4">
            <Field label="Shop email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="auntieesi@taadipos.com" />
            <Field label="Password" type="password" autoComplete="current-password" required value={pw} onChange={(e) => setPw(e.target.value)} placeholder="••••••••" error={err} />
            <Button className="w-full" size="lg" loading={busy === "login"}><Store className="size-5" /> Sign in to shop</Button>
          </form>
        ) : (
          <div className="mt-5 rounded-2xl bg-gold-50 p-4 text-sm text-gold-600 ring-1 ring-gold-200">
            <b>Cloud not connected yet.</b> Add your Supabase keys in <code>.env.local</code> (see README) to enable shop logins. Meanwhile, use the <Link to="/demo" className="font-bold underline">demo shop</Link>.
          </div>
        )}
        <p className="mt-5 text-center text-xs text-navy-400">No login yet? Ask TaadiPOS to set up your shop.</p>
      </div>
      <p className="mt-6 text-center text-sm text-navy-300"><Link to="/" className="hover:text-white">← Back to website</Link></p>
    </Frame>
  );
}

// ------------------------------------------------------------------ Staff PIN pad
export function PinScreen() {
  useApplyUpdateWhenIdle();
  const { shop, staffList, unlock, signOut, mode } = useSession();
  const [pin, setPin] = useState("");
  const [shake, setShake] = useState(false);
  const [wait, setWait] = useState(() => pinWaitSeconds());
  const navigate = useNavigate();

  // Count down a lock-out after too many wrong PINs
  useEffect(() => {
    if (wait <= 0) return;
    const i = setInterval(() => setWait(pinWaitSeconds()), 1000);
    return () => clearInterval(i);
  }, [wait]);

  useEffect(() => {
    if (pin.length < 4) return;
    if (pinWaitSeconds() > 0) { setPin(""); setWait(pinWaitSeconds()); return; }
    void (async () => {
      const ok = await unlock(pin);
      // Each person goes to their own home: owners/managers → Owner panel, cashiers → till.
      if (ok) navigate("/app", { replace: true });
      if (!ok) { setShake(true); setWait(pinWaitSeconds()); setTimeout(() => { setShake(false); setPin(""); }, 450); }
    })();
  }, [pin, unlock, navigate]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) setPin((p) => (p.length < 4 ? p + e.key : p));
      if (e.key === "Backspace") setPin((p) => p.slice(0, -1));
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  if (staffList.length === 0) return <CreateOwnerPin />;

  return (
    <Frame wide>
      <div className="grid overflow-hidden rounded-3xl bg-white shadow-[var(--shadow-lift)] md:grid-cols-[1fr_1.1fr]">
        <div className="bg-navy-900 p-7 text-white">
          <Logo light />
          <h1 className="mt-8 font-display text-2xl font-extrabold">{shop?.name}</h1>
          <p className="text-sm text-navy-300">{shop?.address || shop?.area}</p>
          <p className="mt-8 text-xs font-semibold uppercase tracking-wider text-navy-400">On duty today</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {staffList.map((s) => (
              <span key={s.id} className="flex items-center gap-2 rounded-full bg-white/8 py-1 pl-1 pr-3 text-sm ring-1 ring-white/10">
                <span className="grid size-7 place-items-center rounded-full bg-sea-500 text-[11px] font-bold">{initials(s.name)}</span>{s.name}
              </span>
            ))}
          </div>
          {mode === "demo" && <p className="mt-8 rounded-xl bg-gold-400/15 p-3 text-xs text-gold-200 ring-1 ring-gold-400/30">Demo PINs — Owner 1234 · Manager 2222 · Cashier 0000</p>}
          <button onClick={() => void signOut()} className="mt-8 inline-flex items-center gap-1.5 text-xs font-semibold text-navy-300 hover:text-white"><LogOut className="size-3.5" /> Sign this device out</button>
        </div>
        <div className="flex flex-col items-center p-7">
          <div className="grid size-12 place-items-center rounded-2xl bg-sea-50 text-sea-600"><Lock className="size-6" /></div>
          <h2 className="mt-3 font-display text-xl font-extrabold">Enter your PIN</h2>
          {wait > 0
            ? <p className="mt-1 rounded-full bg-coral-50 px-3 py-1 text-sm font-semibold text-coral-600">Too many wrong PINs. Try again in {wait >= 60 ? `${Math.ceil(wait / 60)} min` : `${wait} s`}</p>
            : <p className="text-sm text-navy-400">4-digit staff PIN</p>}
          <div className={clsx("my-6 flex gap-3", shake && "animate-[pop_0.1s_ease-in-out_3]")}>
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className={clsx("size-4 rounded-full transition", shake ? "bg-coral-500" : i < pin.length ? "scale-110 bg-sea-500" : "bg-navy-100")} />
            ))}
          </div>
          <div className="grid w-full max-w-[290px] grid-cols-3 gap-3">
            {["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "del"].map((k) =>
              k === "" ? <span key="blank" /> : (
                <button key={k} onClick={() => setPin((p) => (k === "del" ? p.slice(0, -1) : p.length < 4 ? p + k : p))}
                  className="grid h-16 place-items-center rounded-2xl bg-navy-50 font-display text-2xl font-bold text-navy-800 transition hover:bg-navy-100 active:scale-95">
                  {k === "del" ? <Delete className="size-6" /> : k}
                </button>
              ))}
          </div>
        </div>
      </div>
    </Frame>
  );
}

function CreateOwnerPin() {
  const { shop } = useSession();
  const toast = useToast();
  const [name, setName] = useState(shop?.owner_name ?? "");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Frame>
      <div className="rounded-3xl bg-white p-7 shadow-[var(--shadow-lift)]">
        <ShieldCheck className="size-10 text-sea-500" />
        <h1 className="mt-3 font-display text-2xl font-extrabold">Set up the owner PIN</h1>
        <p className="mt-1 text-sm text-navy-400">First time on {shop?.name}. Create the owner's 4-digit PIN. You can add cashiers later in Settings.</p>
        <div className="mt-5 space-y-4">
          <Field label="Owner name" value={name} onChange={(e) => setName(e.target.value)} />
          <Field label="4-digit PIN" inputMode="numeric" maxLength={4} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} />
          <Button className="w-full" size="lg" loading={busy} disabled={!name || pin.length !== 4} onClick={async () => {
            setBusy(true);
            try { await saveStaff({ shop_id: shop!.id, name, role: "owner", pin }); toast("Owner PIN created. Enter it to start."); }
            catch (e) { toast((e as Error).message, "error"); } finally { setBusy(false); }
          }}>Save PIN</Button>
        </div>
      </div>
    </Frame>
  );
}

// ------------------------------------------------------------------ Rent lock screen
export function LockedScreen() {
  useApplyUpdateWhenIdle();
  const { shop, rent, signOut, lockTill } = useSession();
  const [busy, setBusy] = useState(false);
  return (
    <Frame>
      <div className="rounded-3xl bg-white p-7 text-center shadow-[var(--shadow-lift)]">
        <div className="mx-auto grid size-16 place-items-center rounded-3xl bg-coral-50 text-coral-600"><Lock className="size-8" /></div>
        <h1 className="mt-4 font-display text-2xl font-extrabold">{rent?.suspended ? "This till is paused" : "Monthly rent is overdue"}</h1>
        <p className="mt-2 text-sm text-navy-500">
          {shop?.name}'s TaadiPOS subscription {rent?.suspended ? "has been paused" : `ended on ${shop ? fmtDate(shop.paid_until) : ""}`}.
          Your sales records are safe. Pay <b>{cedi(shop?.monthly_fee)}</b> in cash to reopen the till.
        </p>
        <div className="mt-6 grid gap-2">
          <a href={`https://wa.me/${OWNER_PHONE}?text=${encodeURIComponent(`Hello, I want to pay TaadiPOS rent for ${shop?.name} (${shop?.code}).`)}`} target="_blank" rel="noreferrer"
            className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-[#25D366] font-semibold text-white hover:brightness-95">
            <MessageCircle className="size-5" /> WhatsApp {OWNER_NAME}
          </a>
          <a href={`tel:+${OWNER_PHONE}`} className="inline-flex h-12 items-center justify-center rounded-xl border border-navy-200 font-semibold text-navy-700 hover:bg-navy-50">Call +{OWNER_PHONE}</a>
          <Button variant="soft" loading={busy} onClick={async () => { setBusy(true); await syncNow(); setBusy(false); }}>
            <RefreshCw className="size-4" /> I have paid — check again
          </Button>
        </div>
        <p className="mt-4 flex items-center justify-center gap-1.5 text-xs text-navy-400"><WifiOff className="size-3.5" /> Needs internet to confirm payment</p>
        <div className="mt-5 flex justify-center gap-4 text-xs font-semibold text-navy-400">
          <button onClick={lockTill} className="hover:text-navy-700">Switch user</button>
          <button onClick={() => void signOut()} className="hover:text-navy-700">Sign out</button>
        </div>
      </div>
    </Frame>
  );
}

export function Splash() {
  return (
    <div className="bg-ocean grid min-h-dvh place-items-center">
      <div className="animate-pulse"><Logo light size={56} /></div>
    </div>
  );
}
