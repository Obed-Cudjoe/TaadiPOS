import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { clearLocalShopData, db, getMeta, setMeta, type Role, type Shop, type Staff } from "../db/db";
import { seedDemo } from "../db/seed";
import { startSyncLoop, syncNow } from "../db/sync";
import { forgetSavedLogin, isNetworkAuthError, savedLogin, supabase } from "./supabase";
import { hashPin, isLegacyHash, pinFailed, pinOk, pinWaitSeconds, verifyPin } from "./pin";
import { trustedNow } from "./clock";
import { upgradeStaffPin } from "../db/actions";
import { daysBetween, toISODate } from "./format";
import { leaveDevice } from "./devices";

export type Mode = "none" | "demo" | "cloud";
/** ok = the owner chose their own password · required = signed in with a TEMPORARY password (blocks the till)
 *  · suggested = already signed in when TaadiPOS flagged the password (owner gets a reminder, the till keeps selling) */
export type PwState = "ok" | "required" | "suggested";

export interface RentState {
  locked: boolean;
  suspended: boolean;
  daysLeft: number; // days until paid_until (negative = overdue)
  inGrace: boolean;
  graceLeft: number;
}

interface SessionCtx {
  ready: boolean;
  mode: Mode;
  shop: Shop | undefined;
  staff: Staff | null;
  staffList: Staff[];
  email: string | null;
  rent: RentState | null;
  can: (min: Role) => boolean;
  startDemo: () => Promise<void>;
  exitDemo: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  pwState: PwState;
  /** Choose a new password. Optionally sign out every other phone/computer using this shop login. */
  changePassword: (password: string, signOutOthers: boolean) => Promise<void>;
  signOutOthers: () => Promise<void>;
  /** True when this device was signed out from another device (or the session was cancelled). */
  signedOutRemotely: boolean;
  unlock: (pin: string) => Promise<boolean>;
  lockTill: () => void;
}

const Ctx = createContext<SessionCtx | null>(null);
const rank: Record<Role, number> = { cashier: 1, manager: 2, owner: 3 };

