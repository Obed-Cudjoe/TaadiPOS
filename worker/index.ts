/**
 * TaadiPOS Cloudflare Worker.
 *
 * - Static files (the React app: website, till, owner panel, admin) are served from Cloudflare's
 *   edge as Worker Static Assets, with security headers from public/_headers.
 * - Pages and /api/* pass through this code first (see `runWorkerFirst` in cloudflare.config.ts)
 *   so plain http:// is always redirected to https://.
 *
 * Deploy:  npx.cmd --yes node@22 node_modules/cf/bin/cf deploy --secrets-file secrets.local.env
 */
import { createShop, type Env } from "./create-shop";
import { deleteShop, resetPassword } from "./shop-admin";
import { json } from "./security";
import { aiRead } from "./ai";

const isLocal = (h: string) => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(h);

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);

    // Always HTTPS (Cloudflare tells us the visitor's real protocol)
    const proto = request.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "");
    if (proto === "http" && !isLocal(url.host)) {
      url.protocol = "https:";
      return new Response(null, { status: 301, headers: { location: url.toString(), "cache-control": "max-age=3600" } });
    }

    const admin: Record<string, (r: Request, e: Env) => Promise<Response>> = {
      "/api/admin/create-shop": createShop,
      "/api/admin/reset-password": resetPassword,
      "/api/admin/delete-shop": deleteShop,
    };
    const handler = admin[url.pathname];
    if (handler) {
      if (request.method !== "POST") return json({ error: "Method not allowed" }, 405, { allow: "POST" });
      try { return await handler(request, env); }
      catch { return json({ error: "Server error. Try again." }, 500); }
    }
    if (url.pathname === "/api/ai/read") {
      if (request.method !== "POST") return json({ error: "Method not allowed" }, 405, { allow: "POST" });
      try { return await aiRead(request, env); }
      catch { return json({ error: "Couldn't read the photo. Try again, or type the name.", code: "ai" }, 500); }
    }
    if (url.pathname === "/api/health") return json({ ok: true, app: "TaadiPOS" });
    if (url.pathname.startsWith("/api/")) return json({ error: "Not found" }, 404);

    // Anything else: the React app (static assets add their headers from public/_headers).
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
