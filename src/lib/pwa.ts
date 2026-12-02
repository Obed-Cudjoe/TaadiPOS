import { useEffect, useRef, useSyncExternalStore } from "react";
import { useLocation } from "react-router-dom";
import { registerSW } from "virtual:pwa-register";

/**
 * App updates without interrupting work.
 * A new version downloads quietly in the background. It is switched on only:
 *  • straight away on public pages (home, /demo), where nothing is being typed;
 *  • on the PIN / sign-in screens (nobody is mid-sale);
 *  • or when the user taps "Update now" on the banner.
 * Before, the page reloaded itself the moment the download finished, which could
 * close an open form or empty the cart in the middle of a sale.
 */
let ready = false;
const subs = new Set<() => void>();
let updateSW: ((reload?: boolean) => Promise<void>) | undefined;

const safePage = () => !/^\/(app|admin)(\/|$)/.test(location.pathname);
/** Any popup window (Add product, payment…) on screen? Then never reload. */
const formOpen = () => !!document.querySelector("[data-modal]");

export function initPWA() {
  // A new version was deployed and an old page file is gone from the server: reload once onto the new version
  // instead of showing a broken page. (Guarded so it can never loop.)
  window.addEventListener("vite:preloadError", (e) => {
    // First choice: public/boot.js downloads fresh copies of the files (a saved copy may be broken), then reloads
    const repair = (window as unknown as { __taadiRepair?: () => boolean }).__taadiRepair;
    if (repair?.()) { e.preventDefault(); return; }
    const last = Number(sessionStorage.getItem("taadi-chunk-reload") || 0);
    if (Date.now() - last < 60_000) return;
    e.preventDefault();
    sessionStorage.setItem("taadi-chunk-reload", String(Date.now()));
    location.reload();
  });
  updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      ready = true;
      subs.forEach((f) => f());
      // Public pages, or the app was JUST opened (nothing typed yet; not the till, where a cart may be starting)
      if (safePage() || (performance.now() < 20_000 && !formOpen() && !/^\/app\/sell/.test(location.pathname))) applyUpdate();
    },
    onRegisteredSW(_url, reg) {
      // Tills stay open all day: look for a new version every 30 minutes
      if (reg) setInterval(() => { if (navigator.onLine) void reg.update().catch(() => {}); }, 30 * 60 * 1000);
    },
  });
}

export function applyUpdate() {
  if (updateSW) void updateSW(true);
  else location.reload();
}

export function useUpdateReady() {
  return useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb); }, () => ready, () => false);
}

/**
 * Switching pages already clears the screen, so it is a safe moment to switch on a waiting update
 * (unless a popup form is open). Devices that are never locked still get updates this way.
 */
export function useApplyUpdateOnNavigate() {
  const { pathname } = useLocation();
  const isReady = useUpdateReady();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (isReady && !formOpen()) applyUpdate();
  }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Put on screens where nothing can be lost (PIN pad, sign-in): applies a waiting update at once. */
export function useApplyUpdateWhenIdle() {
  const isReady = useUpdateReady();
  useEffect(() => { if (isReady) applyUpdate(); }, [isReady]);
}
