/**
 * POST /api/admin/create-shop   (Cloudflare Worker, see worker/index.ts)
 *
 * Creates a new rented shop in ONE step:
 *   1. a Supabase login (email + a TEMPORARY password generated here)
 *   2. the shop row (plan, monthly fee, free-trial end date)
 *   3. the profile linking that login to the shop, flagged "must change password"
 *   4. starter categories
 * The owner chooses their OWN password at first sign-in and creates their OWN PIN,
 * so the platform admin never knows either.
 */
import { json } from "./security";
import { readJson, requireAdmin, tempPassword, type Env } from "./admin";
export type { Env } from "./admin";

interface Body {
  name: string; code: string; area?: string; owner_name?: string; phone?: string;
  plan: "starter" | "standard" | "supermarket"; monthly_fee: number; trial_days: number; email: string; referred_by?: string | null;
}

export async function createShop(request: Request, env: Env): Promise<Response> {
  const ctx = await requireAdmin(request, env);
  if (ctx instanceof Response) return ctx;
  const { base, svc, rest, rpc } = ctx;

  const b = await readJson<Body>(request);
  if (!b) return json({ error: "Invalid JSON" }, 400);
  const code = String(b.code ?? "").trim().toUpperCase();
  const email = String(b.email ?? "").trim().toLowerCase();
  if (!String(b.name ?? "").trim() || !/^[A-Z0-9-]{2,12}$/.test(code)) return json({ error: "Shop name and a 2–12 character code (letters/numbers) are required" }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) return json({ error: "Enter a valid login email" }, 400);
  if (String(b.name).length > 80 || String(b.area ?? "").length > 60 || String(b.owner_name ?? "").length > 80 || String(b.phone ?? "").length > 20) return json({ error: "Some details are too long" }, 400);
  if (!["starter", "standard", "supermarket"].includes(b.plan)) return json({ error: "Unknown plan" }, 400);
  if (!(Number(b.monthly_fee) >= 0 && Number(b.monthly_fee) <= 100000) || !(Number(b.trial_days) >= 0 && Number(b.trial_days) <= 90)) return json({ error: "Check the fee and trial days" }, 400);

  // 1) Login with a temporary password
  const password = tempPassword();
  const created = await fetch(`${base}/auth/v1/admin/users`, { method: "POST", headers: svc, body: JSON.stringify({ email, password, email_confirm: true, user_metadata: { shop_code: code } }) });
  const cu = (await created.json()) as { id?: string; msg?: string; message?: string; error_description?: string };
  if (!created.ok || !cu.id) return json({ error: cu.msg || cu.message || cu.error_description || "Could not create login (email already used?)" }, 400);
  const userId = cu.id;
  const undoUser = () => fetch(`${base}/auth/v1/admin/users/${userId}`, { method: "DELETE", headers: svc });

  // 2) Shop
  const referredBy = b.referred_by && /^[0-9a-f-]{36}$/i.test(String(b.referred_by)) ? String(b.referred_by) : null;
  const trial = new Date(Date.now() + Math.max(0, Number(b.trial_days) || 0) * 864e5).toISOString().slice(0, 10);
  const sr = await rest("shops", { method: "POST", body: JSON.stringify({ name: String(b.name).trim(), code, area: b.area || "Takoradi", owner_name: b.owner_name || null, phone: b.phone || null, plan: b.plan, monthly_fee: Number(b.monthly_fee) || 0, paid_until: trial, ...(referredBy ? { referred_by: referredBy } : {}) }) });
  if (!sr.ok) { await undoUser(); const t = await sr.text(); return json({ error: t.includes("duplicate") ? `Shop code ${code} is already used` : `Could not create shop: ${t}` }, 400); }
  const [shop] = (await sr.json()) as { id: string }[];

  // 3) Link login → shop, starter categories, then flag the temporary password
  const steps = await Promise.all([
    rest("profiles", { method: "POST", body: JSON.stringify({ user_id: userId, shop_id: shop!.id, full_name: b.owner_name || b.name }) }),
    rest("categories", { method: "POST", body: JSON.stringify(
      [["Provisions", "#F5B700"], ["Drinks", "#3B82F6"], ["Toiletries", "#A855F7"], ["Food items", "#FF6B4A"], ["Others", "#14B8A6"]]
        .map(([name, color], i) => ({ shop_id: shop!.id, name, color, sort: i })),
    ) }),
  ]);
  const bad = steps.find((r) => !r.ok) ?? (await rpc("mark_temp_password", { p_user: userId }).then((r) => (r.ok ? undefined : r)));
  if (bad) {
    const t = await bad.text();
    await rest(`shops?id=eq.${shop!.id}`, { method: "DELETE" });
    await undoUser();
    return json({ error: `Setup failed: ${t}` }, 500);
  }
  return json({ ok: true, shop_id: shop!.id, code, email, temp_password: password });
}
