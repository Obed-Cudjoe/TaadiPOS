import { useSyncExternalStore } from "react";
import { db, getMeta, setMeta, type AuditEntry, type OutboxItem, type Sale, type Shop } from "./db";
import { supabase } from "../lib/supabase";
import { learnServerTime } from "../lib/clock";
import { checkDevice } from "../lib/devices";

/**
 * Sync engine: PUSH queued local changes (outbox) first, then PULL fresh data.
 * Push-then-pull keeps stock numbers correct even with several tills selling offline.
 */

export interface SyncState {
  online: boolean;
  syncing: boolean;
  pending: number;
  lastSync: string | null;
  error: string | null;
}

let state: SyncState = { online: typeof navigator === "undefined" ? true : navigator.onLine, syncing: false, pending: 0, lastSync: null, error: null };
const listeners = new Set<() => void>();
const set = (patch: Partial<SyncState>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };

export const useSyncState = () =>
  useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => state);

let timer: ReturnType<typeof setTimeout> | null = null;
/** Ask for a sync soon (debounced) — called after every local change. */
export function requestSync(delay = 1200) {
  void refreshPending();
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), delay);
}

async function refreshPending() {
  set({ pending: await db.outbox.count() });
}

const isNetworkError = (e: unknown) => {
  const msg = String((e as { message?: string })?.message ?? e).toLowerCase();
  return msg.includes("fetch") || msg.includes("network") || msg.includes("timeout") || msg.includes("failed to load");
};

async function pushOne(item: OutboxItem) {
  if (!supabase) return;
  const p = item.payload as Record<string, unknown>;
  const ok = (r: { error: { message: string } | null }) => { if (r.error) throw new Error(r.error.message); };
  switch (item.type) {
    case "sale": {
      const s = p as unknown as Sale;
      ok(await supabase.rpc("record_sale", {
        p: {
          id: s.id, receipt_no: s.receipt_no, staff_id: s.staff_id, staff_name: s.staff_name, customer_id: s.customer_id,
          subtotal: s.subtotal, discount: s.discount, total: s.total, paid: s.paid, change_given: s.change_given,
          payment_method: s.payment_method, device_id: s.device_id, created_at: s.created_at, items: s.items,
          momo_ref: s.momo_ref ?? null,
        },
      }));
      await db.sales.update(s.id, { synced: 1 });
      break;
    }
    case "void_sale":
      ok(await supabase.rpc("void_sale", { p_sale: p.id, p_reason: p.reason, p_staff: p.staff }));
      break;
    case "adjust_stock":
      ok(await supabase.rpc("adjust_stock", { p_id: p.id, p_product: p.product_id, p_delta: p.delta, p_reason: p.reason, p_staff: p.staff, p_note: p.note }));
      break;
    case "customer_payment":
      ok(await supabase.rpc("record_customer_payment", { p_id: p.id, p_customer: p.customer_id, p_amount: p.amount, p_staff: p.staff, p_created: p.created_at }));
      break;
    case "upsert_product": ok(await supabase.from("products").upsert(p)); break;
    case "upsert_category": ok(await supabase.from("categories").upsert(p)); break;
    case "upsert_customer": ok(await supabase.from("customers").upsert(p)); break;
    case "upsert_staff": ok(await supabase.from("staff").upsert(p)); break;
    case "audit": {
      // Append-only on the server: plain INSERT. If an earlier try already got there (lost reply), that's fine.
      const r = await supabase.from("audit_log").insert(p);
      if (r.error && !(r.error.code === "23505" || /duplicate key/i.test(r.error.message))) throw new Error(r.error.message);
      break;
    }
    case "update_shop": {
      const { id, ...rest } = p;
      ok(await supabase.from("shops").update(rest).eq("id", id as string));
      break;
    }
  }
}

async function push() {
  const items = await db.outbox.orderBy("seq").toArray();
  for (const item of items) {
    try {
      await pushOne(item);
      await db.outbox.delete(item.seq!);
    } catch (e) {
      if (isNetworkError(e)) throw e; // stop; try again later
      await db.outbox.update(item.seq!, { attempts: item.attempts + 1, last_error: String((e as Error).message ?? e) });
      set({ error: `Could not upload a ${item.type.replace("_", " ")}: ${(e as Error).message}` });
    }
    await refreshPending();
  }
}