export function computeRent(shop: Shop | undefined): RentState | null {
  if (!shop) return null;
  // trustedNow(): the server's clock (learned at each sync) so moving the phone's date back can't dodge the lock
  const daysLeft = daysBetween(toISODate(trustedNow()), shop.paid_until);
  const graceLeft = daysLeft + (shop.grace_days ?? 3);
  const suspended = shop.status === "suspended";
  return { daysLeft, graceLeft, inGrace: daysLeft < 0 && graceLeft >= 0, suspended, locked: suspended || graceLeft < 0 };
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [mode, setMode] = useState<Mode>("none");
  const [staffId, setStaffId] = useState<string | null>(() => sessionStorage.getItem("taadi-staff"));
  const [email, setEmail] = useState<string | null>(null);
  const [pwState, setPwState] = useState<PwState>("ok");
  const [signedOutRemotely, setSignedOutRemotely] = useState(false);
  const mineSignOut = useRef(false);

  /** Asks the server whether this login still uses a temporary password. Offline = keep what we know. */
  const checkAccount = useCallback(async (fresh: boolean) => {
    if (!supabase) return;
    const { data, error } = await supabase.rpc("my_account");
    if (error || !data) return;
    const must = !!(data as { must_change_password?: boolean }).must_change_password;
    const stored = await getMeta<PwState>("pwState", "ok");
    const next: PwState = !must ? "ok" : fresh || stored === "required" ? "required" : "suggested";
    await setMeta("pwState", next);
    setPwState(next);
  }, []);

  // Keep the last known shop/staff while signed in, so a background sync or a slow database read can
  // NEVER flash the login/PIN screen and wipe what someone is typing.
  const shopLive = useLiveQuery(() => db.shop.toCollection().first(), []);
  const staffLive = useLiveQuery(() => db.staff.orderBy("name").filter((s) => s.active).toArray(), []);
  const lastShop = useRef<Shop | undefined>(undefined);
  const lastStaff = useRef<Staff[]>([]);
  if (shopLive) lastShop.current = shopLive;
  if (staffLive) lastStaff.current = staffLive;
  const keep = mode !== "none";
  const shop = shopLive ?? (keep ? lastShop.current : undefined);
  const staffList = staffLive ?? (keep ? lastStaff.current : []);
  const staff = useMemo(() => staffList.find((s) => s.id === staffId) ?? null, [staffList, staffId]);

  useEffect(() => {
    (async () => {
      const m = await getMeta<Mode>("mode", "none");
      const hasShop = (await db.shop.count()) > 0;
      const saved = supabase ? savedLogin() : null;
      // Open straight from what is saved on this phone, with NO internet needed and no waiting.
      // (Before, an offline phone whose 1-hour online pass had run out waited ~30 s and then wrongly showed
      //  "This device was signed out". m === "none" + a saved login + shop data = a phone hit by that bug:
      //  it is repaired here, with no password needed.)
      if (supabase && saved && hasShop && (m === "cloud" || m === "none")) {
        if (m !== "cloud") await setMeta("mode", "cloud");
        setEmail(saved.email); setMode("cloud"); startSyncLoop();
        setPwState(await getMeta<PwState>("pwState", "ok"));
        setReady(true);
        // In the background: renew the online pass when there is internet. A login that was really cancelled
        // (password changed / signed out from another device) is removed by Supabase → SIGNED_OUT below.
        void (async () => {
          const { data, error } = await supabase.auth.getSession();
          if (data.session) { setEmail(data.session.user.email ?? saved.email); void checkAccount(false); }
          else if (!error) await remoteSignedOut(); // the saved login vanished meanwhile
          // No internet (isNetworkAuthError): keep going; the pass is renewed when the internet is back.
          // A dead login (password changed / signed out elsewhere): Supabase removes it → SIGNED_OUT → login screen.
          else if (isNetworkAuthError(error)) setTimeout(() => void syncNow(), 0);
        })();
        return;
      }
      if (m === "cloud") {
        // No saved login any more: it was cancelled (signed out from another device / password reset) while
        // the app was closed. Keep local data + unsent sales; signing in again to the same shop uploads them.
        await setMeta("mode", "none");
        if (hasShop) setSignedOutRemotely(true);
        setMode("none");
      } else if (m === "demo" && hasShop) setMode("demo");
      else setMode("none");
      setReady(true);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkAccount]);

  // Re-check every 15 minutes (cheap) so a reset done by TaadiPOS reaches tills that stay open all day.
  useEffect(() => {
    if (mode !== "cloud") return;
    const t = setInterval(() => void checkAccount(false), 15 * 60_000);
    return () => clearInterval(t);
  }, [mode, checkAccount]);

  // Signed out from ANOTHER device ("Sign out all other devices") → back to the login screen.
  // Local data and unsent sales are KEPT; signing in again to the same shop uploads them.
  const remoteSignedOut = useCallback(async () => {
    if ((await getMeta<Mode>("mode", "none")) !== "cloud") return;
    await setMeta("mode", "none");
    sessionStorage.removeItem("taadi-staff");
    setStaffId(null);
    setSignedOutRemotely(true);
    setMode("none");
  }, []);
  useEffect(() => {
    if (!supabase) return;
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event !== "SIGNED_OUT") return;
      if (mineSignOut.current) { mineSignOut.current = false; return; }
      void remoteSignedOut();
    });
    return () => data.subscription.unsubscribe();
  }, [remoteSignedOut]);

  const startDemo = useCallback(async () => {
    await clearLocalShopData();
    await seedDemo();
    setMode("demo");
  }, []);

  /** Leave the demo shop: wipes ONLY demo data on this device. Never used for real (cloud) shops. */
  const exitDemo = useCallback(async () => {
    if (mode !== "demo") return;
    await clearLocalShopData();
    sessionStorage.removeItem("taadi-staff");
    setStaffId(null);
    setMode("none");
  }, [mode]);

  const signIn = useCallback(async (em: string, password: string) => {
    if (!supabase) throw new Error("Cloud is not configured. Add your Supabase keys or use the demo.");
    const { data, error } = await supabase.auth.signInWithPassword({ email: em.trim(), password });
    if (error) throw new Error(error.message === "Invalid login credentials" ? "Wrong email or password." : error.message);
    const { data: prof } = await supabase.from("profiles").select("shop_id,must_change_password").eq("user_id", data.user.id).maybeSingle();
    if (!prof) { mineSignOut.current = true; await supabase.auth.signOut(); throw new Error("This login is not linked to any shop yet. Contact TaadiPOS support."); }
    const current = await db.shop.toCollection().first();
    if (!current || current.id !== prof.shop_id) await clearLocalShopData();
    await setMeta("mode", "cloud");
    setEmail(data.user.email ?? null);
    const pw: PwState = (prof as { must_change_password?: boolean }).must_change_password ? "required" : "ok";
    await setMeta("pwState", pw);
    setPwState(pw);
    setSignedOutRemotely(false);
    await syncNow({ full: true });
    startSyncLoop();
    setMode("cloud");
  }, []);

  const signOut = useCallback(async () => {
    const pending = await db.outbox.count();
    if (pending > 0 && !confirm(`${pending} change(s) have not uploaded yet. Signing out now will LOSE them. Continue?`)) return;
    if (supabase) {
      mineSignOut.current = true;
      if (mode === "cloud") await leaveDevice(); // give this device's plan slot back
      // Online this also ends the login on the server. Offline it can't, so never wait long for it,
      // and always forget the login on this device.
      await Promise.race([supabase.auth.signOut().catch(() => {}), new Promise((r) => setTimeout(r, 4000))]);
      forgetSavedLogin();
    }
    await clearLocalShopData();
    await setMeta("pwState", "ok");
    setPwState("ok");
    sessionStorage.removeItem("taadi-staff");
    setStaffId(null);
    setMode("none");
  }, [mode]);

  const changePassword = useCallback(async (password: string, others: boolean) => {
    if (!supabase) throw new Error("Needs internet");
    if (!navigator.onLine) throw new Error("You're offline. Connect to data or Wi-Fi to change the password.");
    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
      const m = error.message.toLowerCase();
      throw new Error(m.includes("different") ? "Choose a NEW password, not the temporary one." : m.includes("weak") || m.includes("short") ? "That password is too weak. Make it longer." : error.message);
    }
    const { data: cleared, error: e2 } = await supabase.rpc("password_changed");
    if (e2) throw new Error(e2.message);
    if (cleared === false) throw new Error("Choose a NEW password, not the temporary one.");
    if (others) await supabase.auth.signOut({ scope: "others" });
    await setMeta("pwState", "ok");
    setPwState("ok");
  }, []);

  const signOutOthers = useCallback(async () => {
    if (!supabase) throw new Error("Needs internet");
    const { error } = await supabase.auth.signOut({ scope: "others" });
    if (error) throw new Error(error.message);
  }, []);

  const unlock = useCallback(async (pin: string) => {
    const s = await db.shop.toCollection().first();
    if (!s) return false;
    if (pinWaitSeconds() > 0) return false;
    let match: Staff | undefined;
    for (const x of await db.staff.toArray()) if (x.active && (await verifyPin(s.id, pin, x.pin_hash))) { match = x; break; }
    if (!match) { pinFailed(); return false; }
    pinOk();
    // upgrade an old fast hash to the slow salted one (in the background)
    if (isLegacyHash(match.pin_hash)) void hashPin(s.id, pin).then((h) => upgradeStaffPin(match!, h)).catch(() => {});
    sessionStorage.setItem("taadi-staff", match.id);
    setStaffId(match.id);
    return true;
  }, []);

  const lockTill = useCallback(() => { sessionStorage.removeItem("taadi-staff"); setStaffId(null); }, []);
  const can = useCallback((min: Role) => !!staff && rank[staff.role] >= rank[min], [staff]);
  const rent = useMemo(() => computeRent(shop), [shop]);

  return (
    <Ctx.Provider value={{ ready, mode, shop, staff, staffList, email, rent, can, startDemo, exitDemo, signIn, signOut, pwState, changePassword, signOutOthers, signedOutRemotely, unlock, lockTill }}>
      {children}
    </Ctx.Provider>
  );
}

export const useSession = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error("useSession outside provider");
  return c;
};
