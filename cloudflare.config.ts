/**
 * Cloudflare config for the `cf` CLI (replaces wrangler.toml).
 *
 *   Deploy (Windows):  npx.cmd --yes node@22 node_modules/cf/bin/cf deploy --secrets-file secrets.local.env
 *
 * `cf deploy` runs `vite build` (via @cloudflare/vite-plugin), then uploads the Worker + the
 * React app as static assets. Secrets come from secrets.local.env (never committed).
 */
import { bindings, defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "taadi-pos",
    compatibilityDate: "2026-11-01",
    entrypoint: "./worker/index.ts",
    assets: {
      // React Router handles /app, /app/owner, /admin … in the browser.
      notFoundHandling: "single-page-application",
      // Pages + API go through the Worker first (http:// → https:// redirect, API).
      // Built files in /assets are served straight from the edge (fast, no Worker cost).
      runWorkerFirst: ["/*", "!/assets/*"],
    },
    env: {
      ASSETS: bindings.assets(),
      SUPABASE_URL: bindings.secret(),
      SUPABASE_SERVICE_ROLE_KEY: bindings.secret(),
      // Workers AI: reads product names / barcode numbers from camera photos (Add with camera)
      // (local `vite dev` needs `cf auth login` for this; the live site needs nothing extra)
      AI: bindings.ai(),
    },
  },
});