async function pull(full = false) {
  if (!supabase) return;
  const since = full ? "1970-01-01T00:00:00Z" : await getMeta<string>("lastPull", "1970-01-01T00:00:00Z");
  const t0 = Date.now();
  const clock = await supabase.rpc("server_now");
  const serverMs = !clock.error && clock.data ? new Date(clock.data as string).getTime() : NaN;
  if (Number.isFinite(serverMs)) learnServerTime(serverMs, Date.now() - t0);
  // Next pull asks for rows changed after this moment, measured on the SERVER clock (rows are
  // stamped by the server), minus a 2-minute safety overlap. A wrong phone clock can't make us miss data.
  const started = new Date((Number.isFinite(serverMs) ? serverMs : Date.now()) - 120_000).toISOString();

  const shopRes = await supabase.from("shops").select("*").limit(1).maybeSingle();
  if (shopRes.error) throw new Error(shopRes.error.message);
  if (shopRes.data) {
    const s = shopRes.data as Shop;
    const fresh: Shop = { ...s, monthly_fee: Number(s.monthly_fee), extra_devices: Number(s.extra_devices ?? 0), receipt_width: (Number(s.receipt_width) === 80 ? 80 : 58) };
    // ONE atomic write, and only when something changed. (Clearing then re-adding made the app think
    // for a split second that there was no shop, which closed any open form, e.g. "Add product".)
    await db.transaction("rw", db.shop, async () => {
      const cur = await db.shop.toArray();
      const same = cur.length === 1 && JSON.stringify(cur[0]) === JSON.stringify(fresh);
      if (same) return;
      await db.shop.put(fresh);
      const others = cur.filter((x) => x.id !== fresh.id).map((x) => x.id);
      if (others.length) await db.shop.bulkDelete(others);
    });
  }

  const tables = ["staff", "categories", "products"] as const;
  for (const t of tables) {
    const { data, error } = await supabase.from(t).select("*").gt("updated_at", since).limit(5000);
    if (error) throw new Error(error.message);
    if (data?.length) {
      const rows = data.map((r: Record<string, unknown>) => {
        const o = { ...r };
        for (const k of ["price", "cost", "stock", "low_stock", "balance"]) if (k in o) o[k] = Number(o[k]);
        for (const k of ["pack_size", "pack_price"]) if (o[k] != null) o[k] = Number(o[k]);
        return o;
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (db[t] as any).bulkPut(rows);
    }
  }

  // Sales made on OTHER tills, so reports show the whole shop.
  const sinceSales = full ? new Date(Date.now() - 45 * 86400_000).toISOString() : since;
  const { data: sales, error } = await supabase
    .from("sales").select("*, sale_items(*)").gt("synced_at", sinceSales).order("synced_at").limit(2000);
  if (error) throw new Error(error.message);
  if (sales?.length) {
    const local: Sale[] = sales.map((s: Record<string, unknown>) => ({
      id: s.id as string, shop_id: s.shop_id as string, receipt_no: s.receipt_no as string,
      staff_id: (s.staff_id as string) ?? null, staff_name: (s.staff_name as string) ?? "", customer_id: (s.customer_id as string) ?? null,
      subtotal: Number(s.subtotal), discount: Number(s.discount), total: Number(s.total), paid: Number(s.paid),
      change_given: Number(s.change_given), payment_method: s.payment_method as Sale["payment_method"], momo_ref: (s.momo_ref as string) ?? null,
      status: s.status as Sale["status"], void_reason: (s.void_reason as string) ?? null, device_id: (s.device_id as string) ?? "",
      created_at: s.created_at as string, synced: 1,
      items: ((s.sale_items as Record<string, unknown>[]) ?? []).map((i) => ({
        product_id: (i.product_id as string) ?? null, name: i.name as string, qty: Number(i.qty), price: Number(i.price),
        cost: Number(i.cost), line_total: Number(i.line_total),
      })),
    }));
    await db.sales.bulkPut(local);
  }
  // Activity log from every till (the owner's warning signs + activity page). Read-only for everyone.
  const sinceAudit = full ? new Date(Date.now() - 45 * 86400_000).toISOString() : since;
  const au = await supabase.from("audit_log").select("*").gt("synced_at", sinceAudit).order("synced_at").limit(2000);
  if (au.error && !/audit_log/.test(au.error.message)) throw new Error(au.error.message);
  if (au.data?.length) {
    await db.audit.bulkPut(au.data.map((r: Record<string, unknown>) => {
      const { synced_at: _x, ...rest } = r; void _x;
      return { ...rest, amount: r.amount == null ? null : Number(r.amount), details: (r.details as Record<string, unknown>) ?? {} } as unknown as AuditEntry;
    }));
  }
  await setMeta("lastPull", started);
}

let running = false;
export async function syncNow(opts: { full?: boolean } = {}) {
  const mode = await getMeta<string>("mode", "demo");
  await refreshPending();
  if (!supabase || mode !== "cloud" || running) return;
  if (!navigator.onLine) { set({ online: false }); return; }
  const { data } = await supabase.auth.getSession();
  if (!data.session) return;
  running = true;
  set({ syncing: true });
  try {
    await push();
    await pull(opts.full);
    await checkDevice(!!opts.full).catch(() => {}); // plan device limit (never stops sales uploading)
    set({ lastSync: new Date().toISOString(), online: true, error: (await db.outbox.filter((o) => o.attempts > 0).count()) ? state.error : null });
  } catch (e) {
    set({ error: isNetworkError(e) ? null : String((e as Error).message ?? e), online: !isNetworkError(e) });
  } finally {
    running = false;
    set({ syncing: false });
    await refreshPending();
  }
}

let started = false;
export function startSyncLoop() {
  if (started) return;
  started = true;
  window.addEventListener("online", () => { set({ online: true }); requestSync(300); });
  window.addEventListener("offline", () => set({ online: false }));
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") requestSync(300); });
  setInterval(() => void syncNow(), 30_000);
  void refreshPending();
  requestSync(500);
}
