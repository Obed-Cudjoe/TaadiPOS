import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { clearLocalShopData, db, getMeta, setMeta, type Role, type Shop, type Staff } from "../db/db";
import { seedDemo } from "../db/seed";
import { startSyncLoop, syncNow } from "../db/sync";
import { supabase } from "./supabase";
import { hashPin, isLegacyHash, pinFailed, pinOk, pinWaitSeconds, verifyPin } from "./pin";
import { trustedNow } from "./clock";
import { upgradeStaffPin } from "../db/actions";
import { daysBetween, toISODate } from "./format";

export type Mode = "none" | "demo" | "cloud";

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
      if (m === "cloud" && supabase) {
        const { data } = await supabase.auth.getSession(); // works offline (stored on device)
        if (data.session) { setEmail(data.session.user.email ?? null); setMode("cloud"); startSyncLoop(); }
        else setMode("none");
      } else if (m === "demo" && (await db.shop.count()) > 0) setMode("demo");
      else setMode("none");
      setReady(true);
    })();
  }, []);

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
    const { data: prof } = await supabase.from("profiles").select("shop_id").eq("user_id", data.user.id).maybeSingle();
    if (!prof) { await supabase.auth.signOut(); throw new Error("This login is not linked to any shop yet. Contact TaadiPOS support."); }
    const current = await db.shop.toCollection().first();
    if (!current || current.id !== prof.shop_id) await clearLocalShopData();
    await setMeta("mode", "cloud");
    setEmail(data.user.email ?? null);
    await syncNow({ full: true });
    startSyncLoop();
    setMode("cloud");
  }, []);

  const signOut = useCallback(async () => {
    const pending = await db.outbox.count();
    if (pending > 0 && !confirm(`${pending} change(s) have not uploaded yet. Signing out now will LOSE them. Continue?`)) return;
    if (supabase) await supabase.auth.signOut();
    await clearLocalShopData();
    sessionStorage.removeItem("taadi-staff");
    setStaffId(null);
    setMode("none");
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
    <Ctx.Provider value={{ ready, mode, shop, staff, staffList, email, rent, can, startDemo, exitDemo, signIn, signOut, unlock, lockTill }}>
      {children}
    </Ctx.Provider>
  );
}

export const useSession = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error("useSession outside provider");
  return c;
};
