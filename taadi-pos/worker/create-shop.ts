/**
 * POST /api/admin/create-shop   (handled by the Cloudflare Worker, see worker/index.ts)
 *
 * Creates a new rented shop in ONE step:
 *   1. a Supabase login (email + password) for the shop's till(s)
 *   2. the shop row (plan, monthly fee, free-trial end date)
 *   3. the profile linking that login to the shop
 *   4. the owner's 4-digit PIN + starter categories
 *
 * Only platform admins (you) can call it. Needs the secret SUPABASE_SERVICE_ROLE_KEY,
 * which lives ONLY in Cloudflare as a Worker secret (uploaded from secrets.local.env by
 * `cf deploy --secrets-file secrets.local.env`) and never in the browser.
 */
export interface Env { SUPABASE_URL: string; SUPABASE_SERVICE_ROLE_KEY: string; ASSETS: Fetcher }
interface Body {
  name: string; code: string; area?: string; owner_name?: string; phone?: string;
  plan: "starter" | "standard" | "supermarket"; monthly_fee: number; trial_days: number;
  email: string; password: string; owner_pin: string;
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

async function sha256Hex(s: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function createShop(request: Request, env: Env): Promise<Response> {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return json({ error: "Server not configured: set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Cloudflare." }, 500);
  const base = env.SUPABASE_URL.replace(/\/$/, "");
  const svc = { apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`, "content-type": "application/json" };
  const rest = (path: string, init: RequestInit = {}) => fetch(`${base}/rest/v1/${path}`, { ...init, headers: { ...svc, prefer: "return=representation", ...(init.headers ?? {}) } });

  // 1) Who is calling? Must be a platform admin.
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Not signed in" }, 401);
  const who = await fetch(`${base}/auth/v1/user`, { headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: `Bearer ${token}` } });
  if (!who.ok) return json({ error: "Session expired, sign in again" }, 401);
  const user = (await who.json()) as { id: string };
  const adm = await rest(`platform_admins?user_id=eq.${user.id}&select=user_id`);
  if (!adm.ok || ((await adm.json()) as unknown[]).length === 0) return json({ error: "Only platform admins can create shops" }, 403);

  // 2) Validate input
  let b: Body;
  try { b = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
  const code = String(b.code ?? "").trim().toUpperCase();
  if (!b.name?.trim() || !/^[A-Z0-9-]{2,12}$/.test(code)) return json({ error: "Shop name and a 2–12 character code (letters/numbers) are required" }, 400);
  if (!/^\S+@\S+\.\S+$/.test(b.email ?? "") || (b.password ?? "").length < 8) return json({ error: "Valid email and 8+ character password required" }, 400);
  if (!/^\d{4}$/.test(b.owner_pin ?? "")) return json({ error: "Owner PIN must be 4 digits" }, 400);
  if (!["starter", "standard", "supermarket"].includes(b.plan)) return json({ error: "Unknown plan" }, 400);

  // 3) Create the login
  const created = await fetch(`${base}/auth/v1/admin/users`, { method: "POST", headers: svc, body: JSON.stringify({ email: b.email.trim().toLowerCase(), password: b.password, email_confirm: true, user_metadata: { shop_code: code } }) });
  const cu = (await created.json()) as { id?: string; msg?: string; message?: string; error_description?: string };
  if (!created.ok || !cu.id) return json({ error: cu.msg || cu.message || cu.error_description || "Could not create login (email already used?)" }, 400);
  const userId = cu.id;
  const undoUser = () => fetch(`${base}/auth/v1/admin/users/${userId}`, { method: "DELETE", headers: svc });

  // 4) Create the shop
  const trial = new Date(Date.now() + Math.max(0, Number(b.trial_days) || 0) * 864e5).toISOString().slice(0, 10);
  const sr = await rest("shops", { method: "POST", body: JSON.stringify({ name: b.name.trim(), code, area: b.area || "Takoradi", owner_name: b.owner_name || null, phone: b.phone || null, plan: b.plan, monthly_fee: Number(b.monthly_fee) || 0, paid_until: trial }) });
  if (!sr.ok) { await undoUser(); const t = await sr.text(); return json({ error: t.includes("duplicate") ? `Shop code ${code} is already used` : `Could not create shop: ${t}` }, 400); }
  const [shop] = (await sr.json()) as { id: string }[];

  // 5) Link login → shop, owner PIN, starter categories
  const steps = await Promise.all([
    rest("profiles", { method: "POST", body: JSON.stringify({ user_id: userId, shop_id: shop!.id, full_name: b.owner_name || b.name }) }),
    rest("staff", { method: "POST", body: JSON.stringify({ shop_id: shop!.id, name: b.owner_name || "Owner", role: "owner", pin_hash: await sha256Hex(`${shop!.id}:${b.owner_pin}`) }) }),
    rest("categories", { method: "POST", body: JSON.stringify(
      [["Provisions", "#F5B700"], ["Drinks", "#3B82F6"], ["Toiletries", "#A855F7"], ["Food items", "#FF6B4A"], ["Others", "#14B8A6"]]
        .map(([name, color], i) => ({ shop_id: shop!.id, name, color, sort: i })),
    ) }),
  ]);
  const bad = steps.find((r) => !r.ok);
  if (bad) {
    const t = await bad.text();
    await rest(`shops?id=eq.${shop!.id}`, { method: "DELETE" });
    await undoUser();
    return json({ error: `Setup failed: ${t}` }, 500);
  }
  return json({ ok: true, shop_id: shop!.id, code });
}
