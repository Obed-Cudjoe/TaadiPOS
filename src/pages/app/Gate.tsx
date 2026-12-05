import { useApplyUpdateWhenIdle } from "../../lib/pwa";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import clsx from "clsx";
import { CloudUpload, Delete, Eye, EyeOff, KeyRound, Lock, LogOut, MessageCircle, MonitorSmartphone, RefreshCw, ShieldCheck, Store, WifiOff } from "lucide-react";
import { useSession } from "../../lib/session";
import { CLOUD_CONFIGURED, EXTRA_DEVICE_FEE, OWNER_NAME, OWNER_PHONE, PLANS } from "../../lib/config";
import { checkDevice, removeDevice, type DeviceRow, type DeviceStatus } from "../../lib/devices";
import { verifyPin } from "../../lib/pin";
import { Button, Field, Logo, useToast } from "../../components/ui";
import { fmtDate, fmtDateTime, initials, cedi } from "../../lib/format";
import { logAudit, saveStaff } from "../../db/actions";
import { pinWaitSeconds } from "../../lib/pin";
import { syncNow } from "../../db/sync";
import { APP_BUILD } from "../../lib/version";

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
  const { signIn, signedOutRemotely } = useSession();
  const toast = useToast();
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState<"" | "login">("");
  const [err, setErr] = useState("");

  const login = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    if (!navigator.onLine) { setErr("No internet. Signing in needs data or Wi-Fi (only the first time on a phone). Connect and try again."); return; }
    setBusy("login");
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
        <p className="mt-1 text-sm text-navy-400">Sign in once on this device with your shop login.</p>
        {signedOutRemotely && (
          <p className="mt-4 rounded-2xl bg-gold-50 p-3 text-sm text-gold-700 ring-1 ring-gold-200">
            <b>This device was signed out</b> from another device, or the password was changed. Sign in again with the new password. Sales not yet uploaded are kept and will upload after you sign in.
          </p>
        )}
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
        <p className="mt-5 text-center text-xs text-navy-400">No login yet? Ask TaadiPOS to set up your shop. · <Link to="/privacy" className="font-semibold text-sea-600 hover:underline">Your data &amp; privacy</Link></p>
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
          <p className="mt-2 text-[11px] text-navy-400">Version {APP_BUILD}</p>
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

// ------------------------------------------------------------------ Choose your own password
/** Shared by the first-sign-in screen and Settings → Privacy & security. */
export function NewPasswordForm({ submitLabel, defaultSignOutOthers, onDone }: { submitLabel: string; defaultSignOutOthers: boolean; onDone: () => void }) {
  const { changePassword, email } = useSession();
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [show, setShow] = useState(false);
  const [others, setOthers] = useState(defaultSignOutOthers);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const strong = pw.length >= 10 ? 3 : pw.length >= 8 ? (/\d/.test(pw) && /[a-z]/i.test(pw) ? 2 : 1) : 0;
  return (
    <form className="space-y-4" onSubmit={async (e) => {
      e.preventDefault(); setErr("");
      if (pw.length < 8) return setErr("Use at least 8 characters");
      if (email && pw.toLowerCase().includes(email.split("@")[0]!.toLowerCase())) return setErr("Don't use the shop email in the password");
      if (/^(\d)\1+$|^(12345678|password|taadipos)/i.test(pw)) return setErr("That password is too easy to guess");
      if (pw !== pw2) return setErr("The two passwords don't match");
      setBusy(true);
      try { await changePassword(pw, others); setPw(""); setPw2(""); onDone(); }
      catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
    }}>
      <input type="email" autoComplete="username" value={email ?? ""} readOnly hidden />
      <div className="relative">
        <Field label="New password" type={show ? "text" : "password"} autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} hint="At least 8 characters. A short sentence is easy to remember, e.g. MyShop-Opens-7am" />
        <button type="button" onClick={() => setShow(!show)} className="absolute right-3 top-8 grid size-8 place-items-center rounded-lg text-navy-400 hover:bg-navy-50" aria-label={show ? "Hide password" : "Show password"}>{show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button>
      </div>
      {pw && <div className="flex items-center gap-2 text-xs"><div className="flex flex-1 gap-1">{[0, 1, 2].map((i) => <div key={i} className={clsx("h-1.5 flex-1 rounded-full", i < strong ? (strong === 3 ? "bg-sea-500" : strong === 2 ? "bg-gold-400" : "bg-coral-500") : "bg-navy-100")} />)}</div><span className="w-14 text-right font-semibold text-navy-500">{["Too short", "Weak", "Good", "Strong"][strong]}</span></div>}
      <Field label="Type it again" type={show ? "text" : "password"} autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} error={err} />
      <label className="flex items-start gap-2.5 rounded-xl bg-navy-50/70 p-3 text-sm">
        <input type="checkbox" className="mt-0.5 size-4 accent-sea-600" checked={others} onChange={(e) => setOthers(e.target.checked)} />
        <span><b>Sign out all other phones and computers</b><span className="block text-xs text-navy-500">They will need the new password. Unsent sales on them are kept and upload after they sign in.</span></span>
      </label>
      <Button className="w-full" size="lg" loading={busy}><KeyRound className="size-5" /> {submitLabel}</Button>
    </form>
  );
}

