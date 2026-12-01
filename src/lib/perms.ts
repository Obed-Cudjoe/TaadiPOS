import type { Perms, Staff } from "../db/db";

/**
 * OWNER PROTECTION — who may do what without the owner's PIN.
 *  · owner   → everything
 *  · manager → only the switches the owner turned on (all OFF by default)
 *  · cashier → none of these (can still ask the owner to approve on the spot)
 *
 * Honest limit: these checks run on the shop's devices. They stop staff using the app to hide theft and
 * every sensitive action is written to the server's append-only activity log, but they are not a vault.
 */
export type PermKey = Exclude<keyof Perms, "discount_max">;

export const PERM_LIST: { key: PermKey; label: string; hint: string }[] = [
  { key: "void", label: "Cancel (void) sales", hint: "Money from a cancelled sale can disappear. Off = owner approves every cancel." },
  { key: "price", label: "Change prices at the till", hint: "Selling below the price is a common way to steal." },
  { key: "discount", label: "Give discounts", hint: "Up to the limit below. Bigger discounts need the owner." },
  { key: "stock_down", label: "Lower stock (stock count / damaged)", hint: "Lowering stock can hide goods that were taken." },
  { key: "edit_products", label: "Change product prices & cost", hint: "Every change is logged with the old and new price." },
  { key: "profit", label: "See cost prices & profit", hint: "Off = manager sees sales, but not what you paid or your profit." },
  { key: "drawer", label: "Open the cash drawer without a sale", hint: "Every drawer opening is logged." },
];

export const DEFAULT_DISCOUNT_MAX = 10;

export function allowed(staff: Staff | null | undefined, key: PermKey): boolean {
  if (!staff) return false;
  if (staff.role === "owner") return true;
  if (staff.role === "cashier") return false;
  return staff.perms?.[key] === true;
}

/** Largest discount (% of the bill) this person may give alone. */
export function discountMax(staff: Staff | null | undefined): number {
  if (!staff) return 0;
  if (staff.role === "owner") return 100;
  if (staff.role === "manager" && staff.perms?.discount) {
    const m = Number(staff.perms.discount_max ?? DEFAULT_DISCOUNT_MAX);
    return Number.isFinite(m) ? Math.max(0, Math.min(100, m)) : DEFAULT_DISCOUNT_MAX;
  }
  return 0;
}

/** Who can approve this action with their PIN: the owner, or a manager the owner trusted with it. */
export const canApprove = (s: Staff, key: PermKey) => s.active && allowed(s, key);

export function permSummary(p: Perms | undefined): string {
  const on = PERM_LIST.filter((x) => p?.[x.key]).map((x) => (x.key === "discount" ? `discounts ≤${p?.discount_max ?? DEFAULT_DISCOUNT_MAX}%` : x.label.toLowerCase()));
  return on.length ? on.join(", ") : "nothing extra (owner approves)";
}
