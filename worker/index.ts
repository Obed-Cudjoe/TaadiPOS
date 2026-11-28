/**
 * TaadiPOS Cloudflare Worker.
 *
 * - Static files (the React app: website, till, owner panel, admin) are served straight from
 *   Cloudflare's edge as Worker Static Assets. Unknown paths fall back to index.html (SPA).
 * - Only /api/* requests run this code (see `runWorkerFirst` in cloudflare.config.ts).
 *
 * Deploy:  npx.cmd --yes node@22 node_modules/cf/bin/cf deploy --secrets-file secrets.local.env
 */
import { createShop, type Env } from "./create-shop";

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/admin/create-shop") {
      if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
      return createShop(request, env);
    }
    if (url.pathname === "/api/health") {
      return json({ ok: true, app: "TaadiPOS", secrets: Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) });
    }
    if (url.pathname.startsWith("/api/")) return json({ error: "Not found" }, 404);

    // Anything else: hand over to the static assets (React app).
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