export function ChoosePasswordScreen() {
  useApplyUpdateWhenIdle();
  const { shop, email, signOut } = useSession();
  const toast = useToast();
  return (
    <Frame>
      <div className="rounded-3xl bg-white p-7 shadow-[var(--shadow-lift)]">
        <div className="grid size-12 place-items-center rounded-2xl bg-sea-50 text-sea-600"><ShieldCheck className="size-7" /></div>
        <h1 className="mt-3 font-display text-2xl font-extrabold text-navy-900">Choose your own password</h1>
        <p className="mt-1 text-sm text-navy-500">
          You signed in to <b>{shop?.name ?? "your shop"}</b> with a <b>temporary</b> password. Choose a new one that <b>only you know</b>.
          It's stored scrambled, so <b>nobody can see it, not even TaadiPOS</b>.
        </p>
        <p className="mt-2 text-xs text-navy-400">Login: {email}</p>
        <div className="mt-5"><NewPasswordForm submitLabel="Save my password" defaultSignOutOthers onDone={() => toast("Password saved. Only you know it now.")} /></div>
        <p className="mt-4 text-center text-xs text-navy-400">
          <button className="font-semibold hover:text-navy-600" onClick={() => void signOut()}>Sign out</button> · <Link to="/privacy" className="font-semibold text-sea-600 hover:underline">Your data &amp; privacy</Link>
        </p>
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
        <p className="mt-1 text-sm text-navy-400">First time on {shop?.name}. Create <b>your</b> 4-digit PIN. You'll use it every day to open the till. Only you know it; it's stored scrambled. Add cashiers later in Owner → Staff.</p>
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

// ------------------------------------------------------------------ Device limit (plan)
/**
 * Shown when this phone / laptop doesn't have a slot in the shop's plan. Waiting sales on this device still
 * upload in the background. The OWNER can free a slot here (owner PIN), or TaadiPOS can add a device.
 */
export function DeviceLimitScreen({ status }: { status: DeviceStatus }) {
  useApplyUpdateWhenIdle();
  const { shop, staffList, signOut } = useSession();
  const toast = useToast();
  const [busy, setBusy] = useState("");
  const [removing, setRemoving] = useState<DeviceRow | null>(null);
  const [pin, setPin] = useState("");
  const [err, setErr] = useState("");
  const plan = shop ? PLANS[shop.plan] : null;
  const removed = status.reason === "removed";
  const others = status.devices.filter((d) => !d.me);
  const msg = `Hello, ${shop?.name} (${shop?.code}) needs one more TaadiPOS device. Please add an extra device (GH₵${EXTRA_DEVICE_FEE}/month) or upgrade our plan.`;

  const confirmRemove = async () => {
    if (!removing || !shop) return;
    setErr("");
    const owner = (await Promise.all(staffList.filter((s) => s.active && s.role === "owner").map(async (s) => ((await verifyPin(shop.id, pin, s.pin_hash)) ? s : null)))).find(Boolean);
    if (!owner) { setErr("That is not the owner's PIN."); setPin(""); return; }
    setBusy("remove");
    try {
      const st = await removeDevice(removing.install_id);
      await logAudit({ shop_id: shop.id, actor: { id: owner.id, name: owner.name }, action: "device_removed",
        summary: `Removed device ${removing.label || ""}${removing.code ? ` (till ${removing.code})` : ""} to sign in a new one`, details: { label: removing.label, code: removing.code } }).catch(() => undefined);
      setRemoving(null); setPin("");
      toast(st?.ok ? "Done. This device now has the free slot." : "Device removed.");
    } catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  };

  return (
    <Frame>
      <div className="rounded-3xl bg-white p-7 shadow-[var(--shadow-lift)]">
        <div className="mx-auto grid size-16 place-items-center rounded-3xl bg-gold-50 text-gold-600"><MonitorSmartphone className="size-8" /></div>
        <h1 className="mt-4 text-center font-display text-2xl font-extrabold">{removed ? "This device was removed" : "Device limit reached"}</h1>
        <p className="mt-2 text-center text-sm text-navy-500">
          {removed
            ? <>The owner (or TaadiPOS) removed this device from <b>{shop?.name}</b>, and all {status.limit} device slot{status.limit === 1 ? " is" : "s are"} now in use.</>
            : <><b>{shop?.name}</b> is on the <b>{plan?.name}</b> plan: <b>{status.limit} device{status.limit === 1 ? "" : "s"}</b>. {status.limit === 1 ? "It is" : "They are all"} already in use.</>}
        </p>
        <ul className="mt-5 space-y-2">
          {others.map((d) => (
            <li key={d.install_id} className="flex items-center gap-3 rounded-2xl bg-navy-50/70 p-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white text-navy-500 ring-1 ring-navy-100"><MonitorSmartphone className="size-4" /></span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-navy-800">{d.label || "Device"}{d.code ? ` · till ${d.code}` : ""}</div>
                <div className="text-xs text-navy-400">Last used {fmtDateTime(d.last_seen)}</div>
              </div>
              {status.removals_left > 0 && <Button size="sm" variant="ghost" className="!text-coral-600" onClick={() => { setRemoving(d); setErr(""); setPin(""); }}>Remove</Button>}
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-navy-400">
          Replacing a lost or old device? The <b>owner</b> can remove it here with the owner PIN ({status.removals_left} removal{status.removals_left === 1 ? "" : "s"} left this month).
          A device that isn't used for 30 days frees its slot by itself.
        </p>
        <div className="mt-5 grid gap-2">
          <a href={`https://wa.me/${OWNER_PHONE}?text=${encodeURIComponent(msg)}`} target="_blank" rel="noreferrer"
            className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-[#25D366] font-semibold text-white hover:brightness-95">
            <MessageCircle className="size-5" /> Add a device (GH₵{EXTRA_DEVICE_FEE}/month)
          </a>
          <Button variant="soft" loading={busy === "check"} onClick={async () => { setBusy("check"); const s = await checkDevice(true); setBusy(""); if (s && !s.ok) toast("Still no free slot.", "info"); }}>
            <RefreshCw className="size-4" /> Check again
          </Button>
        </div>
        <p className="mt-4 flex items-center justify-center gap-1.5 text-xs text-navy-400"><CloudUpload className="size-3.5" /> Sales already on this device still upload.</p>
        <div className="mt-4 flex justify-center text-xs font-semibold text-navy-400">
          <button onClick={() => void signOut()} className="hover:text-navy-700">Sign this device out</button>
        </div>
      </div>
      {removing && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-navy-950/60 p-4" onClick={() => setRemoving(null)}>
          <div className="w-full max-w-sm rounded-3xl bg-white p-6" onClick={(e) => e.stopPropagation()}>
            <h2 className="font-display text-lg font-extrabold">Remove {removing.label || "this device"}?</h2>
            <p className="mt-1 text-sm text-navy-500">It will stop working (its waiting sales still upload). Type the <b>owner's PIN</b>.</p>
            <input autoFocus aria-label="Owner PIN" inputMode="numeric" type="password" maxLength={4} value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))} onKeyDown={(e) => e.key === "Enter" && pin.length === 4 && void confirmRemove()}
              className="input mt-4 h-14 text-center text-2xl font-bold tracking-[0.5em]" />
            {err && <p className="mt-2 text-sm font-semibold text-coral-600">{err}</p>}
            <div className="mt-4 grid grid-cols-2 gap-2">
              <Button variant="ghost" onClick={() => setRemoving(null)}>Cancel</Button>
              <Button variant="danger" disabled={pin.length !== 4} loading={busy === "remove"} onClick={() => void confirmRemove()}>Remove</Button>
            </div>
          </div>
        </div>
      )}
    </Frame>
  );
}
