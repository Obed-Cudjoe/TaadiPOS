import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import { cloudflare } from "@cloudflare/vite-plugin";

// Build stamp shown in Settings → This device and on the PIN screen, so we can tell which copy a device runs.
const BUILD = new Date().toISOString().slice(0, 16).replace("T", " ") + " GMT";

// https://vite.dev/config/
export default defineConfig({
  define: { __APP_BUILD__: JSON.stringify(BUILD) },
  plugins: [
    react(),
    // Builds + runs the Worker (worker/index.ts) for `cf build` / `cf deploy` and local dev.
    cloudflare(),
    tailwindcss(),
    // Makes TaadiPOS installable ("Add to Home screen") and lets it open with no internet.
    VitePWA({
      registerType: "prompt", // never reload mid-sale; see src/lib/pwa.ts
      includeAssets: ["favicon.svg", "robots.txt"],
      manifest: {
        name: "TaadiPOS - Point of Sale",
        short_name: "TaadiPOS",
        description: "Fast, offline-first point of sale for shops in Takoradi.",
        theme_color: "#0B1F33",
        background_color: "#0B1F33",
        display: "standalone",
        orientation: "any",
        start_url: "/app",
        scope: "/",
        icons: [
          { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/api\//],
        globPatterns: ["**/*.{js,css,html,svg,png,woff2,wasm}"],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        // Give every file a revision, so the offline copy downloads it fresh from TaadiPOS
        // (cache: "reload") and can never copy a broken file the browser saved earlier.
        dontCacheBustURLsMatching: /(?!)/,
      },
    }),
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          react: ["react", "react-dom", "react-router-dom"],
          supabase: ["@supabase/supabase-js"],
          data: ["dexie", "dexie-react-hooks"],
        },
      },
    },
  },
  server: { host: "0.0.0.0", port: 5173, allowedHosts: true },
  preview: { host: "0.0.0.0", port: 4173, allowedHosts: true },
});
