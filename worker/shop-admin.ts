/**
 * POST /api/admin/reset-password  { shop_id }        → new temporary password for the shop's login
 * POST /api/admin/delete-shop     { shop_id, confirm_code } → deletes the shop, ALL its data and its login(s)
 */
import { json } from "./security";
import { isUuid, readJson, requireAdmin, tempPassword, type Env } from "./admin";

async function shopLogins(rest: (p: string, i?: RequestInit) => Promise<Response>, shopId: string) {
  const r = await rest(`profiles?shop_id=eq.${shopId}&select=user_id`);
  return r.ok ? ((await r.json()) as { user_id: string }[]).map((x) => x.user_id) : [];
}

export async function resetPassword(request: Request, env: Env): Promise<Response> {
  const ctx = await requireAdmin(request, env);
  if (ctx instanceof Response) return ctx;
  const b = await readJson<{ shop_id: string }>(request);
  if (!b || !isUuid(b.shop_id)) return json({ error: "Missing shop" }, 400);
  const users = await shopLogins(ctx.rest, b.shop_id);
  if (!users.length) return json({ error: "This shop has no login yet" }, 404);
  const password = tempPassword();
  const emails: string[] = [];
  for (const id of users) {
    const r = await fetch(`${ctx.base}/auth/v1/admin/users/${id}`, { method: "PUT", headers: ctx.svc, body: JSON.stringify({ password }) });
    const u = (await r.json()) as { email?: string; msg?: string; message?: string };
    if (!r.ok) return json({ error: u.msg || u.message || "Could not reset password" }, 500);
    const m = await ctx.rpc("mark_temp_password", { p_user: id });
    if (!m.ok) return json({ error: "Password reset, but could not flag it as temporary. Try again." }, 500);
    if (u.email) emails.push(u.email);
  }
  // Devices already signed in keep working (no sales are lost). The owner can sign out other devices
  // from Settings → Privacy & security after choosing a new password.
  return json({ ok: true, email: emails.join(", "), temp_password: password });
}

export async function deleteShop(request: Request, env: Env): Promise<Response> {
  const ctx = await requireAdmin(request, env);
  if (ctx instanceof Response) return ctx;
  const b = await readJson<{ shop_id: string; confirm_code: string }>(request);
  if (!b || !isUuid(b.shop_id)) return json({ error: "Missing shop" }, 400);
  const sr = await ctx.rest(`shops?id=eq.${b.shop_id}&select=code,name`);
  const [shop] = sr.ok ? ((await sr.json()) as { code: string; name: string }[]) : [];
  if (!shop) return json({ error: "Shop not found" }, 404);
  if (String(b.confirm_code ?? "").trim().toUpperCase() !== shop.code) return json({ error: `Type the shop code ${shop.code} to confirm` }, 400);
  const users = await shopLogins(ctx.rest, b.shop_id);
  const del = await ctx.rest(`shops?id=eq.${b.shop_id}`, { method: "DELETE" }); // cascades to all shop data
  if (!del.ok) return json({ error: `Could not delete: ${await del.text()}` }, 500);
  for (const id of users) await fetch(`${ctx.base}/auth/v1/admin/users/${id}`, { method: "DELETE", headers: ctx.svc });
  return json({ ok: true, deleted: shop.name });
}
